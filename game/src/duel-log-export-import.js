// JSON export and import of a full duel log, plus the determinism check:
// re-running the same seed with the same two bots must reproduce the same hash.

import { hashDuelLog, runSealedBidDuel } from './duel-engine-sealed-bid-rules.js';

export function exportDuelLogAsJson(log) {
  return JSON.stringify(log, null, 2);
}

export function importDuelLogFromJson(jsonText) {
  let log;
  try { log = JSON.parse(jsonText); } catch { throw new Error('not valid JSON'); }
  if (!log || log.format !== 'botarena-duel-log/v1') throw new Error('not a botarena-duel-log/v1 log');
  if (!log.seed || !log.bots || !Array.isArray(log.legs) || log.legs.length !== 2) throw new Error('log is missing seed, bots or legs');
  for (const leg of log.legs) {
    if (!Array.isArray(leg.entries) || leg.entries.length !== 30) throw new Error('each leg must hold 30 orders');
  }
  const recomputedHash = hashDuelLog(log);
  return { log, recomputedHash, hashMatches: recomputedHash === log.hash };
}

export function verifyDuelLogDeterminism(log, botA, botB) {
  const rerun = runSealedBidDuel(botA, botB, log.seed);
  return {
    rerunHash: rerun.hash, originalHash: log.hash,
    identical: rerun.hash === log.hash && JSON.stringify(rerun) === JSON.stringify(log),
  };
}

export function downloadDuelLogJsonFile(log) {
  const blob = new Blob([exportDuelLogAsJson(log)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'botarena-duel-seed-' + log.seed + '-' + log.hash + '.json';
  link.click();
  URL.revokeObjectURL(link.href);
}
