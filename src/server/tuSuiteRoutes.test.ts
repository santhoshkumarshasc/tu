import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { registerTuSuiteRoutes, type SuiteSnapshotStore } from './tuSuiteRoutes.js';
import { emptySnapshot, type SuiteSnapshot } from './tuSuiteSchema.js';

test('authenticated ingestion, stale-write rejection, public leaderboard and privacy removal', async () => {
  const savedToken = process.env.TU_SYNC_TOKEN;
  const token = 'local-test-only-secure-token-123456789';
  process.env.TU_SYNC_TOKEN = token;
  let stored: SuiteSnapshot = emptySnapshot();
  const store: SuiteSnapshotStore = {
    async read() { return stored; },
    async write(next) {
      if (stored.timestamp && Date.parse(stored.timestamp) >= Date.parse(next.timestamp!)) return false;
      stored = next;
      return true;
    },
  };
  const app = express();
  app.use(express.json());
  registerTuSuiteRoutes(app, store);
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const root = 'http://127.0.0.1:' + address.port + '/api/v1/minecraft';
    const now = Date.now();
    const data = {
      schema: 1, timestamp: new Date(now).toISOString(), online: 1, max: 100,
      players: [{id: 1, name: 'ExampleKnight', rank: 'knight', team: 'Oak', tag: '', joined: '', online: true, kills: 7, coins: 90, privateIp: '127.0.0.1'}],
    };
    const push = (value: unknown, auth = token) => fetch(root+'/snapshot', {
      method:'POST', headers:{'Content-Type':'application/json','Authorization':'Bearer '+auth}, body:JSON.stringify(value),
    });
    assert.equal((await push(data,'incorrect')).status,401);
    assert.equal((await push({...data,players:[{...data.players[0],kills:-1}]})).status,400);
    assert.equal((await push(data)).status,200);
    assert.equal((await push(data)).status,409);
    assert.equal((await push({...data,timestamp:new Date(now-1000).toISOString()})).status,409);
    const board = await (await fetch(root+'/leaderboard?metric=kills')).json();
    assert.equal(board.players[0].name,'ExampleKnight');
    assert.equal(board.players[0].position,1);
    assert.equal('privateIp' in board.players[0],false);
    assert.equal((await fetch(root+'/leaderboard?metric=invalid')).status,400);
    assert.equal((await fetch(root+'/player/1')).status,200);
    assert.equal((await push({...data,timestamp:new Date(now+1000).toISOString(),players:[]})).status,200);
    assert.equal((await fetch(root+'/player/1')).status,404);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    if (savedToken === undefined) delete process.env.TU_SYNC_TOKEN;
    else process.env.TU_SYNC_TOKEN = savedToken;
  }
});
