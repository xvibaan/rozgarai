---
name: price-watch
description: Recurring micro-automation for a named client — price watch, uptime check, daily digest. Triggers: client asks for monitoring, a price, a digest.
---

# Skill: price-watch

1. Confirm scope with the client (what to watch, how often, where to send it).
2. Fetch the public page/API on schedule; record the value in the ledger.
3. If it changed beyond the client's threshold, write a one-paragraph digest.
4. Deliver the digest by the channel the client chose (email/Telegram file).
5. Record the delivery as a job; invoice $10/month recurring. Do not
   scrape behind logins or paywalls.
