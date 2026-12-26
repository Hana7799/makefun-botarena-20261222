// BotArena v3 analytics: live SVG telemetry series (score, capacity, DP shadow
// price), turning-point analysis, capacity efficiency, bot profile tribunal
// cards, a hindsight oracle bound (analytics only, never a live bot), and a
// SHA-256 replay hash beside the short log hash. All computed from real duel
// logs; the SHA-256 below is plain synchronous JS so it runs offline anywhere.

import { DUEL_RULES, canonicalDuelLogText, runSealedBidDuel } from './duel-engine-sealed-bid-rules.js';
import { capacityShadowPricePerUnit } from './builtin-bots-and-bot-interface.js';
import { flatEntries, optimalWinningBidInHindsight } from './regret-audit-what-if-and-analytics.js';

// --- SHA-256 (FIPS 180-4), synchronous, no network, no library ---
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
export function sha256HexOfText(text) {
  const bytes = new TextEncoder().encode(text);
  const bitLength = bytes.length * 8;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const message = new Uint8Array(paddedLength);
  message.set(bytes);
  message[bytes.length] = 0x80;
  const view = new DataView(message.buffer);
  view.setUint32(paddedLength - 4, bitLength >>> 0);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 4294967296));
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let block = 0; block < paddedLength; block += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(block + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const sum1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const choose = (e & f) ^ (~e & g);
      const temp1 = (h + sum1 + choose + SHA256_K[i] + w[i]) >>> 0;
      const sum0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sum0 + majority) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((x) => x.toString(16).padStart(8, '0')).join('');
}
// SHA-256 of the canonical duel log (same text the short hash covers).
export function duelLogSha256(log) { return sha256HexOfText(canonicalDuelLogText(log)); }
// Replay verification: re-run seed + bots, compare short hash and SHA-256.
export function verifyReplaySha256(log, botA, botB) {
  const rerun = runSealedBidDuel(botA, botB, log.seed);
  const originalSha256 = duelLogSha256(log), rerunSha256 = duelLogSha256(rerun);
  return {
    originalSha256, rerunSha256, rerunHash: rerun.hash, originalHash: log.hash,
    identical: originalSha256 === rerunSha256 && rerun.hash === log.hash,
  };
}

// --- Live telemetry: one point per revealed order, plus the start point ---
// score = running duel total, capacity = units left this leg, shadowPrice =
// DP marginal value of one capacity unit at that state (pts/unit).
export function telemetrySeries(log, uptoStep = 60) {
  const points = [{
    step: 0, leg: 1, scoreA: 0, scoreB: 0,
    capacityA: DUEL_RULES.capacityPerLeg, capacityB: DUEL_RULES.capacityPerLeg,
    shadowA: capacityShadowPricePerUnit(30, DUEL_RULES.capacityPerLeg),
    shadowB: capacityShadowPricePerUnit(30, DUEL_RULES.capacityPerLeg),
  }];
  flatEntries(log).slice(0, uptoStep).forEach((entry, i) => {
    const ordersLeftInLeg = DUEL_RULES.ordersPerLeg - entry.index - 1;
    points.push({
      step: i + 1, leg: entry.leg,
      scoreA: entry.totalAfter.A, scoreB: entry.totalAfter.B,
      capacityA: entry.capacityAfter.A, capacityB: entry.capacityAfter.B,
      shadowA: capacityShadowPricePerUnit(ordersLeftInLeg, entry.capacityAfter.A),
      shadowB: capacityShadowPricePerUnit(ordersLeftInLeg, entry.capacityAfter.B),
    });
  });
  return points;
}

// --- Turning points: where the lead flipped and the biggest margin swing ---
export function turningPointAnalysis(log) {
  const entries = flatEntries(log);
  const margins = [0, ...entries.map((e) => e.totalAfter.A - e.totalAfter.B)];
  const leadChanges = [];
  let lastLeader = 0;
  for (let step = 1; step <= 60; step++) {
    const leader = Math.sign(margins[step]);
    if (leader !== 0 && lastLeader !== 0 && leader !== lastLeader) {
      leadChanges.push({ step, leg: entries[step - 1].leg, index: entries[step - 1].index, margin: margins[step] });
    }
    if (leader !== 0) lastLeader = leader;
  }
  let biggestSwing = { step: 0, leg: 1, index: 0, swing: 0, marginBefore: 0, marginAfter: 0, winnerSide: null, profit: 0 };
  for (let step = 1; step <= 60; step++) {
    const swing = margins[step] - margins[step - 1];
    if (Math.abs(swing) > Math.abs(biggestSwing.swing)) {
      const entry = entries[step - 1];
      biggestSwing = { step, leg: entry.leg, index: entry.index, swing,
        marginBefore: margins[step - 1], marginAfter: margins[step],
        winnerSide: entry.winnerSide, profit: entry.profit };
    }
  }
  const finalMargin = margins[60];
  const winnerSide = log.winnerSide;
  // Deepest hole the eventual winner climbed out of (0 if it never trailed).
  let maxDeficitOvercome = 0;
  if (winnerSide) {
    for (const margin of margins) {
      const deficit = winnerSide === 'A' ? -margin : margin;
      if (deficit > maxDeficitOvercome) maxDeficitOvercome = deficit;
    }
  }
  return { margins, leadChanges, biggestSwing, finalMargin, winnerSide, maxDeficitOvercome };
}

