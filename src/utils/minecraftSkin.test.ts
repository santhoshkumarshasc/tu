import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMinecraftSkinUrls,
  isJavaUuid,
  normalizeUuidCompact,
  stripBedrockPrefix,
} from './minecraftSkin.js';

test('stripBedrockPrefix removes Floodgate dots and unsafe characters', () => {
  assert.equal(stripBedrockPrefix('.BedrockGamer'), 'BedrockGamer');
  assert.equal(stripBedrockPrefix('  KarthikMC  '), 'KarthikMC');
  assert.equal(stripBedrockPrefix('...'), 'Steve');
});

test('isJavaUuid distinguishes real Java UUIDs from Floodgate Bedrock UUIDs', () => {
  assert.equal(isJavaUuid('069a79f4-44e9-4726-a5be-fca90e38aaf5'), true);
  assert.equal(isJavaUuid('00000000-0000-0000-0009-01f123456789'), false);
  assert.equal(isJavaUuid('not-a-uuid'), false);
  assert.equal(normalizeUuidCompact('069a79f4-44e9-4726-a5be-fca90e38aaf5'), '069a79f444e94726a5befca90e38aaf5');
});

test('buildMinecraftSkinUrls uses UUID for Java skins and IGN fallback for Bedrock players', () => {
  const javaSkin = buildMinecraftSkinUrls('Notch', '069a79f4-44e9-4726-a5be-fca90e38aaf5');
  assert.equal(javaSkin.hasJavaUuid, true);
  assert.equal(javaSkin.skinKey, '069a79f444e94726a5befca90e38aaf5');
  assert.ok(javaSkin.bodyUrls[0].includes('mc-heads.net/body/069a79f444e94726a5befca90e38aaf5/220'));
  assert.ok(javaSkin.headUrls.some((u) => u.includes('crafatar.com/avatars/069a79f444e94726a5befca90e38aaf5')));

  const bedrockSkin = buildMinecraftSkinUrls(
    '.SodaPlayer',
    '00000000-0000-0000-0009-01f123456789'
  );
  assert.equal(bedrockSkin.hasJavaUuid, false);
  assert.equal(bedrockSkin.cleanIgn, 'SodaPlayer');
  assert.equal(bedrockSkin.skinKey, 'SodaPlayer');
  assert.ok(bedrockSkin.bodyUrls[0].includes('mc-heads.net/body/SodaPlayer/220'));
  assert.ok(bedrockSkin.bustUrls[0].includes('mc-heads.net/player/SodaPlayer/220'));
});
