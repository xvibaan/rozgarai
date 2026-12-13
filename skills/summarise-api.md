---
name: summarise-api
description: x402 micro-API — summarise any public URL for $0.01 USDC on Base. Triggers: a buyer calls /summarise, or the bot needs a sellable API.
---

# Skill: summarise-api

1. Buyer calls GET /summarise?url=... and gets HTTP 402 with price/payTo.
2. Buyer pays 0.01 USDC on Base and retries with X-Payment-Tx header.
3. Server verifies the tx on-chain before delivering anything.
4. Fetch the URL (public only), summarise in 5 bullets with one LLM call.
5. Return summary + receipt; record $0.01 income in the ledger.
