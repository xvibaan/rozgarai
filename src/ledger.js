// SQLite ledger (node:sqlite, Node >= 22) with a durable JSON-file
// fallback so the bot still runs on Node 20. Same API either way.
// All money is integer US cents. Income is positive, spend is negative.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CONFIG } from '../config.js';

let DatabaseSync = null;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch { /* Node < 22: JSON fallback below */ }

const STATE_DIR = path.join(process.cwd(), 'state');
mkdirSync(STATE_DIR, { recursive: true });

class SqliteLedger {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec(`CREATE TABLE IF NOT EXISTS entries(
      id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, category TEXT,
      amount_cents INTEGER, note TEXT, created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS llm_usage(
      provider TEXT, day TEXT, requests INTEGER DEFAULT 0,
      input_tokens INTEGER DEFAULT 0, output_tokens INTEGER DEFAULT 0,
      cost_cents REAL DEFAULT 0, PRIMARY KEY(provider, day));
    CREATE TABLE IF NOT EXISTS memory(
      key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS jobs(
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, status TEXT,
      price_cents INTEGER, client TEXT, detail TEXT,
      created_at TEXT DEFAULT (datetime('now')));`);
  }
  record(kind, category, amountCents, note = '') {
    this.db.prepare('INSERT INTO entries(kind,category,amount_cents,note) VALUES (?,?,?,?)')
      .run(kind, category, amountCents, note);
  }
  balanceCents() {
    return this.db.prepare('SELECT COALESCE(SUM(amount_cents),0) AS b FROM entries').get().b;
  }
  totals() {
    const r = this.db.prepare(
      `SELECT COALESCE(SUM(CASE WHEN amount_cents>0 THEN amount_cents ELSE 0 END),0) AS income,
              COALESCE(SUM(CASE WHEN amount_cents<0 THEN -amount_cents ELSE 0 END),0) AS spend
       FROM entries`).get();
    return { incomeCents: r.income, spendCents: r.spend };
  }
  spentTodayCents() {
    return this.db.prepare(
      `SELECT COALESCE(SUM(-amount_cents),0) AS s FROM entries
       WHERE amount_cents<0 AND date(created_at)=date('now')`).get().s;
  }
  llmUse(provider, day, inTok, outTok, costCents) {
    this.db.prepare(`INSERT INTO llm_usage(provider,day,requests,input_tokens,output_tokens,cost_cents)
      VALUES (?,?,1,?,?,?) ON CONFLICT(provider,day) DO UPDATE SET
      requests=requests+1, input_tokens=input_tokens+excluded.input_tokens,
      output_tokens=output_tokens+excluded.output_tokens,
      cost_cents=cost_cents+excluded.cost_cents`)
      .run(provider, day, inTok, outTok, costCents);
  }
  llmUsageToday(provider) {
    const day = new Date().toISOString().slice(0, 10);
    const r = this.db.prepare('SELECT * FROM llm_usage WHERE provider=? AND day=?').get(provider, day);
    return r || { provider, day, requests: 0, input_tokens: 0, output_tokens: 0, cost_cents: 0 };
  }
  remember(key, value) {
    this.db.prepare(`INSERT INTO memory(key,value) VALUES (?,?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=datetime('now')`)
      .run(key, value);
  }
  recall(key) {
    const r = this.db.prepare('SELECT value FROM memory WHERE key=?').get(key);
    return r ? r.value : null;
  }
  recallAll() {
    return this.db.prepare('SELECT key,value FROM memory ORDER BY updated_at DESC LIMIT 20').all();
  }
  addJob(title, priceCents, client = '', detail = '') {
    return this.db.prepare('INSERT INTO jobs(title,status,price_cents,client,detail) VALUES (?,?, ?, ?, ?)')
      .run(title, 'open', priceCents, client, detail).lastInsertRowid;
  }
  setJobStatus(id, status) {
    this.db.prepare('UPDATE jobs SET status=? WHERE id=?').run(status, id);
  }
  listJobs(status = null) {
    return status
      ? this.db.prepare('SELECT * FROM jobs WHERE status=? ORDER BY id DESC').all(status)
      : this.db.prepare('SELECT * FROM jobs ORDER BY id DESC LIMIT 50').all();
  }
  close() { this.db.close(); }
}

