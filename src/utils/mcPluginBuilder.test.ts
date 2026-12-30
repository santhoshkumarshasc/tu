import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPluginBundleFiles,
  buildPluginBundleZipBytes,
  buildPluginCurlCommands,
  buildUserConfigJson,
  buildZipArchive,
  crc32,
  escapeYamlDoubleQuoted,
  PLUGIN_VERSION,
  sanitizeAllowedCommands,
  sanitizeCommandName,
  sanitizeRewardCommands,
  type PluginBundleConfig,
} from './mcPluginBuilder';

const SAMPLE_CONFIG: PluginBundleConfig = {
  siteUrl: 'https://tamilulagam.example.com/',
  apiSecret: 'super-secret-token-value-123456',
  serverCommandHint: '/LinkMC extra',
  codeTtlMinutes: 15,
  verifiedWebhookEnabled: true,
  discordGuildId: '123456789012345678',
  discordAutoNickname: true,
  discordNicknamePrefix: 'TU | ',
  discordVerifiedRoleId: '987654321098765432',
  showTitleOnJoin: true,
  titleGradientStart: '#22C55E',
  titleGradientEnd: '#FACC15',
  titleHeadline: 'VERIFY ACCOUNT',
  titleSubtitleTemplate: 'Code: {CODE} • {URL}',
  bedrockPrefix: '.',
  joinDelaySeconds: 3,
  pollIntervalSeconds: 25,
  respectRemoteConfig: true,
  enableSounds: true,
  allowRelink: false,
  requireVerifyForChat: true,
  blockCommandsWhileUnverified: true,
  allowedCommandsWhileUnverified: ['/Login', 'register', 'bad cmd!', 'HELP', 'login'],
  verifiedRewardCommands: ['/give {PLAYER} diamond 5', '   ', 'say {DISCORD} joined!'],
  titleMethod: 'minimessage',
  customVerifiedMessage: 'Welcome @{DISCORD}!',
  customUnverifiedPrompt: 'Please verify at {URL}',
};

test('crc32 matches standard IEEE test vector', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(crc32(bytes), 0xcbf43926);
});

test('sanitizers strip slashes, duplicates, and invalid tokens', () => {
  assert.equal(sanitizeCommandName('/LinkMC extra'), 'linkmc');
  assert.equal(sanitizeCommandName(''), 'verify');
  assert.deepEqual(sanitizeAllowedCommands(SAMPLE_CONFIG.allowedCommandsWhileUnverified), [
    'login',
    'register',
    'help',
  ]);
  assert.deepEqual(sanitizeRewardCommands(SAMPLE_CONFIG.verifiedRewardCommands), [
    'give {PLAYER} diamond 5',
    'say {DISCORD} joined!',
  ]);
  assert.equal(escapeYamlDoubleQuoted('a"b\\c\nd'), 'a\\"b\\\\c d');
});

