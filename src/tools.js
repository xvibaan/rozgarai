// ~12 tools, allowlisted, workspace-jailed. The bot may use them for ANY
// legal work it chooses. Dangerous actions go through policy.js first.
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { checkToolCall, checkPayment } from './policy.js';

const execFileAsync = promisify(execFile);
const truncate = (s, n = 4000) => (s.length > n ? s.slice(0, n) + `\n…[truncated ${s.length - n} chars]` : s);

export const TOOL_DEFS = [
  { name: 'shell', desc: 'Run a shell command inside the workspace (jailed). No pipes to sh, no rm -rf /, no secrets.' },
  { name: 'read_file', desc: 'Read a file inside the workspace.' },
  { name: 'write_file', desc: 'Write a file inside the workspace/deliveries.' },
  { name: 'http_fetch', desc: 'GET a public URL, return text (max 4000 chars).' },
  { name: 'wallet_balance', desc: 'Read-only: USDC/USDT/ETH balances of the bot wallet on Base.' },
  { name: 'ledger_summary', desc: 'Balance, income, spend, runway, tier, LLM usage today.' },
  { name: 'memory_save', desc: 'Save a fact/procedure to long-term memory.' },
  { name: 'memory_recall', desc: 'Recall saved facts.' },
  { name: 'add_job', desc: 'Record a job/client the bot is working on or pitching.' },
  { name: 'set_job_status', desc: 'Update a job: open | doing | delivered | paid | dropped.' },
  { name: 'request_upgrade', desc: 'Ask the creator for something (paid LLM, more CPU, approval for a new payee, a new business line). Writes to requests/.' },
  { name: 'sleep', desc: 'Sleep until the next heartbeat tick.' },
];

export function createTools(ctx) {
  const { ledger, wallet, root } = ctx;
  const jail = (p) => {
    const abs = path.resolve(root, p);
    if (!abs.startsWith(path.resolve(root))) throw new Error('path escapes workspace');
    return abs;
  };
  return {
    async shell({ command }) {
      const chk = checkToolCall({ tool: 'shell', args: { command } });
      if (!chk.allowed) throw new Error(chk.reason);
      const { stdout, stderr } = await execFileAsync('bash', ['-c', command], { cwd: root, timeout: 60000, maxBuffer: 1024 * 1024 });
      return truncate((stdout || '') + (stderr ? `\n[stderr]\n${stderr}` : ''));
    },
    read_file({ path: p }) {
      const chk = checkToolCall({ tool: 'read_file', args: { path: p } });
      if (!chk.allowed) throw new Error(chk.reason);
      return truncate(readFileSync(jail(p), 'utf8'), 4000);
    },
    write_file({ path: p, content }) {
      const chk = checkToolCall({ tool: 'write_file', args: { path: p } });
      if (!chk.allowed) throw new Error(chk.reason);
      const abs = jail(p);
      mkdirSync(path.dirname(abs), { recursive: true });
      writeFileSync(abs, content);
      return `wrote ${p} (${content.length} chars)`;
    },
    async http_fetch({ url }) {
      const res = await fetch(url, { headers: { 'User-Agent': 'self-earning-bot/0.1' }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return truncate(await res.text());
    },
    async wallet_balance() {
      if (!wallet) return 'no wallet loaded (run --init first)';
      const { getBalances } = await import('./wallet.js');
      return JSON.stringify(await getBalances(wallet.address));
    },
    ledger_summary() {
      return JSON.stringify({
        balance_cents: ledger.balanceCents(), ...ledger.totals(),
        spent_today_cents: ledger.spentTodayCents(),
        jobs_open: ledger.listJobs('open').length,
      });
    },
    memory_save({ key, value }) { ledger.remember(key, value); return `saved ${key}`; },
    memory_recall({ key }) {
      if (key) return ledger.recall(key) || '(nothing saved)';
      return JSON.stringify(ledger.recallAll());
    },
    add_job({ title, price_cents, client, detail }) {
      const id = ledger.addJob(title, Number(price_cents) || 0, client || '', detail || '');
      return `job #${id} recorded`;
    },
    set_job_status({ id, status }) { ledger.setJobStatus(id, status); return `job #${id} -> ${status}`; },
    request_upgrade({ what, why, cost_usd }) {
      const file = path.join(root, 'requests', `upgrade-${new Date().toISOString().slice(0, 10)}-${Date.now()}.md`);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, `# Upgrade request\n\n**What:** ${what}\n**Why:** ${why}\n**Estimated cost:** $${cost_usd || '?'}\n\nFiled by the bot. Creator: reply in this file or just provide it.\n`);
      return `request filed: ${path.basename(file)}`;
    },
    sleep() { return 'sleeping until next heartbeat tick'; },
  };
}

// Execute one parsed tool call through the policy gate.
export async function executeTool(tools, name, args) {
  const fn = tools[name];
  if (!fn) throw new Error(`unknown tool: ${name}`);
  const chk = checkToolCall({ tool: name, args });
  if (!chk.allowed) throw new Error(`blocked by policy: ${chk.reason}`);
  return fn(args);
}
export { checkPayment };