// --- Capacity efficiency: profit per unit spent, utilisation, waste ---
export function capacityEfficiency(log) {
  const sides = {};
  for (const side of ['A', 'B']) {
    let used = 0;
    for (const leg of log.legs) used += DUEL_RULES.capacityPerLeg - leg.capacityLeft[side];
    const allocated = DUEL_RULES.capacityPerLeg * DUEL_RULES.legsPerDuel;
    sides[side] = {
      profit: log.totals[side], capacityUsed: used, capacityAllocated: allocated,
      capacityWasted: allocated - used,
      profitPerUnitUsed: used ? log.totals[side] / used : 0,
      profitPerUnitAllocated: log.totals[side] / allocated,
      utilisation: used / allocated,
    };
  }
  return sides;
}
// Same, aggregated over many duels for one bot id (league / version views).
export function aggregateCapacityEfficiency(duels, botId) {
  let profit = 0, used = 0, played = 0;
  for (const log of duels) {
    const side = log.bots.A.id === botId ? 'A' : log.bots.B.id === botId ? 'B' : null;
    if (!side) continue;
    played++;
    const eff = capacityEfficiency(log)[side];
    profit += eff.profit; used += eff.capacityUsed;
  }
  const allocated = played * DUEL_RULES.capacityPerLeg * DUEL_RULES.legsPerDuel;
  return { botId, played, profit, capacityUsed: used, capacityAllocated: allocated,
    capacityWasted: allocated - used, profitPerUnitUsed: used ? profit / used : 0,
    utilisation: allocated ? used / allocated : 0 };
}

// --- Hindsight oracle bound (analytics only): the most a side could have
// scored knowing every rival bid, by exact knapsack DP over capacity per leg.
// An upper bound, shown beside the actual score; no live bot can see this. ---
export function hindsightOracleBound(log, side) {
  let bound = 0;
  for (const leg of log.legs) {
    const capacityBefore = { A: DUEL_RULES.capacityPerLeg, B: DUEL_RULES.capacityPerLeg };
    const items = [];
    for (const entry of leg.entries) {
      const optimal = optimalWinningBidInHindsight(entry, side, capacityBefore);
      if (optimal !== null) items.push({ size: entry.size, profit: optimal - entry.cost });
      if (entry.winnerSide) capacityBefore[entry.winnerSide] -= entry.size;
    }
    const dp = new Float64Array(DUEL_RULES.capacityPerLeg + 1);
    for (const item of items) {
      for (let c = DUEL_RULES.capacityPerLeg; c >= item.size; c--) {
        dp[c] = Math.max(dp[c], dp[c - item.size] + item.profit);
      }
    }
    bound += dp[DUEL_RULES.capacityPerLeg];
  }
  return { side, bound, actual: log.totals[side], gap: bound - log.totals[side] };
}

// --- Tribunal profile cards: style plus measured record vs the whole field ---
export function botProfileCards(bots, table, duels, matrix, elo) {
  return table.map((row, rank) => {
    const bot = row.bot;
    const eff = aggregateCapacityEfficiency(duels, bot.id);
    let best = null, worst = null;
    for (const other of bots) {
      if (other.id === bot.id) continue;
      const cell = matrix[bot.id][other.id];
      if (!best || cell.diff > best.diff) best = { name: other.name, diff: cell.diff };
      if (!worst || cell.diff < worst.diff) worst = { name: other.name, diff: cell.diff };
    }
    return {
      rank: rank + 1, bot, style: bot.tagline,
      played: row.played, wins: row.wins, draws: row.draws, losses: row.losses,
      leaguePoints: row.leaguePoints, averageScore: row.averageScore,
      elo: elo ? elo[bot.id] : null,
      profitPerUnitUsed: eff.profitPerUnitUsed, utilisation: eff.utilisation,
      bestMatchup: best, worstMatchup: worst,
    };
  });
}
