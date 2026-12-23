import type express from 'express';
import { z } from 'zod';
import { fromFirestoreValue, type FirestoreRestValue } from './firebaseStoreSync.js';
import { getDiscordOAuthSessionFromRequest } from './verificationRoutes.js';
import {
  castVerifiedVote,
  deleteCachedCampaignMeta,
  getCachedCampaignMeta,
  getVotingStateSnapshot,
  listCampaignVoters,
  resetCampaignVotes,
  setCampaignOptionCounts,
  upsertCachedCampaignMeta,
  type CachedVotingCampaignMeta,
  type VoteCampaignStatus,
  type VoteLoginMode,
  type VoteProvider,
} from './votingStore.js';

export interface VotingRoutesDeps {
  projectId: string;
  firestoreDatabaseId: string;
  createRateLimiter: (maxRequests: number, windowMs: number) => express.RequestHandler;
  verifyGoogleIdToken: (idToken: string) => Promise<{
    uid: string;
    email: string;
    displayName: string;
    photoUrl: string;
  } | null>;
  verifyAdminWithPermission: (
    req: express.Request,
    perms?: Array<
      | 'reviewApplications'
      | 'deleteApplications'
      | 'customizeSite'
      | 'managePrograms'
      | 'manageDiscord'
      | 'manageEmails'
      | 'manageTeam'
    >
  ) => Promise<
    | { ok: true; caller: { uid: string; email: string; idToken?: string } }
    | { ok: false; status: 401 | 403; error: string }
  >;
}

const CAMPAIGN_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

const voteBodySchema = z.object({
  optionId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,40}$/, 'Invalid voting option identifier.'),
  preferredProvider: z.enum(['discord', 'google']).optional(),
});

const syncCampaignSchema = z.object({
  id: z.string().trim().regex(CAMPAIGN_ID_RE, 'Invalid campaign ID.'),
  title: z.string().trim().min(1).max(160),
  status: z.enum(['active', 'closed', 'draft']),
  loginMode: z.enum(['both', 'discord', 'google']),
  allowChangeVote: z.boolean(),
  closesAt: z.string().nullable().optional(),
  optionIds: z
    .array(z.string().trim().regex(/^[a-zA-Z0-9_-]{1,40}$/))
    .min(2)
    .max(10),
});

const updateCountsSchema = z.object({
  optionCounts: z.record(
    z.string().trim().regex(/^[a-zA-Z0-9_-]{1,40}$/, 'Invalid voting option identifier.'),
    z.number().int().min(0, 'Vote count cannot be negative.').max(100_000, 'Vote count must be 100,000 or fewer.')
  ),
  validOptionIds: z
    .array(z.string().trim().regex(/^[a-zA-Z0-9_-]{1,40}$/))
    .min(1)
    .max(10)
    .optional(),
});

