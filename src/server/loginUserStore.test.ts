import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoginUserStore } from './loginUserStore';

test('loginUserStore tracks Google and Discord logins, deduplicates, and computes counts', () => {
  const store = createLoginUserStore({ persist: false });

  const g1 = store.recordLoginUser({
    provider: 'google',
    providerUserId: 'uid_abc123',
    displayName: 'Karthik Gamer',
    email: 'karthik@example.com',
    avatarUrl: 'https://lh3.googleusercontent.com/avatar.png',
    role: 'admin',
    lastPath: '/admin',
    nowIso: '2026-12-20T10:00:00.000Z',
  });
  assert.ok(g1);
  assert.equal(g1.loginCount, 1);
  assert.equal(g1.role, 'admin');

  // Re-login increments count and keeps firstLoginAt
  const g2 = store.recordLoginUser({
    provider: 'google',
    providerUserId: 'uid_abc123',
    displayName: 'Karthik Gamer',
    email: 'karthik@example.com',
    role: 'player',
    lastPath: '/',
    nowIso: '2026-12-21T12:00:00.000Z',
  });
  assert.ok(g2);
  assert.equal(g2.loginCount, 2);
  assert.equal(g2.firstLoginAt, '2026-12-20T10:00:00.000Z');
  assert.equal(g2.lastLoginAt, '2026-12-21T12:00:00.000Z');
  // Never downgrades admin back to player on subsequent regular page visit
  assert.equal(g2.role, 'admin');

  // Discord lookup followed by Discord OAuth shares same discord:<id> key and upgrades provider
  store.recordLoginUser({
    provider: 'discord_lookup',
    providerUserId: '998877665544332211',
    displayName: 'TamilBuilder',
    username: 'tamilbuilder',
    lastPath: '/verify',
    nowIso: '2026-12-21T14:00:00.000Z',
  });

  store.recordLoginUser({
    provider: 'discord_oauth',
    providerUserId: '998877665544332211',
    displayName: 'TamilBuilder',
    username: 'tamilbuilder',
    avatarUrl: 'https://cdn.discordapp.com/avatars/123/abc.png',
    lastPath: '/verify',
    nowIso: '2026-12-22T09:00:00.000Z',
  });

  const summary = store.listLoginUsers();
  assert.equal(summary.counts.total, 2);
  assert.equal(summary.counts.google, 1);
  assert.equal(summary.counts.discordOAuth, 1);
  assert.equal(summary.counts.discordLookup, 0);
  assert.equal(summary.counts.admins, 1);

  // Sorted newest login first
  assert.equal(summary.users[0].id, 'discord:998877665544332211');
  assert.equal(summary.users[0].loginCount, 2);

  assert.equal(store.deleteLoginUser('google:uid_abc123'), true);
  assert.equal(store.deleteLoginUser('missing:id'), false);
  assert.equal(store.listLoginUsers().counts.total, 1);

  assert.equal(store.clearLoginUsers(), 1);
  assert.equal(store.listLoginUsers().counts.total, 0);
});

test('loginUserStore sanitizes unsafe avatar URLs and ignores empty IDs', () => {
  const store = createLoginUserStore({ persist: false });
  assert.equal(
    store.recordLoginUser({
      provider: 'google',
      providerUserId: '   ',
    }),
    null
  );

  const rec = store.recordLoginUser({
    provider: 'discord_oauth',
    providerUserId: '555666777888',
    displayName: 'Test\nUser',
    avatarUrl: 'javascript:alert(1)',
  });
  assert.ok(rec);
  assert.equal(rec.displayName, 'Test User');
  assert.equal(rec.avatarUrl, '');
});
