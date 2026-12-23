import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  computePayloadDigest,
  inspectServerDataStores,
  readResilientJson,
  verifyAndUpgradeServerStores,
  writeResilientJson,
} from './resilientStore';

test('writeResilientJson creates SHA-256 checksummed envelope with .bak backup and strict permissions', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tu-resilient-'));
  const filePath = path.join(tmpDir, 'sample-store.json');

  try {
    const mtime = writeResilientJson(filePath, { count: 42, items: ['a', 'b'] });
    assert.ok(mtime > 0);
    assert.equal(fs.existsSync(filePath), true);
    assert.equal(fs.existsSync(`${filePath}.bak`), true);

    const read = readResilientJson<{ count: number; items: string[] }>(filePath);
    assert.equal(read.ok, true);
    assert.equal(read.format, 'envelope');
    assert.equal(read.integrityOk, true);
    assert.equal(read.recoveredFromBackup, false);
    assert.deepEqual(read.data, { count: 42, items: ['a', 'b'] });

    const mode = fs.statSync(filePath).mode & 0o777;
    assert.equal(mode, 0o600);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readResilientJson automatically recovers from .bak when primary is corrupted or tampered', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tu-resilient-recover-'));
  const filePath = path.join(tmpDir, 'poll-votes.json');

  try {
    writeResilientJson(filePath, { step: 1 });
    writeResilientJson(filePath, { step: 2 });

    // Simulate primary corruption (partial JSON) -> recovers previous verified .bak ({ step: 1 })
    fs.writeFileSync(filePath, '{"broken": ', 'utf-8');
    const recoveredTruncated = readResilientJson<{ step: number }>(filePath);
    assert.equal(recoveredTruncated.ok, true);
    assert.equal(recoveredTruncated.recoveredFromBackup, true);
    assert.deepEqual(recoveredTruncated.data, { step: 1 });

    // Simulate checksum tampering -> rejects tampered primary and restores verified .bak
    const fakePayload = { step: 999 };
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        __storeVersion: 1,
        __sha256: computePayloadDigest(JSON.stringify({ step: 123 })),
        __savedAt: new Date().toISOString(),
        payload: fakePayload,
      }),
      'utf-8'
    );
    const recoveredTampered = readResilientJson<{ step: number }>(filePath);
    assert.equal(recoveredTampered.ok, true);
    assert.equal(recoveredTampered.recoveredFromBackup, true);
    assert.deepEqual(recoveredTampered.data, { step: 1 });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('verifyAndUpgradeServerStores upgrades legacy raw JSON files into checksummed envelopes with backups', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tu-resilient-upgrade-'));
  const loginFile = path.join(tmpDir, 'login-users.json');

  try {
    fs.writeFileSync(
      loginFile,
      JSON.stringify({ users: [{ id: 'google:u1', provider: 'google', providerUserId: 'u1' }] }),
      'utf-8'
    );

    const before = inspectServerDataStores(tmpDir);
    const beforeEntry = before.stores.find((s) => s.id === 'login-users');
    assert.equal(beforeEntry?.status, 'legacy');
    assert.equal(beforeEntry?.hasBackup, false);

    const upgraded = verifyAndUpgradeServerStores(tmpDir);
    assert.equal(upgraded.upgradedCount, 1);

    const afterEntry = upgraded.health.stores.find((s) => s.id === 'login-users');
    assert.equal(afterEntry?.status, 'verified');
    assert.equal(afterEntry?.hasBackup, true);
    assert.equal(afterEntry?.permissionsMode, '0600');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
