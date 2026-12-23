import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  buildVerifiedNotifyDeliveryStatus,
  hasRenderableDiscordEmbed,
  loadDiscordRelayCache,
  loadVerifiedNotifyStatus,
  sanitizeDiscordErrorMessage,
  saveDiscordRelayCache,
  saveVerifiedNotifyStatus,
} from './discordNotifyHelper';

test('hasRenderableDiscordEmbed rejects empty or color-only embeds', () => {
  assert.equal(hasRenderableDiscordEmbed(null), false);
  assert.equal(hasRenderableDiscordEmbed({}), false);
  assert.equal(hasRenderableDiscordEmbed({ color: 0x047857 }), false);
  assert.equal(hasRenderableDiscordEmbed({ title: '   ', fields: [] }), false);
  assert.equal(hasRenderableDiscordEmbed({ title: 'Player Verified' }), true);
  assert.equal(hasRenderableDiscordEmbed({ fields: [{ name: 'IGN', value: 'Steve' }] }), true);
});

test('sanitizeDiscordErrorMessage redacts tokens and webhook URLs', () => {
  const msg =
    'POST https://discord.com/api/webhooks/123456789012345678/abcDEF_123456 failed with Bot secretTokenValue123456789012345';
  const cleaned = sanitizeDiscordErrorMessage(msg);
  assert.equal(cleaned.includes('abcDEF_123456'), false);
  assert.equal(cleaned.includes('secretTokenValue123456789012345'), false);
  assert.equal(cleaned.includes('[redacted-webhook]'), true);
  assert.equal(cleaned.includes('Bot [redacted]'), true);
});

test('discord relay cache and verified notification status persist cleanly across restarts', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tu-discord-helper-'));
  try {
    const relayFile = path.join(tmpDir, 'discord-relay.json');
    saveDiscordRelayCache(
      {
        enabled: true,
        webhookUrl: 'https://discord.com/api/webhooks/123456789012345678/testtoken',
        botUsername: 'Tamil Ulagam Bot',
        avatarUrl: '',
        mentionRoleId: '',
        embedColor: '#047857',
        notifyOnSubmitted: true,
        notifyOnStatusChange: true,
        notifyOnAdminInvite: false,
        dmEnabled: true,
        dmRecipientUserIds: '123456789012345678',
        botToken: 'example-bot-token-value',
        notifyApplicantStatusDm: false,
      },
      relayFile
    );
    const loadedRelay = loadDiscordRelayCache(relayFile);
    assert.ok(loadedRelay);
    assert.equal(loadedRelay.enabled, true);
    assert.equal(loadedRelay.botUsername, 'Tamil Ulagam Bot');
    assert.equal(loadedRelay.botToken, 'example-bot-token-value');

    const statusFile = path.join(tmpDir, 'verified-notify-status.json');
    const status = buildVerifiedNotifyDeliveryStatus({
      minecraftName: 'KarthikMC',
      channelAttempted: true,
      channelResult: { ok: false, error: 'Bot Token rejected (401)' },
      webhookAttempted: true,
      webhookResult: { ok: true },
      attemptedAt: '2026-12-23T02:00:00.000Z',
    });
    assert.equal(status.overallOk, false);
    assert.equal(status.channelOk, false);
    assert.equal(status.webhookOk, true);
    saveVerifiedNotifyStatus(status, statusFile);

    const loadedStatus = loadVerifiedNotifyStatus(statusFile);
    assert.deepEqual(loadedStatus, status);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
