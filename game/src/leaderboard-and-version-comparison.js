// Round-robin leaderboard and same-seed version comparison, both driven by the
// real duel engine. A duel already plays both seat orders (leg 2 swaps seats),
// so each pairing below is a full duel: 30 orders, twice, seats swapped.

import { runSealedBidDuel } from './duel-engine-sealed-bid-rules.js';
import { auditDuelRegret } from './regret-audit-what-if-and-analytics.js';

export function runRoundRobinLeaderboard(bots, seeds) {
  const rows = new Map(bots.map((bot) => [bot.id, {
    bot, played: 0, wins: 0, draws: 0, losses: 0, leaguePoints: 0, scoreFor: 0, scoreAgainst: 0,
  }]));
  const duels = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of seeds) {
        const log = runSealedBidDuel(bots[i], bots[j], seed);
        duels.push(log);
        const rowA = rows.get(bots[i].id), rowB = rows.get(bots[j].id);
        rowA.played++; rowB.played++;
        rowA.scoreFor += log.totals.A; rowA.scoreAgainst += log.totals.B;
        rowB.scoreFor += log.totals.B; rowB.scoreAgainst += log.totals.A;
        if (log.winnerSide === 'A') { rowA.wins++; rowB.losses++; rowA.leaguePoints += 3; }
        else if (log.winnerSide === 'B') { rowB.wins++; rowA.losses++; rowB.leaguePoints += 3; }
        else { rowA.draws++; rowB.draws++; rowA.leaguePoints += 1; rowB.leaguePoints += 1; }
      }
    }
  }
  const table = [...rows.values()].map((row) => ({
    ...row, averageScore: row.played ? row.scoreFor / row.played : 0,
  })).sort((a, b) => b.leaguePoints - a.leaguePoints || b.averageScore - a.averageScore || a.bot.name.localeCompare(b.bot.name));
  return { table, duels, seeds: [...seeds] };
}

function outcomeForVersionBot(entry) {
  // From the version bot's seat (always side A here): won / lost / nobody, and profit kept.
  if (entry.winnerSide === 'A') return { result: 'won', profit: entry.profit, bid: entry.bids.A.bid };
  if (entry.winnerSide === 'B') return { result: 'lost', profit: 0, bid: entry.bids.A.bid };
  return { result: 'nobody', profit: 0, bid: entry.bids.A.bid };
}

export function compareBotVersionsOnSameSeeds(versionX, versionY, opponents, seeds) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0, totalY = 0, duelsX = 0, duelsY = 0, regretX = 0, regretY = 0;
  for (const opponent of opponents) {
    let scoreX = 0, scoreY = 0, oppScoreX = 0, oppScoreY = 0, winsX = 0, winsY = 0;
    for (const seed of seeds) {
      const logX = runSealedBidDuel(versionX, opponent, seed);
      const logY = runSealedBidDuel(versionY, opponent, seed);
      scoreX += logX.totals.A; oppScoreX += logX.totals.B;
      scoreY += logY.totals.A; oppScoreY += logY.totals.B;
      regretX += auditDuelRegret(logX).sides.A.totalRegret;
      regretY += auditDuelRegret(logY).sides.A.totalRegret;
      if (logX.winnerSide === 'A') winsX++;
      if (logY.winnerSide === 'A') winsY++;
      for (let leg = 0; leg < 2; leg++) {
        for (let index = 0; index < logX.legs[leg].entries.length; index++) {
          const entryX = logX.legs[leg].entries[index];
          const entryY = logY.legs[leg].entries[index];
          const outX = outcomeForVersionBot(entryX), outY = outcomeForVersionBot(entryY);
          if (outX.result !== outY.result || outX.profit !== outY.profit) {
            changedOrders.push({
              opponent: opponent.name, seed: String(seed), leg: leg + 1, index,
              size: entryX.size, ceiling: entryX.ceiling, x: outX, y: outY,
              swing: outY.profit - outX.profit,
            });
          }
        }
      }
    }
    perOpponent.push({ opponent, seeds: [...seeds], scoreX, scoreY, oppScoreX, oppScoreY, winsX, winsY, diff: scoreY - scoreX });
    totalX += scoreX; totalY += scoreY; duelsX += seeds.length; duelsY += seeds.length;
  }
  changedOrders.sort((a, b) => Math.abs(b.swing) - Math.abs(a.swing));
  return { versionX, versionY, opponents, seeds: [...seeds], perOpponent, totalX, totalY, diff: totalY - totalX, duels: duelsX, changedOrders, regretX, regretY, regretDiff: regretY - regretX };
}
