import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import {
  batchPollVerificationStatus,
  getAllVerifiedProfiles,
  getVerificationSettings,
  getVerificationSyncMeta,
  listUnregisteredPlayers,
  markVerificationSyncMeta,
  mergeVerifiedProfilesFromRemote,
  syncVerifiedRosterWithMinecraftServer,
  unverifyProfileByIdentifier,
  updateVerificationSettings,
  upsertVerifiedProfileFromPending,
} from './verificationStore.js';

const STORE_FILE = path.resolve(process.cwd(), '.data', 'verification-store.json');
const STORE_BAK_FILE = `${STORE_FILE}.bak`;

type StoreSnapshot = {
  hadExisting: boolean;
  previousContent: string | null;
  hadExistingBak: boolean;
  previousBakContent: string | null;
};

function snapshotVerificationStore(): StoreSnapshot {
  const hadExisting = fs.existsSync(STORE_FILE);
  const previousContent = hadExisting ? fs.readFileSync(STORE_FILE, 'utf-8') : null;
  const hadExistingBak = fs.existsSync(STORE_BAK_FILE);
  const previousBakContent = hadExistingBak ? fs.readFileSync(STORE_BAK_FILE, 'utf-8') : null;
  if (fs.existsSync(STORE_BAK_FILE)) fs.unlinkSync(STORE_BAK_FILE);
  return { hadExisting, previousContent, hadExistingBak, previousBakContent };
}

function resetVerificationStoreMemoryAndDisk(snap: StoreSnapshot): void {
  globalThis.__tuVerificationStore = undefined;
  globalThis.__tuVerificationStoreMtimeMs = undefined;
  if (snap.hadExisting && snap.previousContent !== null) {
    fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
    fs.writeFileSync(STORE_FILE, snap.previousContent, 'utf-8');
  } else if (fs.existsSync(STORE_FILE)) {
    fs.unlinkSync(STORE_FILE);
  }
  if (snap.hadExistingBak && snap.previousBakContent !== null) {
    fs.mkdirSync(path.dirname(STORE_BAK_FILE), { recursive: true });
    fs.writeFileSync(STORE_BAK_FILE, snap.previousBakContent, 'utf-8');
  } else if (fs.existsSync(STORE_BAK_FILE)) {
    fs.unlinkSync(STORE_BAK_FILE);
  }
}

