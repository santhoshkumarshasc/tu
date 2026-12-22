import crypto from 'crypto';
import express from 'express';
import { z } from 'zod';
import {
  deleteProfileById,
  findProfileByDiscordId,
  findProfileByIdentifier,
  getEffectivePluginSecret,
  getVerificationSettings,
  issueMinecraftVerificationCode,
  listPendingCodes,
  listPublicProfiles,
  redeemVerificationCodeForDiscordUser,
  updatePlayerProfileByDiscordId,
  updateVerificationSettings,
  type DiscordOAuthUser,
} from './verificationStore';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_STATE_ENTRIES = 1000;
const MAX_SESSION_ENTRIES = 5000;

interface OAuthStateEntry {
  nonceHash: string;
  expiresAt: number;
}

interface OAuthSessionEntry {
  user: DiscordOAuthUser;
  expiresAt: number;
}

declare global {
  var __tuDiscordOAuthStates: Map<string, OAuthStateEntry> | undefined;
  var __tuDiscordOAuthSessions: Map<string, OAuthSessionEntry> | undefined;
}

function getStateStore(): Map<string, OAuthStateEntry> {
  if (!globalThis.__tuDiscordOAuthStates) {
    globalThis.__tuDiscordOAuthStates = new Map();
  }
  return globalThis.__tuDiscordOAuthStates;
}

function getSessionStore(): Map<string, OAuthSessionEntry> {
  if (!globalThis.__tuDiscordOAuthSessions) {
    globalThis.__tuDiscordOAuthSessions = new Map();
  }
  return globalThis.__tuDiscordOAuthSessions;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function pruneMapByExpiry<T extends { expiresAt: number }>(map: Map<string, T>, maxSize: number): void {
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (v.expiresAt <= now) {
      map.delete(k);
    }
  }
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (!oldestKey) break;
    map.delete(oldestKey);
  }
}

function getConfiguredAppUrl(): string {
  const raw = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (!raw || raw === 'MY_APP_URL') return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    return '';
  }
  return '';
}

function getDiscordOAuthCredentials(): {
  clientId: string;
  clientSecret: string;
  appUrl: string;
  missingEnv: string[];
} {
  const clientId = (process.env.DISCORD_CLIENT_ID || '').trim();
  const clientSecret = (process.env.DISCORD_CLIENT_SECRET || '').trim();
  const appUrl = getConfiguredAppUrl();
  const missingEnv: string[] = [];
  if (!clientId) missingEnv.push('DISCORD_CLIENT_ID');
  if (!clientSecret) missingEnv.push('DISCORD_CLIENT_SECRET');
  if (!appUrl) missingEnv.push('APP_URL');
  return { clientId, clientSecret, appUrl, missingEnv };
}

function isAllowedMutationOrigin(req: express.Request): boolean {
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') return false;
  const appUrl = getConfiguredAppUrl();
  if (appUrl) {
    return origin === appUrl;
  }
  // Fallback only if APP_URL isn't set yet in local dev
  const host = req.get('host');
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function getSessionFromRequest(req: express.Request): {
  sessionId: string;
  user: DiscordOAuthUser;
} | null {
  const sessionId = typeof req.cookies?.oauth_session === 'string' ? req.cookies.oauth_session.trim() : '';
  if (!sessionId || !/^[a-f0-9]{64}$/.test(sessionId)) return null;
  const store = getSessionStore();
  const entry = store.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    store.delete(sessionId);
    return null;
  }
  return { sessionId, user: entry.user };
}

function renderOAuthCallbackHtml(result: { ok: true } | { ok: false; error: string }): string {
  const payloadJson = JSON.stringify(
    result.ok
      ? { type: 'OAUTH_AUTH_SUCCESS' }
      : { type: 'OAUTH_AUTH_ERROR', error: result.error }
  );
  const statusTitle = result.ok ? 'Discord Connected' : 'Discord Sign-In Failed';
  const statusNote = result.ok
    ? 'Your Discord account is connected. Closing this window...'
    : result.error;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${statusTitle}</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0B3B24; color: #FFFFFF; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 24px; text-align: center; }
    .card { max-width: 420px; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); border-radius: 16px; padding: 24px; }
    h1 { margin: 0 0 8px; font-size: 20px; }
    p { margin: 0; font-size: 14px; color: #D1FAE5; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${statusTitle}</h1>
    <p id="status-msg"></p>
  </div>
  <script>
    (function () {
      var msgEl = document.getElementById('status-msg');
      if (msgEl) msgEl.textContent = ${JSON.stringify(statusNote)};
      var payload = ${payloadJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, window.location.origin);
          setTimeout(function () { window.close(); }, 200);
          return;
        }
      } catch (e) {}
      if (payload.type === 'OAUTH_AUTH_SUCCESS') {
        setTimeout(function () { window.location.replace('/verify'); }, 500);
      }
    })();
  </script>