test('bundle generates all v3.2 plugin, skript, build, workflow, and user config files with resync support', () => {
  assert.equal(PLUGIN_VERSION, '3.2.0');
  const files = buildPluginBundleFiles(SAMPLE_CONFIG, { includeSecret: true });
  const paths = files.map((f) => f.path);

  assert.equal(paths.length, 10);
  for (const expected of [
    'README.md',
    'pom.xml',
    'build.gradle',
    'settings.gradle',
    'src/main/java/in/tamilulagam/verify/TamilUlagamVerify.java',
    'src/main/resources/plugin.yml',
    'src/main/resources/config.yml',
    'skript/tamilulagam-verify.sk',
    'user-config/verify-user-config.json',
    '.github/workflows/build-jar.yml',
  ]) {
    assert.ok(paths.includes(expected), `Missing bundle file: ${expected}`);
  }

  const javaFile = files.find((f) => f.path.endsWith('TamilUlagamVerify.java'))!;
  assert.ok(javaFile.content.includes('verified-players.yml'));
  assert.ok(javaFile.content.includes('leaderboard-stats.yml'));
  assert.ok(javaFile.content.includes('BlockPlaceEvent'));
  assert.ok(javaFile.content.includes('tryReadVaultBalance'));
  assert.ok(javaFile.content.includes('/api/minecraft/resync'));
  assert.ok(javaFile.content.includes('/api/minecraft/poll'));
  assert.ok(javaFile.content.includes('/api/minecraft/leaderboard'));
  assert.ok(javaFile.content.includes('fastBurstUntil'));
  assert.ok(javaFile.content.includes('HttpClient.Version.HTTP_1_1'));
  assert.ok(javaFile.content.includes('X-Minecraft-Secret'));
  assert.ok(javaFile.content.includes('sanitizeSecret'));
  assert.ok(javaFile.content.includes('resyncVerifiedPlayersAsync'));
  assert.ok(javaFile.content.includes('playtimeSeconds'));
  assert.ok(javaFile.content.includes('op.isOnline()'));
  assert.ok(javaFile.content.includes('batchIndex'));

  const pluginYml = files.find((f) => f.path.endsWith('plugin.yml'))!;
  assert.ok(pluginYml.content.includes('softdepend: [Vault, PlaceholderAPI]'));
  assert.ok(pluginYml.content.includes('leaderboard'));

  const skriptFile = files.find((f) => f.path.endsWith('tamilulagam-verify.sk'))!;
  assert.ok(skriptFile.content.includes('tuResyncVerifiedUsers'));
  assert.ok(skriptFile.content.includes('tuSyncLeaderboard'));
  assert.ok(skriptFile.content.includes('playtimeMinutes'));
  assert.ok(skriptFile.content.includes('X-Minecraft-Secret'));
  assert.ok(skriptFile.content.includes('on place:'));
  assert.ok(skriptFile.content.includes('/api/minecraft/resync'));
  assert.ok(skriptFile.content.includes('/api/minecraft/leaderboard'));

  const curlSnippet = buildPluginCurlCommands(SAMPLE_CONFIG, { includeSecret: true });
  assert.ok(curlSnippet.includes('/api/minecraft/resync'));
  assert.ok(curlSnippet.includes('/api/minecraft/poll'));
  assert.ok(curlSnippet.includes('X-Minecraft-Secret'));

  const userCfg = JSON.parse(buildUserConfigJson(SAMPLE_CONFIG, { includeSecret: true })) as {
    schemaVersion: string;
    portal: { apiSecret: string };
    behavior: { requireVerifyForChat: boolean };
  };
  assert.equal(userCfg.schemaVersion, PLUGIN_VERSION);
  assert.equal(userCfg.portal.apiSecret, SAMPLE_CONFIG.apiSecret);
  assert.equal(userCfg.behavior.requireVerifyForChat, true);
});

test('includeSecret: false redacts apiSecret from every generated file', () => {
  const files = buildPluginBundleFiles(SAMPLE_CONFIG, { includeSecret: false });
  for (const file of files) {
    assert.equal(
      file.content.includes(SAMPLE_CONFIG.apiSecret),
      false,
      `Secret leaked in ${file.path}`
    );
  }
  assert.equal(
    buildPluginCurlCommands(SAMPLE_CONFIG, { includeSecret: false }).includes(SAMPLE_CONFIG.apiSecret),
    false
  );
});

test('buildZipArchive and buildPluginBundleZipBytes emit valid ZIP headers', () => {
  const simpleZip = buildZipArchive([{ path: 'hello.txt', content: 'hello world' }]);
  const sv = new DataView(simpleZip.buffer, simpleZip.byteOffset, simpleZip.byteLength);
  assert.equal(sv.getUint32(0, true), 0x04034b50); // Local file header signature
  assert.equal(sv.getUint32(simpleZip.length - 22, true), 0x06054b50); // EOCD signature
  assert.equal(sv.getUint16(simpleZip.length - 12, true), 1); // Total entries

  const bundleZip = buildPluginBundleZipBytes(SAMPLE_CONFIG, { includeSecret: false });
  const bv = new DataView(bundleZip.buffer, bundleZip.byteOffset, bundleZip.byteLength);
  assert.equal(bv.getUint32(0, true), 0x04034b50);
  assert.equal(bv.getUint32(bundleZip.length - 22, true), 0x06054b50);
  assert.equal(bv.getUint16(bundleZip.length - 12, true), 10);
});