test('mergeVerifiedProfilesFromRemote adds, updates newer profiles, and respects removedIdentifiers', (t) => {
  const snap = snapshotVerificationStore();
  if (fs.existsSync(STORE_FILE)) fs.unlinkSync(STORE_FILE);
  globalThis.__tuVerificationStoreMtimeMs = 0;
  globalThis.__tuVerificationStore = {
    settings: {
      pluginSecret: 'test-secret-123456',
      codeTtlMinutes: 10,
      verifiedWebhookEnabled: true,
      serverCommandHint: '/verify',
      discordGuildId: '',
      discordAutoNickname: true,
      discordNicknamePrefix: 'TU | ',
      discordVerifiedRoleId: '',
      showTitleOnJoin: true,
      titleGradientStart: '#22C55E',
      titleGradientEnd: '#FACC15',
      titleHeadline: 'VERIFY ACCOUNT',
      titleSubtitleTemplate: 'Code: {CODE} • {URL}',
      bedrockPrefix: '.',
      joinDelaySeconds: 2,
      pollIntervalSeconds: 20,
      respectRemoteConfig: true,
      enableSounds: true,
      allowRelink: true,
      requireVerifyForChat: false,
      blockCommandsWhileUnverified: false,
      allowedCommandsWhileUnverified: ['login'],
      verifiedRewardCommands: [],
      titleMethod: 'skript',
      customVerifiedMessage: 'Linked @{DISCORD}',
      customUnverifiedPrompt: 'Run /verify',
    },
    pendingCodes: [],
    profiles: [],
    unregisteredPlayers: [],
    lastCloudSavedAt: null,
    lastServerResyncAt: null,
  };

  t.after(() => {
    resetVerificationStoreMemoryAndDisk(snap);
  });

  const merged = mergeVerifiedProfilesFromRemote(
    [
      {
        id: 'plr_111111111111111111',
        minecraftName: 'KarthikMC',
        minecraftUuid: '',
        edition: 'java',
        discordId: '111111111111111111',
        discordUsername: 'karthik',
        discordGlobalName: 'Karthik',
        discordAvatarUrl: 'https://cdn.discordapp.com/embed/avatars/0.png',
        verifiedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        bio: '',
        favoriteMode: 'Survival SMP',
        clan: '',
        playstyleTag: 'Verified Member',
      },
      {
        id: 'plr_222222222222222222',
        minecraftName: 'RevokedPlayer',
        discordId: '222222222222222222',
        discordUsername: 'revoked',
      },
    ],
    { removedIdentifiers: ['revokedplayer'] }
  );

  assert.equal(merged.added, 1);
  assert.equal(merged.total, 1);
  assert.equal(getAllVerifiedProfiles()[0]?.minecraftName, 'KarthikMC');

  // Newer remote timestamp updates bio & enriches UUID
  const updated = mergeVerifiedProfilesFromRemote([
    {
      id: 'plr_111111111111111111',
      minecraftName: 'KarthikMC',
      minecraftUuid: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      discordId: '111111111111111111',
      discordUsername: 'karthik',
      bio: 'SMP builder',
      updatedAt: '2026-02-01T00:00:00.000Z',
    },
  ]);

  assert.equal(updated.updated, 1);
  assert.equal(getAllVerifiedProfiles()[0]?.minecraftUuid, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
  assert.equal(getAllVerifiedProfiles()[0]?.bio, 'SMP builder');
});

test('syncVerifiedRosterWithMinecraftServer enriches UUIDs, detects revoked online players, and records unverified', (t) => {
  const snap = snapshotVerificationStore();
  if (fs.existsSync(STORE_FILE)) fs.unlinkSync(STORE_FILE);
  globalThis.__tuVerificationStoreMtimeMs = 0;
  globalThis.__tuVerificationStore = {
    settings: {
      pluginSecret: 'test-secret-123456',
      codeTtlMinutes: 10,
      verifiedWebhookEnabled: true,
      serverCommandHint: '/verify',
      discordGuildId: '',
      discordAutoNickname: true,
      discordNicknamePrefix: 'TU | ',
      discordVerifiedRoleId: '',
      showTitleOnJoin: true,
      titleGradientStart: '#22C55E',
      titleGradientEnd: '#FACC15',
      titleHeadline: 'VERIFY ACCOUNT',
      titleSubtitleTemplate: 'Code: {CODE} • {URL}',
      bedrockPrefix: '.',
      joinDelaySeconds: 2,
      pollIntervalSeconds: 20,
      respectRemoteConfig: true,
      enableSounds: true,
      allowRelink: true,
      requireVerifyForChat: false,
      blockCommandsWhileUnverified: false,
      allowedCommandsWhileUnverified: ['login'],
      verifiedRewardCommands: [],
      titleMethod: 'skript',
      customVerifiedMessage: 'Linked @{DISCORD}',
      customUnverifiedPrompt: 'Run /verify',
    },
    pendingCodes: [],
    profiles: [],
    unregisteredPlayers: [],
    lastCloudSavedAt: null,
    lastServerResyncAt: null,
  };

  t.after(() => {
    resetVerificationStoreMemoryAndDisk(snap);
  });

  upsertVerifiedProfileFromPending({
    minecraftName: 'ArjunMC',
    minecraftUuid: '',
    edition: 'java',
    discordUser: {
      id: '333333333333333333',
      username: 'arjun',
      globalName: 'Arjun',
      avatarUrl: 'https://cdn.discordapp.com/embed/avatars/2.png',
    },
  });

  upsertVerifiedProfileFromPending({
    minecraftName: 'RemovedUser',
    minecraftUuid: '99999999-9999-9999-9999-999999999999',
    edition: 'java',
    discordUser: {
      id: '444444444444444444',
      username: 'removeduser',
      globalName: 'Removed',
      avatarUrl: 'https://cdn.discordapp.com/embed/avatars/3.png',
    },
  });

  const removed = unverifyProfileByIdentifier('RemovedUser');
  assert.ok(removed);

  const syncRes = syncVerifiedRosterWithMinecraftServer([
    {
      minecraftName: 'ArjunMC',
      minecraftUuid: '12345678-1234-1234-1234-1234567890ab',
      edition: 'java',
      verifiedLocally: true,
    },
    {
      minecraftName: 'RemovedUser',
      minecraftUuid: '99999999-9999-9999-9999-999999999999',
      edition: 'java',
      verifiedLocally: true,
    },
    {
      minecraftName: '.BedrockGuest',
      minecraftUuid: '00000000-0000-0000-0009-01f123456789',
      edition: 'bedrock',
      verifiedLocally: false,
    },
  ]);

  assert.equal(syncRes.updatedUuids, 1);
  assert.equal(syncRes.recordedUnverified, 2);
  assert.deepEqual(syncRes.verifiedNames, ['ArjunMC']);
  assert.deepEqual(syncRes.revokedNames, ['RemovedUser']);

  const unregisteredNames = listUnregisteredPlayers().map((u) => u.minecraftName);
  assert.ok(unregisteredNames.includes('RemovedUser'));
  assert.ok(unregisteredNames.includes('.BedrockGuest'));

  markVerificationSyncMeta({ lastCloudSavedAt: '2026-03-01T10:00:00.000Z' });
  const meta = getVerificationSyncMeta();
  assert.equal(meta.lastCloudSavedAt, '2026-03-01T10:00:00.000Z');
  assert.ok(meta.lastServerResyncAt);
});

test('updateVerificationSettings sanitizes and persists verified Discord channel notification config', (t) => {
  const snap = snapshotVerificationStore();
  globalThis.__tuVerificationStore = undefined;
  globalThis.__tuVerificationStoreMtimeMs = undefined;

  t.after(() => {
    resetVerificationStoreMemoryAndDisk(snap);
  });

  const saved = updateVerificationSettings({
    verifiedNotifyChannelId: '123456789012345678',
    verifiedNotifyMode: 'embed_and_text',
    verifiedNotifyTextTemplate: 'Welcome {MENTION} ({PLAYER})!',
    verifiedNotifyEmbedTitle: 'Verified: {PLAYER}',
    verifiedNotifyEmbedColor: '#15803D',
  });

  assert.equal(saved.verifiedNotifyChannelId, '123456789012345678');
  assert.equal(saved.verifiedNotifyMode, 'embed_and_text');
  assert.equal(saved.verifiedNotifyTextTemplate, 'Welcome {MENTION} ({PLAYER})!');
  assert.equal(saved.verifiedNotifyEmbedTitle, 'Verified: {PLAYER}');
  assert.equal(saved.verifiedNotifyEmbedColor, '#15803D');

  // Force cold reload from disk
  globalThis.__tuVerificationStore = undefined;
  const reloaded = getVerificationSettings();
  assert.equal(reloaded.verifiedNotifyChannelId, '123456789012345678');
  assert.equal(reloaded.verifiedNotifyMode, 'embed_and_text');
  assert.equal(reloaded.verifiedNotifyTextTemplate, 'Welcome {MENTION} ({PLAYER})!');
  assert.equal(reloaded.verifiedNotifyEmbedTitle, 'Verified: {PLAYER}');
  assert.equal(reloaded.verifiedNotifyEmbedColor, '#15803D');

  // Rejects non-snowflake channel IDs safely
  const sanitizedInvalid = updateVerificationSettings({
    verifiedNotifyChannelId: 'not-a-snowflake',
  });
  assert.equal(sanitizedInvalid.verifiedNotifyChannelId, '');
});

test('batchPollVerificationStatus resolves verified, revoked, and pending counts in one pass', (t) => {
  const snap = snapshotVerificationStore();
  globalThis.__tuVerificationStore = undefined;
  globalThis.__tuVerificationStoreMtimeMs = undefined;

  t.after(() => {
    resetVerificationStoreMemoryAndDisk(snap);
  });

  upsertVerifiedProfileFromPending({
    minecraftName: 'FastPlayer',
    minecraftUuid: '11111111-2222-3333-4444-555555555555',
    edition: 'java',
    discordUser: {
      id: '777777777777777777',
      username: 'fastplayer',
      globalName: 'Fast Player',
      avatarUrl: 'https://cdn.discordapp.com/embed/avatars/0.png',
    },
  });

  const pollRes = batchPollVerificationStatus([
    {
      minecraftName: 'FastPlayer',
      minecraftUuid: '11111111-2222-3333-4444-555555555555',
      verifiedLocally: false,
    },
    {
      minecraftName: 'RevokedPlayer',
      minecraftUuid: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      verifiedLocally: true,
    },
    {
      minecraftName: 'PendingGuest',
      verifiedLocally: false,
    },
  ]);

  assert.equal(pollRes.verified.length, 1);
  assert.equal(pollRes.verified[0]?.minecraftName, 'FastPlayer');
  assert.equal(pollRes.revoked.length, 1);
  assert.equal(pollRes.revoked[0]?.minecraftName, 'RevokedPlayer');
  assert.equal(pollRes.pendingCount, 1);
});