</body>
</html>`;
}

const minecraftCodeRequestSchema = z.object({
  minecraftName: z
    .string()
    .trim()
    .min(2, 'Minecraft username must be at least 2 characters.')
    .max(32, 'Minecraft username must be 32 characters or fewer.')
    .regex(/^[a-zA-Z0-9_.* -]{2,32}$/, 'Invalid Minecraft username format.'),
  minecraftUuid: z.string().trim().max(64).optional().default(''),
  edition: z.enum(['java', 'bedrock']).optional(),
});

const completeVerificationSchema = z.object({
  code: z
    .string()
    .trim()
    .min(4, 'Enter the verification code shown in-game.')
    .max(16, 'Verification code is too long.'),
  bio: z.string().trim().max(220).optional(),
  favoriteMode: z.string().trim().max(60).optional(),
  clan: z.string().trim().max(48).optional(),
  playstyleTag: z.string().trim().max(40).optional(),
});

const updateProfileSchema = z.object({
  bio: z.string().trim().max(220).optional(),
  favoriteMode: z.string().trim().max(60).optional(),
  clan: z.string().trim().max(48).optional(),
  playstyleTag: z.string().trim().max(40).optional(),
});

const adminUpdateVerificationConfigSchema = z.object({
  codeTtlMinutes: z.number().int().min(2).max(60).optional(),
  verifiedWebhookEnabled: z.boolean().optional(),
  serverCommandHint: z.string().trim().min(1).max(64).optional(),
  rotateSecret: z.boolean().optional(),
});

const adminSimulateCodeSchema = z.object({
  minecraftName: z
    .string()
    .trim()
    .min(2, 'Enter a Minecraft username (e.g. KarthikMC).')
    .max(32),
  edition: z.enum(['java', 'bedrock']).optional().default('java'),
});

export interface VerificationRoutesDeps {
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
    | { ok: true; caller: { uid: string; email: string } }
    | { ok: false; status: 401 | 403; error: string }
  >;
  onPlayerVerifiedWebhook?: (params: {
    minecraftName: string;
    edition: 'java' | 'bedrock';
    discordUsername: string;
    discordGlobalName: string;
    discordId: string;
    profileUrl: string;
  }) => Promise<void>;
}

export function registerVerificationAndOAuthRoutes(
  app: express.Express,
  deps: VerificationRoutesDeps
): void {
  function verifyMinecraftServerSecret(req: express.Request): boolean {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const headerSecret =
      typeof req.headers['x-minecraft-secret'] === 'string'
        ? req.headers['x-minecraft-secret'].trim()
        : '';
    const provided = bearer || headerSecret;
    if (!provided) return false;
    const { secret } = getEffectivePluginSecret();
    if (!secret) return false;
    return safeEqualStrings(provided, secret);
  }

  // 1. Discord OAuth 2.0 URL Generator
  app.get('/api/auth/url', (req, res) => {
    const { clientId, clientSecret, appUrl, missingEnv } = getDiscordOAuthCredentials();
    if (missingEnv.length > 0 || !clientId || !clientSecret || !appUrl) {
      res.status(400).json({
        ok: false,
        configured: false,
        missingEnv,
        error: `Discord OAuth is not configured on the server yet (missing: ${missingEnv.join(', ')}).`,
      });
      return;
    }

    const state = crypto.randomBytes(32).toString('hex');
    const nonce = crypto.randomBytes(32).toString('hex');
    const nonceHash = sha256Hex(nonce);

    const stateStore = getStateStore();
    pruneMapByExpiry(stateStore, MAX_STATE_ENTRIES);
    stateStore.set(state, {
      nonceHash,
      expiresAt: Date.now() + OAUTH_STATE_TTL_MS,
    });

    res.cookie('oauth_state_nonce', nonce, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/auth/callback',
      maxAge: OAUTH_STATE_TTL_MS,
    });

    const redirectUri = `${appUrl}/auth/callback`;
    const authUrl = new URL('https://discord.com/api/oauth2/authorize');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'identify');
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('prompt', 'consent');

    res.json({
      ok: true,
      configured: true,
      url: authUrl.toString(),
    });
  });

  // 2. Discord OAuth 2.0 Callback (register both /auth/callback and /auth/callback/)
  const handleOAuthCallback = async (req: express.Request, res: express.Response) => {
    res.clearCookie('oauth_state_nonce', {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/auth/callback',
    });

    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    const oauthErrorDesc =
      typeof req.query.error_description === 'string' ? req.query.error_description : '';
    if (oauthError) {
      res.status(200).send(
        renderOAuthCallbackHtml({
          ok: false,
          error: oauthErrorDesc || `Discord sign-in cancelled (${oauthError}).`,
        })
      );
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
    const cookieNonce =
      typeof req.cookies?.oauth_state_nonce === 'string'
        ? req.cookies.oauth_state_nonce.trim()
        : '';

    const stateStore = getStateStore();
    const stateRecord = state ? stateStore.get(state) : undefined;
    if (state) stateStore.delete(state);

    if (
      !code ||
      !state ||
      !cookieNonce ||
      !stateRecord ||
      stateRecord.expiresAt <= Date.now() ||
      !safeEqualStrings(sha256Hex(cookieNonce), stateRecord.nonceHash)
    ) {
      res.status(200).send(
        renderOAuthCallbackHtml({
          ok: false,
          error: 'Invalid or expired Discord login session. Please click Connect Discord again.',
        })
      );
      return;
    }

    const { clientId, clientSecret, appUrl, missingEnv } = getDiscordOAuthCredentials();
    if (missingEnv.length > 0 || !clientId || !clientSecret || !appUrl) {
      res.status(200).send(
        renderOAuthCallbackHtml({
          ok: false,
          error: 'Discord OAuth environment credentials are missing on the server.',
        })
      );
      return;
    }

    const redirectUri = `${appUrl}/auth/callback`;

    try {
      const tokenBody = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      });

      const tokenResp = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: tokenBody.toString(),
      });

      if (!tokenResp.ok) {
        const errText = await tokenResp.text().catch(() => '');
        res.status(200).send(
          renderOAuthCallbackHtml({
            ok: false,
            error: `Discord token exchange failed (${tokenResp.status})${
              errText ? `: ${errText.slice(0, 120)}` : '.'
            }`,
          })
        );
        return;
      }

      const tokenJson = (await tokenResp.json()) as { access_token?: string };
      const accessToken = tokenJson.access_token || '';
      if (!accessToken) {
        res.status(200).send(
          renderOAuthCallbackHtml({
            ok: false,
            error: 'Discord did not return a valid access token.',
          })
        );
        return;
      }

      const userResp = await fetch('https://discord.com/api/v10/users/@me', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!userResp.ok) {
        res.status(200).send(
          renderOAuthCallbackHtml({
            ok: false,
            error: 'Could not read your Discord profile details.',
          })
        );
        return;
      }

      const discordJson = (await userResp.json()) as {
        id?: string;
        username?: string;
        global_name?: string | null;
        avatar?: string | null;
        discriminator?: string;
      };

      const discordId = String(discordJson.id || '').trim();
      const username = String(discordJson.username || '').trim();
      if (!discordId || !username) {
        res.status(200).send(
          renderOAuthCallbackHtml({
            ok: false,
            error: 'Discord profile response was incomplete.',
          })
        );
        return;
      }

      const avatarHash = discordJson.avatar ? String(discordJson.avatar) : '';
      const avatarUrl = avatarHash
        ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(discordId)}/${encodeURIComponent(
            avatarHash
          )}.png?size=256`
        : `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(discordId) % 5n)}.png`;

      const discordUser: DiscordOAuthUser = {
        id: discordId,
        username,
        globalName: String(discordJson.global_name || username),
        avatarUrl,
      };

      const sessionId = crypto.randomBytes(32).toString('hex');
      const sessionStore = getSessionStore();
      pruneMapByExpiry(sessionStore, MAX_SESSION_ENTRIES);
      sessionStore.set(sessionId, {
        user: discordUser,
        expiresAt: Date.now() + OAUTH_SESSION_TTL_MS,
      });

      res.cookie('oauth_session', sessionId, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        path: '/',
        maxAge: OAUTH_SESSION_TTL_MS,
      });

      res.status(200).send(renderOAuthCallbackHtml({ ok: true }));
    } catch {
      res.status(200).send(
        renderOAuthCallbackHtml({
          ok: false,
          error: 'Network error while connecting to Discord. Please try again.',
        })
      );
    }
  };

  app.get('/auth/callback', handleOAuthCallback);
  app.get('/auth/callback/', handleOAuthCallback);

  // 3. Discord OAuth Auth Status (no tokens ever returned)
  app.get('/api/auth/status', (req, res) => {
    const { missingEnv } = getDiscordOAuthCredentials();
    const session = getSessionFromRequest(req);
    const linkedProfile = session ? findProfileByDiscordId(session.user.id) : null;
    const settings = getVerificationSettings();
    res.json({
      connected: Boolean(session),
      configured: missingEnv.length === 0,
      missingEnv,
      serverCommandHint: settings.serverCommandHint,
      user: session ? session.user : null,
      linkedProfile,
    });
  });

  // 4. Discord Logout
  app.post('/api/auth/logout', (req, res) => {
    if (!isAllowedMutationOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
      return;
    }
    const session = getSessionFromRequest(req);
    if (session) {
      getSessionStore().delete(session.sessionId);
    }
    res.clearCookie('oauth_session', {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/',
    });
    res.json({ ok: true });
  });

  // 5. Player Completes Verification on /verify with In-Game Code + Discord Login
  app.post('/api/verify/complete', async (req, res) => {
    if (!isAllowedMutationOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
      return;
    }
    const session = getSessionFromRequest(req);
    if (!session) {
      res.status(401).json({
        ok: false,
        error: 'Connect your Discord account first before entering the in-game code.',
      });
      return;
    }

    const parsed = completeVerificationSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid verification payload.',
      });
      return;
    }

    const result = redeemVerificationCodeForDiscordUser({
      code: parsed.data.code,
      discordUser: session.user,
      bio: parsed.data.bio,
      favoriteMode: parsed.data.favoriteMode,
      clan: parsed.data.clan,
      playstyleTag: parsed.data.playstyleTag,
    });

    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }

    const settings = getVerificationSettings();
    const appUrl = getConfiguredAppUrl();
    if (settings.verifiedWebhookEnabled && deps.onPlayerVerifiedWebhook) {
      const baseOrigin = appUrl || `https://${req.get('host') || 'tamilulagam.in'}`;
      void deps.onPlayerVerifiedWebhook({
        minecraftName: result.profile.minecraftName,
        edition: result.profile.edition,
        discordUsername: result.profile.discordUsername,
        discordGlobalName: result.profile.discordGlobalName,
        discordId: result.profile.discordId,
        profileUrl: `${baseOrigin}/verify?player=${encodeURIComponent(result.profile.minecraftName)}`,
      });
    }

    res.json({ ok: true, profile: result.profile });
  });

  // 6. Connected Player Updates Optional Website Profile Details
  app.patch('/api/verify/profile', (req, res) => {
    if (!isAllowedMutationOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
      return;
    }
    const session = getSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Sign in with Discord to edit your profile.' });
      return;
    }
    const parsed = updateProfileSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid profile fields.',
      });
      return;
    }

    const updated = updatePlayerProfileByDiscordId(session.user.id, parsed.data);
    if (!updated) {
      res.status(404).json({
        ok: false,
        error: 'No verified Minecraft profile found for your Discord account yet.',
      });
      return;
    }
    res.json({ ok: true, profile: updated });
  });

  // 7. Public Verified Profiles Directory & Individual Lookup
  app.get('/api/profiles', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const limitParam = Number(req.query.limit || 60);
    const profiles = listPublicProfiles(q, Number.isFinite(limitParam) ? limitParam : 60);
    res.json({
      ok: true,
      count: profiles.length,
      profiles,
    });
  });

  app.get('/api/profiles/:identifier', (req, res) => {
    const profile = findProfileByIdentifier(req.params.identifier || '');
    if (!profile) {
      res.status(404).json({ ok: false, error: 'Verified player profile not found.' });
      return;
    }
    res.json({ ok: true, profile });
  });

  // 8. Minecraft Server Interaction APIs (Server -> Website)
  app.post('/api/minecraft/code', (req, res) => {
    if (!verifyMinecraftServerSecret(req)) {
      res.status(401).json({ ok: false, error: 'Invalid Minecraft server plugin secret.' });
      return;
    }
    const parsed = minecraftCodeRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid player payload.',
      });
      return;
    }

    const pending = issueMinecraftVerificationCode(parsed.data);
    const appUrl = getConfiguredAppUrl();
    const verifyUrl = appUrl ? `${appUrl}/verify` : '/verify';
    const expiresInSeconds = Math.max(
      1,
      Math.round((Date.parse(pending.expiresAt) - Date.now()) / 1000)
    );

    res.json({
      ok: true,
      code: pending.code,
      minecraftName: pending.minecraftName,
      edition: pending.edition,
      expiresAt: pending.expiresAt,
      expiresInSeconds,
      verifyUrl,
    });
  });

  app.get('/api/minecraft/status', (req, res) => {
    if (!verifyMinecraftServerSecret(req)) {
      res.status(401).json({ ok: false, error: 'Invalid Minecraft server plugin secret.' });
      return;
    }
    const player =
      typeof req.query.player === 'string'
        ? req.query.player.trim()
        : typeof req.query.uuid === 'string'
        ? req.query.uuid.trim()
        : typeof req.query.discordId === 'string'
        ? req.query.discordId.trim()
        : '';

    if (!player) {
      res.status(400).json({ ok: false, error: 'Provide ?player=<ign> or ?uuid=<uuid>.' });
      return;
    }

    const profile = findProfileByIdentifier(player);
    res.json({
      ok: true,
      verified: Boolean(profile),
      profile: profile || null,
    });
  });

  app.get('/api/minecraft/profiles', (req, res) => {
    if (!verifyMinecraftServerSecret(req)) {
      res.status(401).json({ ok: false, error: 'Invalid Minecraft server plugin secret.' });
      return;
    }
    const profiles = listPublicProfiles('', 200);
    res.json({
      ok: true,
      count: profiles.length,
      profiles,
    });
  });

  // 9. Admin Verification & Minecraft Server Sync Management Endpoints
  app.get('/api/admin/verification/summary', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const { missingEnv } = getDiscordOAuthCredentials();
    const { secret, fromEnv } = getEffectivePluginSecret();
    const settings = getVerificationSettings();
    const pendingCodes = listPendingCodes();
    const profiles = listPublicProfiles('', 200);

    res.json({
      ok: true,
      oauthConfigured: missingEnv.length === 0,
      missingEnv,
      pluginSecret: secret,
      secretFromEnv: fromEnv,
      settings: {
        codeTtlMinutes: settings.codeTtlMinutes,
        verifiedWebhookEnabled: settings.verifiedWebhookEnabled,
        serverCommandHint: settings.serverCommandHint,
      },
      pendingCodes,
      profiles,
    });
  });

  app.post('/api/admin/verification/config', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const parsed = adminUpdateVerificationConfigSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid verification config.',
      });
      return;
    }

    const updated = updateVerificationSettings(parsed.data);
    const { secret, fromEnv } = getEffectivePluginSecret();
    res.json({
      ok: true,
      pluginSecret: secret,
      secretFromEnv: fromEnv,
      settings: {
        codeTtlMinutes: updated.codeTtlMinutes,
        verifiedWebhookEnabled: updated.verifiedWebhookEnabled,
        serverCommandHint: updated.serverCommandHint,
      },
    });
  });

  app.post('/api/admin/verification/simulate-code', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const parsed = adminSimulateCodeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Enter a valid Minecraft IGN.',
      });
      return;
    }

    const pending = issueMinecraftVerificationCode({
      minecraftName: parsed.data.minecraftName,
      edition: parsed.data.edition,
    });
    res.json({
      ok: true,
      pendingCode: pending,
    });
  });

  app.delete('/api/admin/verification/profiles/:id', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const deleted = deleteProfileById(req.params.id || '');
    if (!deleted) {
      res.status(404).json({ ok: false, error: 'Player profile not found.' });
      return;
    }
    res.json({ ok: true });
  });
}
