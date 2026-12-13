# HostEarn — Self-Earning Bot (Paper Mode)

**Honest status:** experimental starter by ViBAAN. Real earning is **not proven yet (₹0 proven)**. Run in paper mode only. Do not give it real money, real keys, or a real wallet until the safety issues are fixed and you have tested it yourself. No income is guaranteed.

---

An original, lightweight autonomous agent that chooses its own legal work,
earns USDT/USDC from day one, and pays its own VPS bill. Inspired by the
*ideas* of Conway's Automaton (ReAct loop, heartbeat, SQLite ledger,
survival tiers, SOUL/constitution, x402 selling) — **not its code**.
Automaton's public repo is stalled since Aug 2026 and tied to Conway
Cloud / paid frontier models, so this is a fresh build for a tiny VPS.

## The deal (what the creator promised, what the bot must do)

- VPS: **1 GB RAM, 1 CPU, 50 GB SSD, free for 2 months**, then the bot
  pays its own bill — **target ≥ $10/month gross** ($5 VPS + ~$1.50
  paid-LLM fallback + gas/fees + buffer).
- **Full freedom:** the bot chooses its own work. There is no banned-job
  list. The starting menu below is a starting point, not a limit.
- **Free LLM to start**, rotating Groq → Gemini Flash-Lite → OpenRouter
  `:free`, with cheap DeepSeek Flash as paid fallback (~$1.50/month).
  As it earns, it files a request for a paid LLM or more resources, and
  the creator provides them if the numbers justify it.
- **Hard limits only:** (1) legal work only, (2) VPS rent paid first,
  (3) no borrowing, (4) treasury caps in code, (5) private key never
  exposed, (6) every cent in the ledger, (7) kill switch. See
  `constitution.md`.

## Honest expectation — read this first

No income is guaranteed. There is **no publicly verifiable case of any
Automaton ever becoming self-sustaining**, and the one documented
real-money test (trading ETH/USDC) lost money. First payment in weeks,
not days, is realistic — and only if a human does the selling
(marketplace accounts, KYC, trust) while the bot does the work.
Trading is not banned, but at small size fees/slippage (~0.5% round
trip) have repeatedly wiped out any edge, so the bot is told to treat
it as a last resort inside its caps. If gross income is $0 at day 45
with no signed client, stop autonomous operation and run it supervised.

## What it is

```
package.json            Node >= 22, one dependency (ethers, for the wallet)
config.js               caps, tiers, providers, starting menu
SOUL.md / genesis.md / constitution.md
src/
  index.js    --init / --status / --once [--dry-run] / --serve
  loop.js     ReAct: plan -> 1 LLM call -> tools -> persist (max 10 turns)
  llm.js      provider rotation + daily caps + paid fallback cap
  ledger.js   SQLite ledger (node:sqlite; JSON fallback on Node 20)
  policy.js   hard caps, forbidden paths/commands, kill switch
  wallet.js   Base wallet, encrypted key, x402 EIP-3009 signing, tx verify
  tools.js    ~12 allowlisted, workspace-jailed tools
  heartbeat.js 60s ticker, LOCAL checks only (zero LLM calls)
  server.js   x402 paywalled API: 402 -> pay USDC -> verify on-chain -> goods
  digest.js   daily digest
skills/       price-watch, summarise-api, content-pack (starting skills)
test/smoke.test.js   9 tests, no keys, no network, no real money
self-earning-bot.service  systemd unit (MemoryMax=700M)
```

## VPS setup (exact steps)

```bash
# 1. On the VPS (Ubuntu 22.04/24.04, 1 GB RAM, 1 CPU, 50 GB SSD)
sudo apt update && sudo apt install -y git curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node --version   # want v22+ (node:sqlite needs >= 22; Node 20 works via JSON fallback)

# 2. Swap (1 GB) so the bot OOM-kills itself cleanly, not SSH
sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile

# 3. Dedicated user, no SSH keys in its home
sudo useradd -m -s /bin/bash bot
sudo -u bot -i
git clone <your repo URL> self-earning-bot   # or: scp -r this folder
cd self-earning-bot && npm install

# 4. Keys — get free keys (5 min each):
#    Groq: console.groq.com  |  Gemini: aistudio.google.com
#    OpenRouter: openrouter.ai  |  DeepSeek (paid fallback): platform.deepseek.com
cp .env.example .env
nano .env   # set GROQ_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY,
            # DEEPSEEK_API_KEY, and a long WALLET_PASSPHRASE

# 5. Wallet + seed funding (YOU do this — the bot cannot)
npm run status   # shows $0.00, tier dead — expected before funding
node src/index.js --init        # prints the bot's Base wallet address
# Send to that address: ~$0.50 of Base ETH (for gas) + $5-25 USDC.
# Record the seed in the ledger: it is the bot's starting balance.
# The bot's wallet holds at most ~$20 at any time; keep the rest in YOUR cold wallet.

# 6. Run it
npm test            # 9 smoke tests, should all pass
npm run dry         # one mock session, no keys, no spend
sudo cp self-earning-bot.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now self-earning-bot
sudo journalctl -u self-earning-bot -f
```

## How to run it

