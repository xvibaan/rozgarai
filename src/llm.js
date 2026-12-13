// Free-LLM rotation with a cheap paid fallback.
// Order: Groq (gpt-oss-120b) -> Gemini Flash-Lite -> OpenRouter :free
// -> DeepSeek Flash (paid, off-peak ~$0.15/$0.60 per 1M, capped $0.50/day).
// Limits are a Dec 2026 snapshot: Groq 100 req/day/model from 14 Dec 2026,
// Gemini Flash-Lite 500/day, OpenRouter :free 50/day. Verify in consoles.
import { CONFIG } from '../config.js';

const DAY = () => new Date().toISOString().slice(0, 10);

async function postJson(url, headers, body, fetchImpl) {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* non-JSON error body */ }
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
    err.status = res.status; throw err;
  }
  return data;
}

function openAiMessages(messages) {
  return messages.map((m) => ({ role: m.role, content: m.content }));
}

export const PROVIDERS = [
  {
    id: 'groq', free: true, model: 'openai/gpt-oss-120b',
    models: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'],
    key: () => process.env.GROQ_API_KEY,
    async chat(messages, opts, fetchImpl) {
      const data = await postJson('https://api.groq.com/openai/v1/chat/completions',
        { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
        { model: opts.model || this.model, messages: openAiMessages(messages), max_tokens: opts.maxTokens || 800, temperature: 0.7 },
        fetchImpl);
      const c = data.choices?.[0]?.message?.content || '';
      const u = data.usage || {};
      return { text: c, usage: { input: u.prompt_tokens || 0, output: u.completion_tokens || 0 }, costCents: 0 };
    },
  },
  {
    id: 'gemini', free: true, model: 'gemini-3.5-flash-lite',
    models: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
    key: () => process.env.GEMINI_API_KEY,
    async chat(messages, opts, fetchImpl) {
      const model = opts.model || this.model;
      const contents = messages.filter((m) => m.role !== 'system').map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));
      const system = messages.find((m) => m.role === 'system');
      const body = { contents, generationConfig: { maxOutputTokens: opts.maxTokens || 800, temperature: 0.7 } };
      if (system) body.systemInstruction = { parts: [{ text: system.content }] };
      const data = await postJson(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`,
        {}, body, fetchImpl);
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      const u = data.usageMetadata || {};
      return { text, usage: { input: u.promptTokenCount || 0, output: u.candidatesTokenCount || 0 }, costCents: 0 };
    },
  },
  {
    id: 'openrouter', free: true, model: CONFIG.openRouterFreeModel,
    models: [CONFIG.openRouterFreeModel],
    key: () => process.env.OPENROUTER_API_KEY,
    async chat(messages, opts, fetchImpl) {
      const data = await postJson('https://openrouter.ai/api/v1/chat/completions',
        { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'HTTP-Referer': 'https://localhost', 'X-Title': 'self-earning-bot' },
        { model: opts.model || this.model, messages: openAiMessages(messages), max_tokens: opts.maxTokens || 800, temperature: 0.7 },
        fetchImpl);
      const c = data.choices?.[0]?.message?.content || '';
      const u = data.usage || {};
      return { text: c, usage: { input: u.prompt_tokens || 0, output: u.completion_tokens || 0 }, costCents: 0 };
    },
  },
  {
    id: 'deepseek', free: false, model: 'deepseek-flash',
    models: ['deepseek-flash'],
    key: () => process.env.DEEPSEEK_API_KEY,
    // Off-peak $0.15 in / $0.60 out per 1M tokens.
    async chat(messages, opts, fetchImpl) {
      const data = await postJson('https://api.deepseek.com/chat/completions',
        { Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}` },
        { model: 'deepseek-flash', messages: openAiMessages(messages), max_tokens: opts.maxTokens || 800, temperature: 0.7 },
        fetchImpl);
      const c = data.choices?.[0]?.message?.content || '';
      const u = data.usage || {};
      const costCents = ((u.prompt_tokens || 0) * 0.15 + (u.completion_tokens || 0) * 0.60) / 1e6 * 100;
      return { text: c, usage: { input: u.prompt_tokens || 0, output: u.completion_tokens || 0 }, costCents };
    },
  },
];

export class LlmRouter {
  constructor(ledger, fetchImpl = fetch) {
    this.ledger = ledger; this.fetchImpl = fetchImpl;
  }
  availableProviders() {
    return PROVIDERS.filter((p) => p.key());
  }
  async chat(messages, opts = {}) {
    const day = DAY();
    const errors = [];
    for (const provider of PROVIDERS) {
      if (!provider.key()) continue;
      const used = this.ledger.llmUsageToday(provider.id);
      const cap = provider.free ? CONFIG.providerCaps[provider.id]?.requestsPerDay ?? 100 : Infinity;
      if (provider.free && used.requests >= cap) { errors.push(`${provider.id}: daily cap ${cap} reached`); continue; }
      if (!provider.free) {
        const paidToday = this.ledger.llmUsageToday('deepseek').cost_cents || 0;
        if (paidToday >= CONFIG.maxPaidLlmPerDayUsdCents) { errors.push('deepseek: daily paid cap reached'); continue; }
      }
      try {
        const out = await provider.chat(messages, opts, this.fetchImpl);
        this.ledger.llmUse(provider.id, day, out.usage.input, out.usage.output, out.costCents);
        if (out.costCents > 0) this.ledger.record('spend', 'llm', -Math.max(1, Math.round(out.costCents)), `${provider.id} ${provider.model}`);
        return { ...out, provider: provider.id, model: provider.model };
      } catch (e) {
        errors.push(`${provider.id}: ${e.message.slice(0, 120)}`);
        // 429 / quota: try next provider. Other errors: also try next — a
        // provider being down must never kill the session.
      }
    }
    throw new Error(`All LLM providers failed or exhausted. ${errors.join(' | ')}`);
  }
}
