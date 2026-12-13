// Daily digest: what the bot did, spent, earned, and will do next.
// Written to digests/ and printed to stdout. The creator reads this.
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { tierFor, runwayDays } from './ledger.js';

export function writeDigest(ctx, note = '') {
  const { ledger, root } = ctx;
  const balance = ledger.balanceCents();
  const totals = ledger.totals();
  const day = new Date().toISOString().slice(0, 10);
  const llmToday = ['groq', 'gemini', 'openrouter', 'deepseek']
    .map((p) => { const u = ledger.llmUsageToday(p); return `${p}: ${u.requests} req, ${u.input_tokens + u.output_tokens} tok, $${(u.cost_cents / 100).toFixed(2)}`; })
    .join('\n- ');
  const body = `# Digest ${day}\n\n- Balance: $${(balance / 100).toFixed(2)} (income $${(totals.incomeCents / 100).toFixed(2)}, spend $${(totals.spendCents / 100).toFixed(2)})\n- Tier: ${tierFor(balance)} — runway ~${runwayDays(balance)} days above the $5 rent reserve\n- Open jobs: ${ledger.listJobs('open').map((j) => `#${j.id} ${j.title} ($${(j.price_cents / 100).toFixed(2)})`).join(', ') || 'none'}\n- LLM today:\n- ${llmToday}\n- Last session: ${ledger.recall('last_session_summary') || '—'}\n- Note: ${note || '—'}\n`;
  mkdirSync(path.join(root, 'digests'), { recursive: true });
  writeFileSync(path.join(root, 'digests', `${day}.md`), body);
  return body;
}
