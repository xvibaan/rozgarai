// Config for the self-earning bot. Everything here is tunable; the
// constitution (constitution.md) is the only thing the bot may not change.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.dirname(fileURLToPath(import.meta.url));

// --- .env loader (no dependency) ---
const envPath = path.join(ROOT, '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

export const CONFIG = {
  vpsMonthlyUsdCents: 500,          // ~$5/month VPS
  targetMonthlyGrossUsdCents: 1000, // survive: $10/month gross
  reserveFloorUsdCents: 500,        // rent reserve, never spent on anything else
  maxOutPerDayUsdCents: 500,        // treasury cap: $5/day out
  maxSingleOutUsdCents: 5000,       // treasury cap: $50 per single transfer
  maxSingleX402OutUsdCents: 100,    // treasury cap: $1 per x402 payment out
  maxPaidLlmPerDayUsdCents: 50,     // $0.50/day paid-LLM cap
  maxTurnsPerSession: 10,
  maxSessionsPerDay: 4,
  heartbeatSeconds: 60,
  deadAfterZeroDays: 7,
  zeroGraceHours: 1,                // 1-hour grace at $0 before 'dead' state
  port: Number(process.env.PORT || 8787),
  baseRpcUrl: process.env.BASE_RPC_URL || 'https://mainnet.base.org',
  chainId: 8453,                    // Base
  creatorWallet: process.env.CREATOR_WALLET || '',
  openRouterFreeModel:
    process.env.OPENROUTER_FREE_MODEL || 'nvidia/nemotron-3-nano-30b-a3b:free',
  // Free-tier daily request caps (Dec 2026 snapshot — verify in each console).
  // Groq: 100 req/day/model from 14 Dec 2026 (was 1,000). Gemini Flash-Lite:
  // 500 req/day. OpenRouter :free: 50 req/day (1,000 after a one-time $10 credit).
  providerCaps: {
    groq: { requestsPerDay: 100 },
    gemini: { requestsPerDay: 500 },
    openrouter: { requestsPerDay: 50 },
  },
  // Starting menu ONLY — the bot may invent any other legal work.
  startingOffers: [
    { id: 'price-watch', name: 'Recurring micro-automation (price watch / digest)', priceUsd: 10, unit: 'per client / month', rank: 1, note: 'One client covers the VPS. Creator finds the client; bot does the work.' },
    { id: 'summarise-api', name: 'x402 summarise-a-URL micro-API', priceUsd: 0.01, unit: 'per call', rank: 2, note: 'Pay-per-call, no human trust needed. Needs 500-1000 calls/month for $5.' },
    { id: 'content-pack', name: 'Content pack (30 posts / 5 articles)', priceUsd: 15, unit: 'per pack', rank: 3, note: 'Ghost-written for the creator to sell; bot delivers the file.' },
    { id: 'dataset', name: 'Curated dataset / research brief (CSV)', priceUsd: 10, unit: 'per dataset', rank: 4, note: 'Fresh, structured public data, delivered as a file.' },
    { id: 'code-gig', name: 'Small code gig (script / landing page / bot)', priceUsd: 50, unit: 'per gig', rank: 5, note: 'Via creator freelance account; bot writes, creator reviews and sells.' },
  ],
};

export function loadText(name) {
  try { return readFileSync(path.join(ROOT, name), 'utf8'); } catch { return ''; }
}