function extractBearerToken(req: express.Request): string {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

async function fetchAuthoritativeCampaignFromFirestore(
  deps: VotingRoutesDeps,
  campaignId: string
): Promise<CachedVotingCampaignMeta | null> {
  if (!deps.projectId || !CAMPAIGN_ID_RE.test(campaignId)) return null;
  const dbId = deps.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    deps.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/voting_campaigns/${encodeURIComponent(
    campaignId
  )}`;

  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!resp.ok) {
      return getCachedCampaignMeta(campaignId);
    }
    const docJson = (await resp.json()) as { fields?: Record<string, FirestoreRestValue> };
    const fields = docJson.fields;
    if (!fields) return getCachedCampaignMeta(campaignId);

    const statusRaw = String(fromFirestoreValue(fields.status) || 'active');
    const status: VoteCampaignStatus =
      statusRaw === 'closed' || statusRaw === 'draft' ? statusRaw : 'active';
    const loginRaw = String(fromFirestoreValue(fields.loginMode) || 'both');
    const loginMode: VoteLoginMode =
      loginRaw === 'discord' || loginRaw === 'google' ? loginRaw : 'both';
    const rawOptions = fromFirestoreValue(fields.options);
    const optionIds = Array.isArray(rawOptions)
      ? rawOptions
          .map((item) =>
            item && typeof item === 'object' ? String((item as { id?: unknown }).id || '').trim() : ''
          )
          .filter((id) => /^[a-zA-Z0-9_-]{1,40}$/.test(id))
      : [];
    const closesRaw = fromFirestoreValue(fields.closesAt);
    const closesAtMs =
      typeof closesRaw === 'string' && closesRaw.trim()
        ? Date.parse(closesRaw)
        : null;

    const meta: CachedVotingCampaignMeta = {
      id: campaignId,
      title: String(fromFirestoreValue(fields.title) || campaignId).slice(0, 160),
      status,
      loginMode,
      allowChangeVote: Boolean(fromFirestoreValue(fields.allowChangeVote)),
      closesAtMs: closesAtMs !== null && Number.isFinite(closesAtMs) ? closesAtMs : null,
      optionIds,
      updatedAt: new Date().toISOString(),
    };
    upsertCachedCampaignMeta(meta);
    return meta;
  } catch {
    return getCachedCampaignMeta(campaignId);
  }
}

async function resolveVoterIdentities(
  req: express.Request,
  deps: VotingRoutesDeps
): Promise<{
  discord: { voterKey: string; provider: 'discord'; displayName: string } | null;
  google: { voterKey: string; provider: 'google'; displayName: string } | null;
}> {
  const discordSession = getDiscordOAuthSessionFromRequest(req);
  const discord = discordSession
    ? {
        voterKey: `discord:${discordSession.user.id}`,
        provider: 'discord' as const,
        displayName:
          discordSession.user.globalName || discordSession.user.username || 'Discord User',
      }
    : null;

  const bearer = extractBearerToken(req);
  let google: { voterKey: string; provider: 'google'; displayName: string } | null = null;
  if (bearer) {
    const verifiedGoogle = await deps.verifyGoogleIdToken(bearer);
    if (verifiedGoogle) {
      google = {
        voterKey: `google:${verifiedGoogle.uid}`,
        provider: 'google' as const,
        displayName: verifiedGoogle.displayName || 'Google User',
      };
    }
  }

  return { discord, google };
}

interface VotingSseEvent {
  type: 'vote' | 'counts' | 'reset';
  campaignId: string;
  optionCounts: Record<string, number>;
  totalVotes: number;
  updatedAt: string;
}

const MAX_SSE_CLIENTS = 200;
const globalForVotingSse = globalThis as unknown as {
  __tuVotingSseClients?: Set<express.Response>;
};

function getSseClients(): Set<express.Response> {
  if (!globalForVotingSse.__tuVotingSseClients) {
    globalForVotingSse.__tuVotingSseClients = new Set();
  }
  return globalForVotingSse.__tuVotingSseClients;
}

function broadcastVotingTallyUpdate(event: VotingSseEvent): void {
  const clients = getSseClients();
  if (clients.size === 0) return;
  const frame = `data: ${JSON.stringify(event)}\n\n`;
  for (const client of clients) {
    try {
      if (client.writableEnded || client.destroyed) {
        clients.delete(client);
        continue;
      }
      client.write(frame);
    } catch {
      clients.delete(client);
    }
  }
}

export function registerVotingRoutes(app: express.Express, deps: VotingRoutesDeps): void {
  const voteLimiter = deps.createRateLimiter(30, 60_000);

  app.get('/api/voting/stream', (req, res) => {
    const clients = getSseClients();
    if (clients.size >= MAX_SSE_CLIENTS) {
      res.status(503).json({ ok: false, error: 'Live stream busy. Use Refresh Counts.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(': connected\n\n');

    clients.add(res);
    const heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        clearInterval(heartbeat);
        clients.delete(res);
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        clients.delete(res);
      }
    }, 25_000);

    const cleanup = () => {
      clearInterval(heartbeat);
      clients.delete(res);
    };
    req.on('close', cleanup);
    req.on('error', cleanup);
  });

  app.get('/api/voting/state', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawIds = typeof req.query.ids === 'string' ? req.query.ids : '';
    const campaignIds = rawIds
      .split(',')
      .map((s) => s.trim())
      .filter((s) => CAMPAIGN_ID_RE.test(s))
      .slice(0, 50);

    const identities = await resolveVoterIdentities(req, deps);
    const voterKeys: string[] = [];
    if (identities.discord) voterKeys.push(identities.discord.voterKey);
    if (identities.google) voterKeys.push(identities.google.voterKey);

    const snapshot = getVotingStateSnapshot(campaignIds, voterKeys);
    res.json({
      ok: true,
      tallies: snapshot.tallies,
      myVotes: snapshot.myVotes,
      auth: {
        discordConnected: Boolean(identities.discord),
        discordName: identities.discord?.displayName || null,
        googleConnected: Boolean(identities.google),
        googleName: identities.google?.displayName || null,
      },
    });
  });

  app.post('/api/voting/:campaignId/vote', voteLimiter, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const campaignId = String(req.params.campaignId || '').trim();
    if (!CAMPAIGN_ID_RE.test(campaignId)) {
      res.status(400).json({ ok: false, error: 'Invalid voting campaign ID.' });
      return;
    }

    const parsedBody = voteBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({
        ok: false,
        error: parsedBody.error.issues[0]?.message || 'Invalid vote request.',
      });
      return;
    }

    const meta = await fetchAuthoritativeCampaignFromFirestore(deps, campaignId);
    if (!meta || meta.optionIds.length < 2) {
      res.status(404).json({
        ok: false,
        error: 'Voting campaign not found or not yet published.',
      });
      return;
    }

    const identities = await resolveVoterIdentities(req, deps);
    const { preferredProvider } = parsedBody.data;

    let chosenIdentity: { voterKey: string; provider: VoteProvider; displayName: string } | null =
      null;

    if (meta.loginMode === 'discord') {
      chosenIdentity = identities.discord;
      if (!chosenIdentity) {
        res.status(401).json({
          ok: false,
          error: 'Please sign in with Discord to cast your vote.',
        });
        return;
      }
    } else if (meta.loginMode === 'google') {
      chosenIdentity = identities.google;
      if (!chosenIdentity) {
        res.status(401).json({
          ok: false,
          error: 'Please sign in with Google to cast your vote.',
        });
        return;
      }
    } else {
      if (preferredProvider === 'discord' && identities.discord) {
        chosenIdentity = identities.discord;
      } else if (preferredProvider === 'google' && identities.google) {
        chosenIdentity = identities.google;
      } else {
        chosenIdentity = identities.discord || identities.google;
      }
      if (!chosenIdentity) {
        res.status(401).json({
          ok: false,
          error: 'Please sign in with Discord or Google to vote.',
        });
        return;
      }
    }

    const result = castVerifiedVote({
      campaignId,
      voterKey: chosenIdentity.voterKey,
      provider: chosenIdentity.provider,
      displayName: chosenIdentity.displayName,
      optionId: parsedBody.data.optionId,
      validOptionIds: meta.optionIds,
      loginMode: meta.loginMode,
      allowChangeVote: meta.allowChangeVote,
      status: meta.status,
      closesAtMs: meta.closesAtMs,
    });

    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }

    broadcastVotingTallyUpdate({
      type: 'vote',
      campaignId,
      optionCounts: result.optionCounts,
      totalVotes: result.totalVotes,
      updatedAt: result.myVote.votedAt,
    });

    res.json({
      ok: true,
      campaignId,
      changed: result.changed,
      optionCounts: result.optionCounts,
      totalVotes: result.totalVotes,
      myVote: result.myVote,
    });
  });

  app.post('/api/admin/voting/campaigns/sync', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'managePrograms',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ ok: false, error: authResult.error });
      return;
    }

    const parsed = syncCampaignSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid campaign sync payload.',
      });
      return;
    }

    const closesAtMs =
      parsed.data.closesAt && parsed.data.closesAt.trim()
        ? Date.parse(parsed.data.closesAt)
        : null;

    upsertCachedCampaignMeta({
      id: parsed.data.id,
      title: parsed.data.title,
      status: parsed.data.status,
      loginMode: parsed.data.loginMode,
      allowChangeVote: parsed.data.allowChangeVote,
      closesAtMs: closesAtMs !== null && Number.isFinite(closesAtMs) ? closesAtMs : null,
      optionIds: parsed.data.optionIds,
      updatedAt: new Date().toISOString(),
    });

    res.json({ ok: true, id: parsed.data.id });
  });

  app.delete('/api/admin/voting/:campaignId/cache', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'managePrograms',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ ok: false, error: authResult.error });
      return;
    }

    const campaignId = String(req.params.campaignId || '').trim();
    if (!CAMPAIGN_ID_RE.test(campaignId)) {
      res.status(400).json({ ok: false, error: 'Invalid campaign ID.' });
      return;
    }

    deleteCachedCampaignMeta(campaignId);
    res.json({ ok: true });
  });

  app.post('/api/admin/voting/:campaignId/reset', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'managePrograms',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ ok: false, error: authResult.error });
      return;
    }

    const campaignId = String(req.params.campaignId || '').trim();
    if (!CAMPAIGN_ID_RE.test(campaignId)) {
      res.status(400).json({ ok: false, error: 'Invalid campaign ID.' });
      return;
    }

    resetCampaignVotes(campaignId);
    const resetSnap = getVotingStateSnapshot([campaignId], []);
    const resetTally = resetSnap.tallies[campaignId] || { optionCounts: {}, totalVotes: 0 };
    broadcastVotingTallyUpdate({
      type: 'reset',
      campaignId,
      optionCounts: resetTally.optionCounts,
      totalVotes: resetTally.totalVotes,
      updatedAt: new Date().toISOString(),
    });
    res.json({ ok: true, campaignId });
  });

  app.post('/api/admin/voting/:campaignId/counts', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'managePrograms',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ ok: false, error: authResult.error });
      return;
    }

    const campaignId = String(req.params.campaignId || '').trim();
    if (!CAMPAIGN_ID_RE.test(campaignId)) {
      res.status(400).json({ ok: false, error: 'Invalid campaign ID.' });
      return;
    }

    const parsed = updateCountsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid vote counts payload.',
      });
      return;
    }

    const meta = await fetchAuthoritativeCampaignFromFirestore(deps, campaignId);
    const validOptionIds =
      meta && meta.optionIds.length > 0 ? meta.optionIds : parsed.data.validOptionIds;

    const result = setCampaignOptionCounts({
      campaignId,
      targetCounts: parsed.data.optionCounts,
      validOptionIds,
    });
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }

    broadcastVotingTallyUpdate({
      type: 'counts',
      campaignId: result.campaignId,
      optionCounts: result.optionCounts,
      totalVotes: result.totalVotes,
      updatedAt: new Date().toISOString(),
    });

    res.json({
      ok: true,
      campaignId: result.campaignId,
      optionCounts: result.optionCounts,
      totalVotes: result.totalVotes,
    });
  });

  app.get('/api/admin/voting/:campaignId/voters', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'managePrograms',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ ok: false, error: authResult.error });
      return;
    }

    const campaignId = String(req.params.campaignId || '').trim();
    if (!CAMPAIGN_ID_RE.test(campaignId)) {
      res.status(400).json({ ok: false, error: 'Invalid campaign ID.' });
      return;
    }

    const voters = listCampaignVoters(campaignId);
    res.json({ ok: true, campaignId, voters });
  });
}
