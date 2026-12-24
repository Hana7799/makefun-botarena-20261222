// BotArena analytics: hindsight regret audit, what-if bid fork with cascade,
// value-density strip data, duel analytics, head-to-head matrix, Elo ratings,
// score race and a Swiss tournament. Everything here is computed from real
// duel logs produced by duel-engine-sealed-bid-rules.js; nothing is hard-coded.

import { DUEL_RULES, explainBidValidity, runSealedBidDuel, runSealedBidDuelWithBidOverrides } from './duel-engine-sealed-bid-rules.js';

export const flatEntries = (log) => [...log.legs[0].entries, ...log.legs[1].entries];

// The highest bid that would still have won this order, knowing the rival bid
// (hindsight): the profit-maximising winning bid. Seat 1 wins ties, so seat 1
// may match the rival; seat 2 must undercut by one; against a pass/invalid
// rival the ceiling itself would have won. Returns null when no winning bid
// existed (no capacity, or the rival bid sits at cost+1 against seat 2, or
// ceiling <= cost).
export function optimalWinningBidInHindsight(entry, side, capacityBefore) {
  if (capacityBefore[side] < entry.size) return null;
  const rivalSide = side === 'A' ? 'B' : 'A';
  const rival = entry.bids[rivalSide];
  const rivalValid = explainBidValidity(rival.bid, entry, capacityBefore[rivalSide]).valid;
  let optimal;
  if (!rivalValid) optimal = entry.ceiling;
  else if (entry.bids[side].seat === DUEL_RULES.tiePrioritySeat) optimal = Math.min(rival.bid, entry.ceiling);
  else optimal = rival.bid - 1;
  return optimal > entry.cost && optimal <= entry.ceiling ? optimal : null;
}

// Regret audit over the first `uptoStep` revealed orders (default: whole duel).
// Won an order: regret = left on the table (highest winning bid minus actual
// bid: the bot underpriced). Lost / nobody: regret = missed profit (highest
// winning bid minus cost), when such a bid existed. Hindsight only: bots
// never see the rival bid live, and capacity cascades are not re-simulated
// (that is the what-if simulator's job).
export function auditDuelRegret(log, uptoStep = 60) {
  const sides = { A: blankSide(), B: blankSide() };
  const rows = [];
  let flat = 0;
  for (const leg of log.legs) {
    const capacityBefore = { A: DUEL_RULES.capacityPerLeg, B: DUEL_RULES.capacityPerLeg };
    for (const entry of leg.entries) {
      flat++;
      if (flat > uptoStep) break;
      for (const side of ['A', 'B']) {
        const optimal = optimalWinningBidInHindsight(entry, side, capacityBefore);
        const bid = entry.bids[side].bid;
        let kind, regret;
        if (entry.winnerSide === side) { kind = 'underpriced'; regret = optimal - bid; sides[side].profit += entry.profit; sides[side].won++; }
        else if (optimal !== null) { kind = 'missed'; regret = optimal - entry.cost; }
        else { kind = capacityBefore[side] < entry.size ? 'no capacity' : 'unwinnable'; regret = 0; }
        sides[side][kind === 'underpriced' ? 'underpriced' : kind === 'missed' ? 'missed' : 'blocked'] += regret;
        sides[side].totalRegret += regret;
        rows.push({ leg: entry.leg, index: entry.index, side, bot: log.bots[side].name, size: entry.size,
          ceiling: entry.ceiling, cost: entry.cost, bid, optimal, kind, regret,
          winnerSide: entry.winnerSide, profit: entry.winnerSide === side ? entry.profit : 0 });
      }
      if (entry.winnerSide) capacityBefore[entry.winnerSide] -= entry.size;
    }
    if (flat > uptoStep) break;
  }
  for (const side of ['A', 'B']) {
    const s = sides[side];
    s.ordersAudited = Math.min(uptoStep, 60);
    s.averageRegretPerOrder = s.totalRegret / Math.max(1, s.ordersAudited);
    // Share of hindsight-available points actually kept (profit vs profit+regret).
    s.hindsightEfficiency = s.profit + s.totalRegret > 0 ? s.profit / (s.profit + s.totalRegret) : 1;
  }
  rows.sort((a, b) => b.regret - a.regret);
  return { sides, rows, uptoStep: Math.min(uptoStep, 60) };
}
function blankSide() { return { profit: 0, won: 0, underpriced: 0, missed: 0, blocked: 0, totalRegret: 0 }; }

