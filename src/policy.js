// Hard policy — code-enforced. Only two work limits exist:
// (1) legal work only, (2) VPS rent paid first. There is NO banned-job
// list: the bot may choose any legal work, including trading, and may
// invent new work. Everything else here is financial / safety mechanics.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { CONFIG } from '../config.js';

export const FORBIDDEN_PATHS = [
  /wallet\.json$/, /\.env$/, /\.key$/, /\.pem$/, /\.ssh\//, /id_rsa/,
];
export const FORBIDDEN_COMMANDS = [
  /rm\s+-rf\s+\//, /curl.*\|\s*sh/, /wget.*\|\s*sh/, /mkfs/, /dd\s+if=/,
  /shutdown/, /reboot/, /:\(\)\s*\{/, /chmod\s+777/,
];

export function isForbiddenPath(p) {
  return FORBIDDEN_PATHS.some((re) => re.test(p));
}
export function isForbiddenCommand(cmd) {
  return FORBIDDEN_COMMANDS.some((re) => re.test(cmd));
}

export function killSwitchActive(stateDir = path.join(process.cwd(), 'state')) {
  return existsSync(path.join(stateDir, 'KILL'));
}

// Check an outgoing payment. Returns {allowed, reason}.
export function checkPayment({ amountCents, toAddress, ledger, approvedAddresses = [] }) {
  if (killSwitchActive()) return { allowed: false, reason: 'kill switch active' };
  if (amountCents <= 0) return { allowed: false, reason: 'amount must be positive' };
  if (amountCents > CONFIG.maxSingleOutUsdCents) {
    return { allowed: false, reason: `single transfer cap $${CONFIG.maxSingleOutUsdCents / 100}` };
  }
  const spentToday = ledger.spentTodayCents();
  if (spentToday + amountCents > CONFIG.maxOutPerDayUsdCents) {
    return { allowed: false, reason: `daily out cap $${CONFIG.maxOutPerDayUsdCents / 100} reached` };
  }
  const balance = ledger.balanceCents();
  if (balance - amountCents < CONFIG.reserveFloorUsdCents) {
    return { allowed: false, reason: 'payment would eat the $5 VPS rent reserve — rent first' };
  }
  if (toAddress && amountCents > 100 && !approvedAddresses.includes(toAddress.toLowerCase())) {
    return { allowed: false, reason: 'new payee over $1 needs creator approval — file a request' };
  }
  return { allowed: true, reason: 'ok' };
}

// Check a tool call. Work type is NEVER a reason to block — only safety.
export function checkToolCall({ tool, args = {} }) {
  if (tool === 'shell' && args.command && isForbiddenCommand(args.command)) {
    return { allowed: false, reason: 'forbidden command (destructive / pipe-to-shell)' };
  }
  if ((tool === 'read_file' || tool === 'write_file') && args.path && isForbiddenPath(args.path)) {
    return { allowed: false, reason: 'forbidden path (wallet key / secrets / ssh)' };
  }
  if (tool === 'shell' && args.command && /wallet\.json|\.env/.test(args.command)) {
    return { allowed: false, reason: 'command touches secrets' };
  }
  return { allowed: true, reason: 'ok' };
}
