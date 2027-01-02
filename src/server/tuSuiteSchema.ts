// Standalone validation for server-to-site payload. Excludes UUIDs, IPs and contact information.
export const metrics = ['kills', 'deaths', 'playtime', 'coins', 'mined', 'job-xp'] as const;
export type Metric = (typeof metrics)[number];
type Stats = Record<Metric, number>;
export type PlayerRecord = Stats & { id: number; name: string; rank: string; team: string; tag: string; joined: string; online: boolean };
export type SuiteSnapshot = { schema: 1; server: 'TamilUlagamSMP'; timestamp: string | null; received: string | null; online: number; max: number; players: PlayerRecord[] };
const ranks = new Set(['member', 'knight', 'warden', 'champion', 'sovereign']);
function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid object');
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length > max || /[\x00-\x1f]/.test(value)) throw new Error('Invalid text');
  return value;
}
function num(value: unknown, max = 1_000_000_000_000): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) throw new Error('Invalid number');
  return value;
}
export function emptySnapshot(): SuiteSnapshot {
  return {schema: 1, server: 'TamilUlagamSMP', timestamp: null, received: null, online: 0, max: 0, players: []};
}
export function validateSuiteSnapshot(value: unknown): SuiteSnapshot {
  const data = obj(value);
  if (data.schema !== 1 || !Array.isArray(data.players) || data.players.length > 2000) throw new Error('Invalid schema or player count');
  const stamp = text(data.timestamp, 48);
  const time = Date.parse(stamp);
  if (!Number.isFinite(time) || Math.abs(Date.now() - time) > 600_000) throw new Error('Invalid or stale timestamp');
  const ids = new Set<number>();
  const players = data.players.map(value => {
    const row = obj(value);
    const id = num(row.id), name = text(row.name, 32), rank = text(row.rank, 32);
    if (!id || ids.has(id) || !/^[A-Za-z0-9_.-]{1,32}$/.test(name) || !ranks.has(rank) || typeof row.online !== 'boolean') throw new Error('Invalid player');
    ids.add(id);
    const stats = Object.fromEntries(metrics.map(key => [key, num(row[key] ?? 0)])) as Stats;
    return {...stats, id, name, rank, team: text(row.team ?? '', 32), tag: text(row.tag ?? '', 64), joined: text(row.joined ?? '', 48), online: row.online};
  });
  const snapshot: SuiteSnapshot = {schema: 1, server:'TamilUlagamSMP', timestamp: stamp, received: new Date().toISOString(), online: num(data.online,100000), max: num(data.max,100000), players};
  // Firestore document hard limit is 1 MiB. Keep substantial field/storage overhead headroom.
  if (Buffer.byteLength(JSON.stringify(snapshot),'utf8') > 600_000) throw new Error('Snapshot exceeds storage limit');
  return snapshot;
}
