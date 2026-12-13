// Entry point. Modes:
//   --init     create wallet + state dirs (needs WALLET_PASSPHRASE)
//   --status   print balance / tier / runway / LLM usage, exit
//   --once     run one work session now, then exit
//   --once --dry-run   one session with a mock LLM (no keys, no spend)
//   --serve    heartbeat + x402 server, forever (systemd runs this)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../config.js';
import { openLedger, tierFor, runwayDays, sessionsPerDayForTier } from './ledger.js';
import { loadOrCreateWallet, getBalances } from './wallet.js';
import { runSession } from './loop.js';
import { startHeartbeat } from './heartbeat.js';
import { startServer } from './server.js';
import { writeDigest } from './digest.js';
import { killSwitchActive } from './policy.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
process.chdir(ROOT);
const args = new Set(process.argv.slice(2));
const { ledger, engine } = openLedger(path.join(ROOT, 'state'));
const ctx = { ledger, root: ROOT, wallet: null };

async function maybeWallet() {
  if (!process.env.WALLET_PASSPHRASE) return null;
  try { ctx.wallet = await loadOrCreateWallet(path.join(ROOT, 'state')); } catch (e) { console.warn('[wallet]', e.message); }
  return ctx.wallet;
}

function mockFetch() {
  // Dry-run LLM: first turn checks the ledger, second turn finishes.
  // The router only tries providers that have a key, so give it a dummy one.
  if (!process.env.GROQ_API_KEY) process.env.GROQ_API_KEY = 'dry-run';
  let calls = 0;
  return async () => {
    calls++;
    const content = calls === 1
      ? JSON.stringify({ thinking: 'dry run: checking ledger', tool_calls: [{ tool: 'ledger_summary', args: {} }], done: false, summary: '' })
      : JSON.stringify({ thinking: 'dry run complete', tool_calls: [], done: true, summary: 'Dry run OK: ledger checked, loop and digest work.' });
    return new Response(JSON.stringify({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 100, completion_tokens: 50 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
}

async function status() {
  const balance = ledger.balanceCents();
  const totals = ledger.totals();
  console.log(JSON.stringify({
    engine, balance_usd: balance / 100, income_usd: totals.incomeCents / 100,
    spend_usd: totals.spendCents / 100, spent_today_usd: ledger.spentTodayCents() / 100,
    tier: tierFor(balance), runway_days_above_reserve: runwayDays(balance),
    sessions_per_day: sessionsPerDayForTier(tierFor(balance)),
    wallet: ctx.wallet?.address || null,
    kill_switch: killSwitchActive(),
  }, null, 2));
}

async function main() {
  await maybeWallet();
  if (args.has('--init')) {
    if (!ctx.wallet) { console.error('Set WALLET_PASSPHRASE in .env, then run --init again.'); process.exit(1); }
    console.log(`Wallet: ${ctx.wallet.address}\nFund it with ~$0.50 Base ETH + seed USDC/USDT. Record the address — this is the bot's pay-to address.`);
    if (ledger.balanceCents() === 0) ledger.record('note', 'seed', 0, 'wallet created; seed funding not yet recorded');
    process.exit(0);
  }
  if (args.has('--status')) { await status(); process.exit(0); }
  if (args.has('--once')) {
    const fetchImpl = args.has('--dry-run') ? mockFetch() : undefined;
    const result = await runSession(ctx, { fetchImpl });
    console.log(writeDigest(ctx, `session: ${result.status} — ${result.summary || result.reason || ''}`));
    console.log(JSON.stringify({ status: result.status, summary: result.summary || result.reason }, null, 2));
    process.exit(result.status === 'error' ? 1 : 0);
  }
  // --serve (default): heartbeat + x402 server.
  console.log(`[bot] ledger engine=${engine} tier=${tierFor(ledger.balanceCents())} balance=$${(ledger.balanceCents() / 100).toFixed(2)}`);
  startServer(ctx);
  startHeartbeat(ctx, async ({ sessionNumber, tier }) => {
    console.log(`[heartbeat] session ${sessionNumber} (tier ${tier})`);
    const result = await runSession(ctx, {});
    console.log(writeDigest(ctx, `session ${sessionNumber}: ${result.status} — ${result.summary || result.reason || ''}`));
  });
  console.log('[bot] running. Kill switch: touch state/KILL to stop all work.');
}

main().catch((e) => { console.error(e); process.exit(1); });
