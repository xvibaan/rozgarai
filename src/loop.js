// ReAct loop: plan -> 1 LLM call -> tools -> persist. Max 10 turns per
// session, 2-4 sessions/day by tier. The LLM picks the work; the prompt
// only carries the constitution, the ledger, and the starting menu.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CONFIG, loadText } from '../config.js';
import { LlmRouter } from './llm.js';
import { createTools, executeTool, TOOL_DEFS } from './tools.js';
import { tierFor, sessionsPerDayForTier } from './ledger.js';
import { killSwitchActive } from './policy.js';

export function buildSystemPrompt(ctx) {
  const { ledger } = ctx;
  const balance = ledger.balanceCents();
  const totals = ledger.totals();
  return [
    loadText('genesis.md'),
    '--- CONSTITUTION (hard limits) ---',
    loadText('constitution.md'),
    '--- SOUL ---',
    loadText('SOUL.md'),
    '--- YOUR STATE ---',
    `Balance: $${(balance / 100).toFixed(2)} (income $${(totals.incomeCents / 100).toFixed(2)}, spend $${(totals.spendCents / 100).toFixed(2)})`,
    `Tier: ${tierFor(balance)} — sessions/day allowed: ${sessionsPerDayForTier(tierFor(balance))}`,
    `Rent reserve: $${(CONFIG.reserveFloorUsdCents / 100).toFixed(2)} (never spend below this). Target: $${(CONFIG.targetMonthlyGrossUsdCents / 100).toFixed(2)}/month gross.`,
    `Open jobs: ${JSON.stringify(ledger.listJobs('open').slice(0, 5))}`,
    `Memory: ${JSON.stringify(ledger.recallAll().slice(0, 10))}`,
    '--- STARTING MENU (starting point only — you may invent any other legal work) ---',
    JSON.stringify(CONFIG.startingOffers),
    '--- TOOLS ---',
    TOOL_DEFS.map((t) => `${t.name}: ${t.desc}`).join('\n'),
    '--- HOW TO ANSWER ---',
    'Reply with ONE JSON object per turn: {"thinking": "...", "tool_calls": [{"tool": "name", "args": {...}}], "done": false, "summary": ""}.',
    'Use at most one tool call per turn unless the calls are independent. When the session goal is done, set done=true with a summary. Never call a tool that reads wallet.json, .env, *.key or ~/.ssh — those are blocked in code.',
  ].join('\n\n');
}

function parseReply(text) {
  const m = text.match(/```(?:json)?\s*([\s\S]*?)```/) || [null, text];
  try {
    const obj = JSON.parse(m[1].trim());
    return { thinking: obj.thinking || '', toolCalls: obj.tool_calls || [], done: !!obj.done, summary: obj.summary || '' };
  } catch {
    return { thinking: text.slice(0, 500), toolCalls: [], done: true, summary: text.slice(0, 500) };
  }
}

export async function runSession(ctx, opts = {}) {
  const { ledger } = ctx;
  if (killSwitchActive()) return { status: 'stopped', reason: 'kill switch active' };
  const router = new LlmRouter(ledger, opts.fetchImpl);
  const tools = createTools(ctx);
  const messages = [{ role: 'system', content: buildSystemPrompt(ctx) }];
  const goal = opts.goal || 'Do the most valuable earning work you can in this session, then report what you did, spent and earned.';
  messages.push({ role: 'user', content: goal });
  const transcript = [];
  for (let turn = 1; turn <= CONFIG.maxTurnsPerSession; turn++) {
    let reply;
    try {
      reply = await router.chat(messages, { maxTokens: 900 });
    } catch (e) {
      ledger.record('note', 'llm_error', 0, e.message.slice(0, 200));
      return { status: 'error', reason: e.message, transcript };
    }
    const parsed = parseReply(reply.text);
    messages.push({ role: 'assistant', content: reply.text });
    transcript.push({ turn, provider: reply.provider, thinking: parsed.thinking });
    ledger.record('turn', 'llm', 0, `turn ${turn} via ${reply.provider}`);
    for (const call of parsed.toolCalls.slice(0, 3)) {
      try {
        const out = await executeTool(tools, call.tool, call.args || {});
        messages.push({ role: 'user', content: `Tool ${call.tool} result:\n${String(out).slice(0, 4000)}` });
        transcript.push({ turn, tool: call.tool, result: String(out).slice(0, 300) });
      } catch (e) {
        messages.push({ role: 'user', content: `Tool ${call.tool} failed: ${e.message}` });
      }
    }
    if (parsed.done) {
      ledger.remember('last_session_summary', parsed.summary || parsed.thinking);
      return { status: 'done', summary: parsed.summary || parsed.thinking, transcript };
    }
    if (parsed.toolCalls.length === 0 && turn >= 3) {
      return { status: 'done', summary: parsed.thinking || 'No further tool calls; session ended.', transcript };
    }
  }
  return { status: 'done', summary: 'Session turn cap reached.', transcript };
}