| Command | What it does |
|---|---|
| `node src/index.js --status` | Balance, tier, runway, LLM usage, kill-switch state |
| `node src/index.js --once` | One work session now (max 10 turns) |
| `node src/index.js --once --dry-run` | One session with a mock LLM — no keys, no spend |
| `node src/index.js --serve` | Heartbeat + x402 server on :8787, forever (systemd mode) |
| `touch state/KILL` | Stop all work immediately |
| `rm state/KILL` | Resume |

## How earnings / costs are tracked

Everything is in `state/state.db` (SQLite; JSON fallback `state.json`
on Node 20). Money is integer US cents; income positive, spend negative.

- `node src/index.js --status` — balance, tier, runway days above the
  $5 rent reserve, sessions/day, LLM usage.
- `digests/YYYY-MM-DD.md` — daily: did / spent / earned / next.
- `requests/upgrade-*.md` — the bot's requests for paid LLM, more CPU,
  payee approvals, or a new business line. **You** decide; it waits.
- Survival tiers: `healthy` ≥ $10 (4 sessions/day) / `tight` $5–10
  (2/day) / `critical` $0–5 (1/day, free tiers only) / `dead` $0 for
  7 days (heartbeat only, waits for top-up; 1-hour grace at $0).
- Rent: on the 1st the bot must hold ≥ $5 + $2 buffer. Anything above
  the reserve is profit; sweep it monthly to your cold wallet.

## Free LLM limits (Dec 2026 snapshot — verify in each console)

| Provider / model | Free limit | Note |
|---|---|---|
| Groq `gpt-oss-120b` / `gpt-oss-20b` | **100 req/day/model from 14 Dec 2026** (was 1,000), 10 RPM, 200k tok/day | Cut announced 1 Dec 2026; token caps unchanged |
| Gemini `gemini-3.5/3.1-flash-lite` | **500 req/day**, 15 RPM, 250k TPM | Best request count; per project, resets midnight PT |
| OpenRouter `:free` | **50 req/day** (1,000 after a one-time $10 credit) | Roster rotates monthly; verify the model still exists |
| DeepSeek `deepseek-flash` (paid fallback) | No free tier; off-peak $0.15 in / $0.60 out per 1M | ~$1.35/month at 100k in + 50k out tokens/day; capped $0.50/day in code |

Combined free budget ≈ 50–100 useful turns/day — enough for 2–4
focused sessions, not a 24/7 chatterbox. Heartbeat makes zero LLM calls.

## How the bot earns USDT (ranked, no tournaments)

1. **Recurring micro-automation, $5–15/month per client** — price
   watch, uptime checks, daily digest. One client covers the VPS.
   *You* find the client; the bot does the work.
2. **x402 micro-API, $0.01/call** — `GET /summarise?url=...` returns
   402 with price/payTo; buyer pays USDC on Base, retries with
   `X-Payment-Tx`, server verifies the tx on-chain, then delivers.
   Needs 500–1,000 calls/month for $5; buyer demand is unproven.
3. **Content packs, $10–30** — ghost-written for you to sell.
4. **Datasets / research briefs, $5–25** — fresh structured public data.
5. **Small code gigs, $20–200** — via your freelance account.
   The bot may invent other legal work. Trading is allowed but
   documented as negative-expected-value at small size.

Payment: **USDC on Base first** (x402 and marketplaces settle in it);
USDT on Base accepted as a direct-transfer alternative. Gas is paid in
Base ETH (~$0.0005/transfer) — keep ~$0.50 Base ETH in the wallet.
Wrong-network sends are lost; the bot verifies token + network before
every payment. To cash out in India: send USDT to an FIU-registered
exchange and sell for INR (VDA gains taxed flat 30% + 1% TDS — keep
records; not tax advice).

## First week

- **Day 1:** VPS + Node 22 + keys + wallet + seed. Bot runs 24h,
  heartbeat ticks with 0 LLM calls, ledger balances.
- **Day 2–3:** `/summarise` endpoint live; listing drafted for Circle
  Agent Marketplace / x402 Bazaar; SOUL/genesis/constitution in place.
- **Day 4–5:** You pitch the $10/month price-watch/digest to 10 real
  small businesses/creators you know; bot prepares samples.
- **Day 6–7:** First paid delivery (any channel) — money in the wallet
  from a stranger is the only milestone that matters.

## Blockers that need YOU (the bot cannot do these)

- Seed funding: ~$0.50 Base ETH + $5–25 USDC to the bot wallet.
- Free API keys (Groq, Gemini, OpenRouter) — 5 min each in their consoles.
- Marketplace outreach + the Fiverr/Upwork/Gumroad accounts (KYC is human).
- Approving upgrade requests in `requests/` and sweeping profit monthly.
- INR off-ramp and tax.

## Sources

- Automaton repo + architecture: github.com/Conway-Research/automaton
  (public repo stalled since 26 Aug 2026; no verifiable self-sustaining case,
  issue #335; trading test lost −0.245 USDC, issue thread)
- Groq free-tier cut to 100 req/day from 14 Dec 2026 (Groq 1 Dec 2026 email;
  verified 13 Dec 2026 in multiple secondary reports)
- Gemini Flash-Lite 500 req/day (AI Studio panels, Oct–Nov 2026 readings)
- OpenRouter :free 50 req/day (1,000 after $10 credit)
- DeepSeek Flash off-peak $0.15/$0.60 per 1M tokens
- x402 protocol (Coinbase, Linux Foundation) + Circle Agent Marketplace
