# RozgarAI — Self-Earning Bot Experiment (Paper Mode Only)

**An open-source autonomous AI agent experiment in Rust and JavaScript — paper mode only, no real money.**

RozgarAI is an experimental autonomous-agent starter by ViBAAN. It
explores whether a small agent on a tiny VPS could one day earn enough
to pay its own running costs.

## Status — read this first

- **Paper mode only.**
- **Real money: NO-GO.** Do not give it real money, a real wallet,
  real private keys, or production API keys.
- **Real earning is not proven: 0 proven income.**
- **No income is guaranteed.**

This repository is a research and engineering experiment, not a
money-making product and not financial advice. Any future real-money
step would need separate safety fixes, testing, and explicit owner
approval.

## Idea

The bot is designed to choose legal work, keep a ledger of every cent,
respect hard spending caps, and stop immediately when a kill switch is
set. It was inspired by the *ideas* of Conway's Automaton (ReAct loop,
heartbeat, SQLite ledger, survival tiers, constitution, x402 selling),
not by copying its code. There is no publicly verifiable case of such a
bot becoming self-sustaining, and a documented real-money trading test
in that line of experiments lost money.

## What is in the repository

```text
package.json            Node >= 22; one dependency (ethers)
config.js               Caps, tiers, providers, starting menu
SOUL.md / genesis.md / constitution.md
src/
  index.js              --init / --status / --once [--dry-run] / --serve
  loop.js               ReAct loop: plan, call, act, persist
  llm.js                Provider rotation and daily caps
  ledger.js             SQLite ledger (JSON fallback on Node 20)
  policy.js             Hard caps, forbidden paths/commands, kill switch
  wallet.js             Wallet and payment-signing code (do not fund it)
  tools.js              Allowlisted, workspace-jailed tools
  heartbeat.js          Local checks only, zero LLM calls
  server.js             x402 paywalled API experiment
  digest.js             Daily digest
skills/                 Price-watch, summarise API, content pack
test/smoke.test.js      Smoke tests: no keys, no network, no real money
```

## Safe way to try it (paper mode)

```bash
npm install
npm test                          # smoke tests
npm run dry                       # mock session: no keys, no spend
node src/index.js --status        # paper balance and state
node src/index.js --once --dry-run
touch state/KILL                  # stop all work immediately
```

Do not follow any older notes that suggest seeding a wallet or adding
real keys. Until the status at the top of this file changes, paper
mode is the only supported mode.

## Design rules

1. Legal work only.
2. Hard treasury and spending caps in code.
3. Every cent recorded in the ledger.
4. Private keys never exposed, printed, or committed.
5. A kill switch that stops all work immediately.
6. A human approves upgrades, payees, and any new business line.
7. Trading is treated as a last resort: at small size, fees and
   slippage have repeatedly wiped out any edge.

## Honest expectation

First payment, if it ever comes, would likely take weeks, not days,
and would require a human to do the selling (marketplace accounts,
KYC, and trust) while the bot does the work. Free LLM tiers change
often, so verify current limits in each provider's console before
relying on any number in older notes.

## Licence and provenance

See the `LICENSE` file in this repository.
Third-party names are mentioned only to credit the ideas that inspired
this original implementation.


## More open-source projects by ViBAAN

- [HostCode](https://github.com/xvibaan/hostcode) — native Rust code editor, no Electron, zero telemetry
- [HostNavik](https://github.com/xvibaan/hostnavik) — Rust headless AI browser without Chromium
- [apikhoj](https://github.com/xvibaan/apikhoj) — offline Rust CLI to search public APIs
- [sansgloss](https://github.com/xvibaan/sansgloss) — Rust scanner for AI-generated-looking UI
- [kerfwell](https://github.com/xvibaan/kerfwell) — design-polish skill + Rust UI checker
- [HOST AI Hinglish Model](https://github.com/xvibaan/host-ai-hinglish-model) — small offline Hinglish LLM experiment

Built in the open as part of HOST AI. Honest status over hype: if a project is staging, paper-mode, or not production-ready, its README says so.
