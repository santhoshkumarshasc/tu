import type http from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  getAllPollTalliesSnapshot,
  getRecentPollVotesSnapshot,
  subscribeToPollVoteUpdates,
  type PollVoteStreamEvent,
} from './pollVoteStore.js';
import {
  subscribeToPollConfigUpdates,
  type PollConfigStreamEvent,
} from './pollConfigStore.js';

const WS_PATH = '/api/polls/ws';
const MAX_WS_CLIENTS = 250;
const HEARTBEAT_INTERVAL_MS = 25_000;

interface TrackedWebSocket extends WebSocket {
  isAlive?: boolean;
}

function isAllowedWsOrigin(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // Same-origin non-browser / server clients

  let originHost = '';
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }

  const forwardedHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0]?.trim().toLowerCase()
      : '';
  const directHost = (req.headers.host || '').trim().toLowerCase();

  if (forwardedHost && originHost === forwardedHost) return true;
  if (directHost && originHost === directHost) return true;

  const appUrl = (process.env.APP_URL || '').trim();
  if (appUrl) {
    try {
      if (originHost === new URL(appUrl).host.toLowerCase()) return true;
    } catch {
      // ignore invalid APP_URL
    }
  }

  // Allow localhost in development
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(originHost)) return true;

  return false;
}

function safeSend(socket: WebSocket, payload: unknown): void {
  if (socket.readyState !== WebSocket.OPEN) return;
  try {
    socket.send(JSON.stringify(payload));
  } catch {
    // Ignore transient send error; heartbeat will prune dead connections
  }
}

export function attachPollWebSocketServer(server: http.Server): {
  wss: WebSocketServer;
  close: () => void;
} {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 });

  const unsubscribeUpdates = subscribeToPollVoteUpdates((update: PollVoteStreamEvent) => {
    const frame = {
      type: 'update',
      data: update,
    };
    for (const client of wss.clients) {
      safeSend(client, frame);
    }
  });

  const unsubscribeConfigs = subscribeToPollConfigUpdates((configEvent: PollConfigStreamEvent) => {
    const frame = {
      type: 'polls_changed',
      data: configEvent,
    };
    for (const client of wss.clients) {
      safeSend(client, frame);
    }
  });

  const heartbeat = setInterval(() => {
    for (const rawClient of wss.clients) {
      const client = rawClient as TrackedWebSocket;
      if (client.isAlive === false) {
        try {
          client.terminate();
        } catch {
          // ignore
        }
        continue;
      }
      client.isAlive = false;
      try {
        client.ping();
      } catch {
        // ignore
      }
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref?.();

  const onUpgrade = (req: http.IncomingMessage, socket: import('stream').Duplex, head: Buffer) => {
    const rawUrl = req.url || '';
    let pathname = '';
    try {
      pathname = new URL(rawUrl, 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== WS_PATH) {
      return;
    }

    if (!isAllowedWsOrigin(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    if (wss.clients.size >= MAX_WS_CLIENTS) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  };

  server.on('upgrade', onUpgrade);

  wss.on('connection', (rawWs: WebSocket) => {
    const ws = rawWs as TrackedWebSocket;
    ws.isAlive = true;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    // Send authoritative live snapshot immediately on connect
    safeSend(ws, {
      type: 'snapshot',
      data: {
        tallies: getAllPollTalliesSnapshot(),
        recentVotes: getRecentPollVotesSnapshot(undefined, 40),
        updatedAt: new Date().toISOString(),
      },
    });

    ws.on('message', (rawMsg) => {
      // Read-only real-time broadcast channel; all vote/admin mutations go through validated HTTP routes
      const text = rawMsg.toString('utf8').slice(0, 64);
      if (text === 'ping') {
        safeSend(ws, { type: 'pong' });
      } else if (text === 'sync') {
        safeSend(ws, {
          type: 'snapshot',
          data: {
            tallies: getAllPollTalliesSnapshot(),
            recentVotes: getRecentPollVotesSnapshot(undefined, 40),
            updatedAt: new Date().toISOString(),
          },
        });
      }
    });

    ws.on('error', () => {
      try {
        ws.terminate();
      } catch {
        // ignore
      }
    });
  });

  const close = () => {
    clearInterval(heartbeat);
    unsubscribeUpdates();
    unsubscribeConfigs();
    server.off('upgrade', onUpgrade);
    for (const client of wss.clients) {
      try {
        client.close(1001, 'Server shutting down');
      } catch {
        // ignore
      }
    }
    wss.close();
  };

  return { wss, close };
}
