import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RECRUITMENT_CONFIG } from '../types';
import {
  buildBackupDiffSummary,
  canonicalSerialize,
  classifyCloudSyncStatus,
  computeBrowserSha256,
  estimateUtf8Bytes,
  sanitizeBackupNote,
  stripUndefinedDeep,
} from './firebaseStorageTools';

test('canonicalSerialize produces deterministic output regardless of property order and computes valid SHA-256', async () => {
  const a = canonicalSerialize({ b: 2, a: 1, nested: { y: true, x: 'hi' } });
  const b = canonicalSerialize({ nested: { x: 'hi', y: true }, a: 1, b: 2 });
  assert.equal(a, b);

  const hash = await computeBrowserSha256(a);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.ok(estimateUtf8Bytes({ ok: true }) > 0);
});

test('stripUndefinedDeep removes undefined keys recursively without mutating arrays', () => {
  const cleaned = stripUndefinedDeep({
    keep: 'yes',
    drop: undefined,
    nested: { a: 1, b: undefined },
    list: [1, undefined, { x: 2, y: undefined }],
  });
  assert.deepEqual(cleaned, {
    keep: 'yes',
    nested: { a: 1 },
    list: [1, { x: 2 }],
  });
});

test('buildBackupDiffSummary identifies modified sections and count deltas cleanly', () => {
  const modified = structuredClone(DEFAULT_RECRUITMENT_CONFIG);
  modified.siteCustomization.teamMembers = [];
  modified.siteCustomization.heroTitle = 'SEASON 2 PREVIEW';

  const diff = buildBackupDiffSummary(modified, DEFAULT_RECRUITMENT_CONFIG);
  assert.ok(diff.changedSections.includes('brand'));
  assert.ok(diff.changedSections.includes('team'));
  const teamItem = diff.items.find((i) => i.key === 'team');
  assert.ok(teamItem);
  assert.equal(teamItem.backupCount, 0);
  assert.ok(teamItem.delta < 0);
});

test('classifyCloudSyncStatus and sanitizeBackupNote handle edge states safely', () => {
  assert.equal(classifyCloudSyncStatus(null, null), 'empty');
  assert.equal(classifyCloudSyncStatus('abc', null), 'local_only');
  assert.equal(classifyCloudSyncStatus(null, 'abc'), 'cloud_only');
  assert.equal(classifyCloudSyncStatus('abc', 'ABC'), 'in_sync');
  assert.equal(classifyCloudSyncStatus('abc', 'def'), 'diverged');
  assert.equal(sanitizeBackupNote('  Before\n\tevent  ').length > 0, true);
});