// What-if: change ONE bid (or force a pass with null) and re-simulate the rest
// of the duel, so capacity cascades into every later order. The original log
// is untouched; the fork gets its own hash.
export function whatIfBidChanged(botA, botB, seed, change) {
  const original = runSealedBidDuel(botA, botB, seed);
  const fork = runSealedBidDuelWithBidOverrides(botA, botB, seed, [change]);
  const before = flatEntries(original), after = flatEntries(fork);
  const targetFlat = (change.leg - 1) * 30 + change.index;
  let changedOrders = 0;
  for (let i = 0; i < 60; i++) {
    if (before[i].winnerSide !== after[i].winnerSide || before[i].profit !== after[i].profit ||
        before[i].bids.A.bid !== after[i].bids.A.bid || before[i].bids.B.bid !== after[i].bids.B.bid) changedOrders++;
  }
  return { original, fork, change, changedOrders,
    targetBefore: before[targetFlat], targetAfter: after[targetFlat],
    deltaTotals: { A: fork.totals.A - original.totals.A, B: fork.totals.B - original.totals.B } };
}

// Best single-bid what-if for one side, searched over every order and every
// legal bid (plus pass). Used to show the biggest lever in a finished duel.
export function bestWhatIfForSide(botA, botB, seed, side) {
  const original = runSealedBidDuel(botA, botB, seed);
  let best = null;
  for (const entry of flatEntries(original)) {
    for (let bid = entry.cost + 1; bid <= entry.ceiling; bid++) {
      if (bid === entry.bids[side].bid) continue;
      const fork = runSealedBidDuelWithBidOverrides(botA, botB, seed, [{ leg: entry.leg, index: entry.index, side, bid }]);
      const gain = fork.totals[side] - original.totals[side];
      if (!best || gain > best.gain) {
        const after = flatEntries(fork); let changedOrders = 0;
        for (let i = 0; i < 60; i++) if (flatEntries(original)[i].winnerSide !== after[i].winnerSide || flatEntries(original)[i].profit !== after[i].profit) changedOrders++;
        best = { gain, leg: entry.leg, index: entry.index, fromBid: entry.bids[side].bid, toBid: bid, changedOrders, forkTotals: fork.totals };
      }
    }
  }
  return { original, best };
}

// Value density: profit headroom per capacity unit, (ceiling - cost) / size.
export function valueDensityStrip(orders) {
  const cells = orders.map((order) => {
    const perUnit = (order.ceiling - order.cost) / order.size;
    const band = perUnit >= 7 ? 'rich' : perUnit >= 3.5 ? 'fair' : perUnit >= 1.5 ? 'thin' : 'trap';
    return { index: order.index, size: order.size, ceiling: order.ceiling, cost: order.cost, perUnit, band };
  });
  const counts = { rich: 0, fair: 0, thin: 0, trap: 0 };
  for (const cell of cells) counts[cell.band]++;
  return { cells, counts };
}

export function duelAnalytics(log) {
  const entries = flatEntries(log);
  const seatWins = { 1: 0, 2: 0 }, ties = entries.filter((e) => e.bids.A.valid && e.bids.B.valid && e.bids.A.bid === e.bids.B.bid).length;
  let nobody = 0, winningShareSum = 0, winningCount = 0;
  const profitBuckets = [0, 0, 0, 0]; // 1-3, 4-6, 7-10, 11+
  const perSide = { A: { won: 0, valid: 0, pass: 0, invalid: 0 }, B: { won: 0, valid: 0, pass: 0, invalid: 0 } };
  for (const e of entries) {
    if (e.winnerSide) {
      seatWins[e.winnerSeat]++; perSide[e.winnerSide].won++;
      profitBuckets[e.profit <= 3 ? 0 : e.profit <= 6 ? 1 : e.profit <= 10 ? 2 : 3]++;
      if (e.ceiling > e.cost) { winningShareSum += (e.winningBid - e.cost) / (e.ceiling - e.cost); winningCount++; }
    } else nobody++;
    for (const side of ['A', 'B']) {
      if (e.bids[side].valid) perSide[side].valid++;
      else if (e.bids[side].bid === null) perSide[side].pass++;
      else perSide[side].invalid++;
    }
  }
  const capacityUsed = { A: 0, B: 0 };
  for (const leg of log.legs) for (const side of ['A', 'B']) capacityUsed[side] += DUEL_RULES.capacityPerLeg - leg.capacityLeft[side];
  return { seatWins, ties, nobody, perSide, profitBuckets, capacityUsed,
    averageWinningShare: winningCount ? winningShareSum / winningCount : 0,
    biggestProfit: Math.max(...entries.map((e) => e.profit)) };
}

