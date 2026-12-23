import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  createPollAlertStore,
  maskDiscordWebhookUrl,
  renderPollAlertTemplate,
} from './pollAlertStore';

test('pollAlertStore persists separate poll alert config, preserves/clears webhook, and masks secrets', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tu-poll-alert-'));
  try {
    const file = path.join(tmpDir, 'poll-alert-config.json');
    const store = createPollAlertStore({ storeFile: file });

    const initial = store.getAdminSnapshot();
    assert.equal(initial.enabled, false);
    assert.equal(initial.webhookUrlConfigured, false);
    assert.equal(initial.deliveryMethod, 'webhook');

    const webhook = 'https://discord.com/api/webhooks/123456789012345678/superSecretToken9876';
    store.updateConfig({
      enabled: true,
      deliveryMethod: 'both',
      webhookUrl: webhook,
      channelId: '987654321098765432',
      botUsername: 'TU Polls Bot',
      embedColor: '#38BDF8',
      mode: 'embed_and_text',
      notifyOnNewPoll: true,
      notifyOnVote: true,
      notifyOnReset: true,
    });

    // Reload from disk in a fresh store instance
    const reloaded = createPollAlertStore({ storeFile: file });
    const rawCfg = reloaded.getConfig();
    assert.equal(rawCfg.enabled, true);
    assert.equal(rawCfg.deliveryMethod, 'both');
    assert.equal(rawCfg.webhookUrl, webhook);
    assert.equal(rawCfg.channelId, '987654321098765432');
    assert.equal(rawCfg.embedColor, '#38BDF8');

    // Admin snapshot must mask webhook token
    const snapshot = reloaded.getAdminSnapshot();
    assert.equal(snapshot.webhookUrlConfigured, true);
    assert.equal(snapshot.webhookUrlPreview.includes('superSecretToken'), false);
    assert.equal(snapshot.webhookUrlPreview.endsWith('9876'), true);

    // Updating without webhookUrl preserves the saved webhook
    reloaded.updateConfig({ botUsername: 'Updated Polls Bot' });
    assert.equal(reloaded.getConfig().webhookUrl, webhook);
    assert.equal(reloaded.getConfig().botUsername, 'Updated Polls Bot');

    // clearWebhookUrl explicitly wipes it
    reloaded.updateConfig({ clearWebhookUrl: true });
    assert.equal(reloaded.getConfig().webhookUrl, '');
    assert.equal(reloaded.getAdminSnapshot().webhookUrlConfigured, false);

    // Alert status redacts accidental webhook tokens
    reloaded.recordAlertStatus({
      attemptedAt: '2026-12-23T02:15:00.000Z',
      minecraftName: '',
      eventType: 'vote',
      pollTitle: 'Weekend Event?',
      channelAttempted: false,
      channelOk: null,
      webhookAttempted: true,
      webhookOk: false,
      webhookError: `Failed posting to ${webhook}`,
      overallOk: false,
    });
    const afterErr = reloaded.getAdminSnapshot().lastAlertStatus;
    assert.ok(afterErr);
    assert.equal(afterErr.overallOk, false);
    assert.equal(afterErr.webhookError?.includes('superSecretToken'), false);
    assert.equal(afterErr.webhookError?.includes('[redacted-webhook]'), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('maskDiscordWebhookUrl and renderPollAlertTemplate format cleanly', () => {
  assert.equal(maskDiscordWebhookUrl('invalid-url'), '');
  assert.equal(
    maskDiscordWebhookUrl('https://discord.com/api/webhooks/111111111111111111/abcdefghij'),
    'https://discord.com/api/webhooks/111111111111111111/••••ghij'
  );
  assert.equal(
    renderPollAlertTemplate('{ACTION}: **{OPTION}** on *{POLL}* ({TOTAL} votes) — {VOTER}', {
      action: 'New vote',
      option: 'Keep Classic',
      poll: 'Season 1 Rules',
      total: 14,
      voter: 'Web Voter · #A1B2',
    }),
    'New vote: **Keep Classic** on *Season 1 Rules* (14 votes) — Web Voter · #A1B2'
  );
});
