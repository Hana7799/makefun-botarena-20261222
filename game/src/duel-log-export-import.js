// JSON export and import of a full duel log, plus the determinism check:
// re-running the same seed with the same two bots must reproduce the same hash.

import { hashDuelLog, runSealedBidDuel } from './duel-engine-sealed-bid-rules.js';
import { duelLogSha256 } from './telemetry-turning-point-sha256-replay.js';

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
  return { log, recomputedHash, hashMatches: recomputedHash === log.hash, sha256: duelLogSha256(log) };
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

// CSV export: one row per order (60 rows), for spreadsheets and notebooks.
export function duelLogToCsv(log) {
  const rows = [['leg', 'order', 'size', 'ceiling', 'cost', 'bot_a', 'bid_a', 'valid_a', 'seat_a',
    'bot_b', 'bid_b', 'valid_b', 'seat_b', 'winner', 'winning_bid', 'profit', 'why'].join(',')];
  for (const leg of log.legs) for (const e of leg.entries) {
    rows.push([e.leg, e.index + 1, e.size, e.ceiling, e.cost,
      log.bots.A.name, e.bids.A.bid ?? 'pass', e.bids.A.valid, e.bids.A.seat,
      log.bots.B.name, e.bids.B.bid ?? 'pass', e.bids.B.valid, e.bids.B.seat,
      e.winnerSide ? log.bots[e.winnerSide].name : 'nobody', e.winningBid ?? '', e.profit,
      '"' + e.why.replace(/"/g, '""') + '"'].join(','));
  }
  return rows.join('\n') + '\n';
}

export function leaderboardToCsv(table, eloByBotId) {
  const rows = [['rank', 'bot', 'played', 'wins', 'draws', 'losses', 'league_points', 'average_score', 'score_for', 'score_against', 'elo'].join(',')];
  table.forEach((row, i) => rows.push([i + 1, row.bot.name, row.played, row.wins, row.draws, row.losses,
    row.leaguePoints, row.averageScore.toFixed(2), row.scoreFor, row.scoreAgainst,
    eloByBotId ? Math.round(eloByBotId[row.bot.id]) : ''].join(',')));
  return rows.join('\n') + '\n';
}

export function downloadTextFile(filename, text, type) {
  const blob = new Blob([text], { type: type || 'text/plain' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}
