import type { Express } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { emptySnapshot, metrics, validateSuiteSnapshot, type Metric, type SuiteSnapshot } from './tuSuiteSchema.js';

const APP_NAME = 'tu-suite-sync';
function database() {
  const raw = process.env.TU_SUITE_FIREBASE_SERVICE_ACCOUNT_JSON;
  const dbId = process.env.TU_SUITE_FIRESTORE_DATABASE_ID;
  if (!raw || !dbId) throw new Error('TU suite Firestore not configured');
  const app = getApps().find(a => a.name === APP_NAME) ?? initializeApp(
    {credential: cert(JSON.parse(raw))}, APP_NAME
  );
  return getFirestore(app, dbId);
}
function document() {return database().collection('tu_suite_public_sync').doc('current');}
function validToken(header: string | undefined) {
  const token = process.env.TU_SYNC_TOKEN || '';
  if (token.length < 24 || !header) return false;
  const expected = Buffer.from('Bearer ' + token), actual = Buffer.from(header);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
export interface SuiteSnapshotStore {
  read(): Promise<SuiteSnapshot>;
  write(snapshot: SuiteSnapshot): Promise<boolean>;
}

const firestoreStore: SuiteSnapshotStore = {
  async read() {
    const doc = await document().get();
    return doc.exists ? doc.data() as SuiteSnapshot : emptySnapshot();
  },
  async write(parsed) {
    const ref = document();
    return ref.firestore.runTransaction(async tx => {
      const current = await tx.get(ref);
      const oldTime = current.exists ? Date.parse(String(current.data()?.timestamp || '')) : NaN;
      if (Number.isFinite(oldTime) && oldTime >= Date.parse(parsed.timestamp!)) return false;
      tx.set(ref, parsed);
      return true;
    });
  },
};

export function registerTuSuiteRoutes(app: Express, store: SuiteSnapshotStore = firestoreStore): void {
  app.post('/api/v1/minecraft/snapshot', async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    if ((process.env.TU_SYNC_TOKEN || '').length < 24) {res.status(503).json({error:'Suite sync is not configured'});return;}
    if (!validToken(req.header('Authorization'))) {res.status(401).json({error:'Unauthorized'});return;}
    if (!req.is('application/json')) {res.status(415).json({error:'JSON required'});return;}
    let parsed: SuiteSnapshot;
    try {parsed = validateSuiteSnapshot(req.body);} catch {res.status(400).json({error:'Invalid snapshot'});return;}
    try {
      if (!await store.write(parsed)) {
        res.status(409).json({error:'Snapshot is not newer than the stored snapshot'});
        return;
      }
      res.json({ok:true, players:parsed.players.length});
    } catch (error) {console.error('TU Suite snapshot write failed:', error instanceof Error ? error.name : 'Unknown');res.status(503).json({error:'Storage not available'});}
  });
  app.get('/api/v1/minecraft/snapshot', async (_req,res) => {
    res.setHeader('Cache-Control','no-store');
    try {res.json(await store.read());} catch {res.status(503).json({error:'Suite storage is not configured or unavailable'});}
  });
  app.get('/api/v1/minecraft/player/:id', async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    if (!/^\d+$/.test(req.params.id)) {res.status(400).json({error:'Invalid ID'});return;}
    try {const player=(await store.read()).players.find(p=>p.id===Number(req.params.id));if (!player) {res.status(404).json({error:'Profile not found'});return;}res.json(player);} catch {res.status(503).json({error:'Suite storage unavailable'});}
  });
  app.get('/api/v1/minecraft/leaderboard', async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    const metric = typeof req.query.metric === 'string' ? req.query.metric : 'kills';
    if (!metrics.includes(metric as Metric)) {res.status(400).json({error:'Invalid metric'});return;}
    const key=metric as Metric;
    const q=typeof req.query.q==='string'?req.query.q.toLowerCase().slice(0,32):'';
    const requested=Number(req.query.limit ?? 50);
    const limit=Number.isFinite(requested)?Math.max(1,Math.min(100,Math.floor(requested))):50;
    try {const data=await store.read();const players=[...data.players].sort((a,b)=>b[key]-a[key]||a.name.localeCompare(b.name)).map((p,i)=>({...p,position:i+1})).filter(p=>p.name.toLowerCase().includes(q)).slice(0,limit);res.json({metric,players,received:data.received});} catch {res.status(503).json({error:'Suite storage unavailable'});}
  });
}
