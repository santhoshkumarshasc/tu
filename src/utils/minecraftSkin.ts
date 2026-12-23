export interface MinecraftSkinUrls {
  cleanIgn: string;
  skinKey: string;
  hasJavaUuid: boolean;
  headUrls: string[];
  bodyUrls: string[];
  bustUrls: string[];
  skinTextureUrl: string;
}

const COMPACT_UUID_RE = /^[0-9a-f]{32}$/i;

export function stripBedrockPrefix(minecraftName: string): string {
  return String(minecraftName || '')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[^a-zA-Z0-9_ -]/g, '')
    .trim() || 'Steve';
}

export function normalizeUuidCompact(uuid?: string): string {
  const compact = String(uuid || '')
    .trim()
    .replace(/-/g, '')
    .toLowerCase();
  return COMPACT_UUID_RE.test(compact) ? compact : '';
}

export function isJavaUuid(uuid?: string): boolean {
  const compact = normalizeUuidCompact(uuid);
  if (!compact) return false;
  // Geyser/Floodgate assigns Bedrock players UUIDs starting with 00000000000000000009...
  if (compact.startsWith('0000000000000000')) return false;
  return true;
}

export function buildMinecraftSkinUrls(
  minecraftName: string,
  minecraftUuid?: string
): MinecraftSkinUrls {
  const cleanIgn = stripBedrockPrefix(minecraftName);
  const compactUuid = normalizeUuidCompact(minecraftUuid);
  const javaUuidValid = isJavaUuid(compactUuid);
  const encodedIgn = encodeURIComponent(cleanIgn);
  const skinKey = javaUuidValid ? compactUuid : encodedIgn;

  const headUrls = [
    `https://mc-heads.net/avatar/${skinKey}/96`,
    `https://minotar.net/helm/${encodedIgn}/96.png`,
    ...(javaUuidValid ? [`https://crafatar.com/avatars/${compactUuid}?size=96&overlay`] : []),
    'https://mc-heads.net/avatar/MHF_Steve/96',
  ];

  const bodyUrls = [
    `https://mc-heads.net/body/${skinKey}/220`,
    `https://minotar.net/armor/body/${encodedIgn}/180.png`,
    ...(javaUuidValid ? [`https://visage.surgeplay.com/full/220/${compactUuid}`] : []),
    'https://mc-heads.net/body/MHF_Steve/220',
  ];

  const bustUrls = [
    `https://mc-heads.net/player/${skinKey}/220`,
    `https://minotar.net/armor/bust/${encodedIgn}/180.png`,
    ...(javaUuidValid ? [`https://crafatar.com/renders/body/${compactUuid}?scale=6&overlay`] : []),
    'https://mc-heads.net/player/MHF_Steve/220',
  ];

  return {
    cleanIgn,
    skinKey,
    hasJavaUuid: javaUuidValid,
    headUrls,
    bodyUrls,
    bustUrls,
    skinTextureUrl: `https://mc-heads.net/skin/${skinKey}`,
  };
}
