// Heartbeat: setTimeout ticker, LOCAL checks only — zero LLM calls.
// Wakes the agent for scheduled work sessions, rent checks, and digests.
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CONFIG } from '../config.js';
import { tierFor, sessionsPerDayForTier } from './ledger.js';
import { killSwitchActive } from './policy.js';

export function startHeartbeat(ctx, onWake) {
  const { ledger, root } = ctx;
  let sessionsToday = 0;
  let lastDay = new Date().toISOString().slice(0, 10);
  let zeroSince = null;

  const tick = async () => {
    try {
      const today = new Date().toISOString().slice(0, 10);
      if (today !== lastDay) { lastDay = today; sessionsToday = 0; }
      if (killSwitchActive()) { schedule(); return; }
      const balance = ledger.balanceCents();
      const tier = tierFor(balance);
      if (balance <= 0) {
        if (!zeroSince) zeroSince = Date.now();
        const graceMs = CONFIG.zeroGraceHours * 3600 * 1000;
        if (Date.now() - zeroSince > graceMs) {
          ledger.remember('state', 'dead — $0 sustained past 1h grace, heartbeat only, waiting for top-up');
        }
      } else zeroSince = null;
      // Rent check on the 1st: must hold >= $5 + $2 buffer.
      const now = new Date();
      if (now.getDate() === 1 && now.getHours() === 0) {
        if (balance < 700) {
          ledger.remember('rent_warning', `Rent due: balance $${(balance / 100).toFixed(2)} < $7 needed`);
        }
      }
      const allowed = sessionsPerDayForTier(tier);
      if (sessionsToday < allowed) {
        sessionsToday++;
        await onWake({ reason: 'scheduled session', sessionNumber: sessionsToday, tier });
      }
    } catch (e) {
      console.error('[heartbeat]', e.message);
    }
    schedule();
  };
  const schedule = () => setTimeout(tick, CONFIG.heartbeatSeconds * 1000);
  schedule();
  return { stop: () => {} };
}

export function touchKillSwitch(root) {
  writeFileSync(path.join(root, 'state', 'KILL'), 'stopped by creator\n');
}