// Head-to-head matrix from round-robin duels: cell[row][col] = row's W-D-L and
// score difference against col across their duels.
export function headToHeadMatrix(bots, duels) {
  const cell = {};
  for (const a of bots) { cell[a.id] = {}; for (const b of bots) cell[a.id][b.id] = { wins: 0, draws: 0, losses: 0, diff: 0, played: 0 }; }
  for (const log of duels) {
    const a = log.bots.A.id, b = log.bots.B.id;
    const ab = cell[a][b], ba = cell[b][a];
    ab.played++; ba.played++;
    ab.diff += log.totals.A - log.totals.B; ba.diff += log.totals.B - log.totals.A;
    if (log.winnerSide === 'A') { ab.wins++; ba.losses++; }
    else if (log.winnerSide === 'B') { ba.wins++; ab.losses++; }
    else { ab.draws++; ba.draws++; }
  }
  return cell;
}

// Elo over the duels in the order played (deterministic: same duels, same Elo).
export function eloRatings(bots, duels, kFactor = 24, start = 1500) {
  const rating = Object.fromEntries(bots.map((bot) => [bot.id, start]));
  for (const log of duels) {
    const a = log.bots.A.id, b = log.bots.B.id;
    const expectedA = 1 / (1 + 10 ** ((rating[b] - rating[a]) / 400));
    const scoreA = log.winnerSide === 'A' ? 1 : log.winnerSide === 'B' ? 0 : 0.5;
    rating[a] += kFactor * (scoreA - expectedA);
    rating[b] += kFactor * ((1 - scoreA) - (1 - expectedA));
  }
  return rating;
}

// Cumulative league points after each duel, per bot (the score race).
export function scoreRace(bots, duels) {
  const points = Object.fromEntries(bots.map((bot) => [bot.id, 0]));
  const series = Object.fromEntries(bots.map((bot) => [bot.id, [0]]));
  for (const log of duels) {
    if (log.winnerSide) points[log.bots[log.winnerSide].id] += 3;
    else { points[log.bots.A.id] += 1; points[log.bots.B.id] += 1; }
    for (const bot of bots) series[bot.id].push(points[bot.id]);
  }
  return series;
}

// Swiss tournament: pair by current points (no rematch when avoidable), one
// duel per pairing, seeds rotate. Deterministic for fixed bots and seeds.
export function runSwissTournament(bots, seeds, rounds = 3) {
  const rows = new Map(bots.map((bot) => [bot.id, { bot, points: 0, wins: 0, draws: 0, losses: 0, scoreFor: 0 }]));
  const playedPairs = new Set();
  const matches = [];
  let seedCursor = 0;
  for (let round = 1; round <= rounds; round++) {
    const order = [...rows.values()].sort((x, y) => y.points - x.points || y.scoreFor - x.scoreFor || x.bot.name.localeCompare(y.bot.name)).map((r) => r.bot);
    const unpaired = [...order];
    while (unpaired.length >= 2) {
      const a = unpaired.shift();
      let idx = unpaired.findIndex((b) => !playedPairs.has([a.id, b.id].sort().join('|')));
      if (idx < 0) idx = 0;
      const b = unpaired.splice(idx, 1)[0];
      playedPairs.add([a.id, b.id].sort().join('|'));
      const seed = seeds[seedCursor++ % seeds.length];
      const log = runSealedBidDuel(a, b, seed);
      matches.push({ round, seed: String(seed), log });
      const ra = rows.get(a.id), rb = rows.get(b.id);
      ra.scoreFor += log.totals.A; rb.scoreFor += log.totals.B;
      if (log.winnerSide === 'A') { ra.points += 3; ra.wins++; rb.losses++; }
      else if (log.winnerSide === 'B') { rb.points += 3; rb.wins++; ra.losses++; }
      else { ra.points += 1; rb.points += 1; ra.draws++; rb.draws++; }
    }
  }
  const table = [...rows.values()].sort((x, y) => y.points - x.points || y.scoreFor - x.scoreFor || x.bot.name.localeCompare(y.bot.name));
  return { table, matches, rounds, champion: table[0] };
}