class JsonLedger {
  constructor(file) {
    this.file = file;
    this.data = existsSync(file)
      ? JSON.parse(readFileSync(file, 'utf8'))
      : { entries: [], llm: {}, memory: {}, jobs: [] };
  }
  _save() { writeFileSync(this.file, JSON.stringify(this.data)); }
  record(kind, category, amountCents, note = '') {
    this.data.entries.push({ kind, category, amount_cents: amountCents, note, created_at: new Date().toISOString() });
    this._save();
  }
  balanceCents() { return this.data.entries.reduce((s, e) => s + e.amount_cents, 0); }
  totals() {
    let income = 0, spend = 0;
    for (const e of this.data.entries) (e.amount_cents > 0 ? income += e.amount_cents : spend -= e.amount_cents);
    return { incomeCents: income, spendCents: spend };
  }
  spentTodayCents() {
    const today = new Date().toISOString().slice(0, 10);
    return this.data.entries.filter((e) => e.amount_cents < 0 && e.created_at.startsWith(today))
      .reduce((s, e) => s - e.amount_cents, 0);
  }
  llmUse(provider, day, inTok, outTok, costCents) {
    const k = `${provider}:${day}`;
    const u = this.data.llm[k] || { provider, day, requests: 0, input_tokens: 0, output_tokens: 0, cost_cents: 0 };
    u.requests++; u.input_tokens += inTok; u.output_tokens += outTok; u.cost_cents += costCents;
    this.data.llm[k] = u; this._save();
  }
  llmUsageToday(provider) {
    const day = new Date().toISOString().slice(0, 10);
    return this.data.llm[`${provider}:${day}`] || { provider, day, requests: 0, input_tokens: 0, output_tokens: 0, cost_cents: 0 };
  }
  remember(key, value) { this.data.memory[key] = value; this._save(); }
  recall(key) { return this.data.memory[key] ?? null; }
  recallAll() { return Object.entries(this.data.memory).slice(0, 20).map(([key, value]) => ({ key, value })); }
  addJob(title, priceCents, client = '', detail = '') {
    const id = this.data.jobs.length + 1;
    this.data.jobs.push({ id, title, status: 'open', price_cents: priceCents, client, detail });
    this._save(); return id;
  }
  setJobStatus(id, status) {
    const j = this.data.jobs.find((x) => x.id === Number(id)); if (j) j.status = status; this._save();
  }
  listJobs(status = null) {
    const all = [...this.data.jobs].reverse();
    return status ? all.filter((j) => j.status === status) : all.slice(0, 50);
  }
  close() {}
}

export function openLedger(stateDir = STATE_DIR) {
  const sqliteFile = path.join(stateDir, 'state.db');
  if (DatabaseSync) {
    try { return { ledger: new SqliteLedger(sqliteFile), engine: 'sqlite' }; } catch { /* fall through */ }
  }
  console.warn('[ledger] node:sqlite unavailable — using durable JSON ledger (same API). Upgrade to Node >= 22 for SQLite.');
  return { ledger: new JsonLedger(path.join(stateDir, 'state.json')), engine: 'json' };
}

// Survival tiers, from balance in cents. Dead is not instant at $0:
// 1-hour grace, then dead; dead revives on funding.
export function tierFor(balanceCents) {
  if (balanceCents >= 1000) return 'healthy';
  if (balanceCents >= 500) return 'tight';
  if (balanceCents > 0) return 'critical';
  return 'dead';
}

export function sessionsPerDayForTier(tier) {
  return { healthy: 4, tight: 2, critical: 1, dead: 0 }[tier] ?? 0;
}

export function runwayDays(balanceCents, dailyBurnCents = 20) {
  // ~$0.20/day burn: $5 VPS / 30 + ~$0.03 LLM. Balance above the $5 rent
  // reserve is spendable runway; reserve itself is not runway.
  const spendable = Math.max(0, balanceCents - CONFIG.reserveFloorUsdCents);
  return Math.floor(spendable / Math.max(1, dailyBurnCents));
}
