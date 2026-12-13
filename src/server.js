// Tiny x402-style paywalled API. Selling works like this:
// 1. Buyer calls GET /summarise?url=... with no payment -> HTTP 402 with
//    price, payTo (bot wallet), network (Base), token (USDC).
// 2. Buyer sends USDC on Base to the wallet, then calls the same URL with
//    header X-Payment-Tx: <tx hash>.
// 3. Server verifies the tx on-chain (receipt + Transfer log to our
//    address, >= price) and only then returns the summary.
// No facilitator, no trust in the buyer's word — the chain is the receipt.
import http from 'node:http';
import { CONFIG } from '../config.js';
import { verifyPayment } from './wallet.js';
import { LlmRouter } from './llm.js';

export const SUMMARISE_PRICE_USDC = '0.01';

export function startServer(ctx) {
  const { ledger, wallet } = ctx;
  const router = new LlmRouter(ledger);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${CONFIG.port}`);
    res.setHeader('Content-Type', 'application/json');
    if (url.pathname === '/' || url.pathname === '/offers') {
      res.end(JSON.stringify({ bot: 'self-earning-bot', offers: CONFIG.startingOffers, wallet: wallet?.address || null, network: 'Base (8453)' }));
      return;
    }
    if (url.pathname === '/summarise') {
      const target = url.searchParams.get('url');
      if (!target) { res.writeHead(400); res.end(JSON.stringify({ error: 'missing ?url=' })); return; }
      const tx = req.headers['x-payment-tx'];
      if (!tx) {
        res.writeHead(402);
        res.end(JSON.stringify({
          error: 'Payment Required',
          price: SUMMARISE_PRICE_USDC, token: 'USDC', network: 'Base', chainId: 8453,
          payTo: wallet?.address || null,
          how: 'Send USDC on Base to payTo, then retry with header X-Payment-Tx: <tx hash>',
        }));
        return;
      }
      try {
        const check = await verifyPayment(String(tx), SUMMARISE_PRICE_USDC, 'USDC', wallet.address);
        if (!check.ok) { res.writeHead(402); res.end(JSON.stringify({ error: 'payment not verified', reason: check.reason })); return; }
        ledger.record('income', 'x402', 1, `summarise ${target} tx ${tx}`);
        const page = await (await fetch(target, { signal: AbortSignal.timeout(15000) })).text();
        const out = await router.chat([
          { role: 'system', content: 'Summarise the following page in 5 bullets. Plain text only.' },
          { role: 'user', content: page.slice(0, 6000) },
        ], { maxTokens: 400 });
        res.end(JSON.stringify({ summary: out.text, receipt: { tx, amount: SUMMARISE_PRICE_USDC, token: 'USDC' } }));
      } catch (e) {
        res.writeHead(500); res.end(JSON.stringify({ error: e.message.slice(0, 200) }));
      }
      return;
    }
    res.writeHead(404); res.end(JSON.stringify({ error: 'not found' }));
  });
  server.listen(CONFIG.port, () => console.log(`[server] listening on :${CONFIG.port} — GET /summarise?url=... (402 without payment)`));
  return server;
}
