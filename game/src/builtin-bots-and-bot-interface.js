// The BotArena bot interface, the twelve built-in reference bots and the preset factory.
// A bot is a plain object made by defineBot(): { id, name, tagline, bid(state) }.
// bid(state) returns one hidden whole-number bid, or null to pass. The state holds
// only what a bot may see: orderSize, ceiling, cost, capacityLeft, ordersLeft,
// orderIndex, leg, seat, random01 (one seeded draw, so bots stay deterministic) and
// history, the revealed tape of past orders (both bids, after reveal). It never
// holds the rival's current bid or any future order.

export function defineBot({ id, name, tagline, bid }) {
  if (!id || !name || typeof bid !== 'function') throw new Error('defineBot needs id, name and bid(state)');
  return Object.freeze({ id, name, tagline: tagline || '', bid });
}

export const BOT_INTERFACE_EXAMPLE = [
  "import { defineBot } from './builtin-bots-and-bot-interface.js';",
  '',
  'export const myBot = defineBot({',
  "  id: 'my-bot', name: 'MyBot', tagline: 'bids cost + 2',",
  '  bid(state) {',
  '    // state: orderSize, ceiling, cost (3/unit), capacityLeft,',
  '    //        ordersLeft, orderIndex, leg, seat, random01,',
  '    //        history (revealed tape of past orders only)',
  '    if (state.capacityLeft < state.orderSize) return null; // pass',
  '    const bid = state.cost + 2;',
  '    return bid <= state.ceiling ? bid : null;',
  '  },',
  '});',
].join('\n');

function clampBid(state, wanted) {
  if (state.capacityLeft < state.orderSize) return null;
  const bid = Math.round(wanted);
  if (bid <= state.cost || bid > state.ceiling) return null;
  return bid;
}
function headroom(state) { return state.ceiling - state.cost; } // profit if it bid the ceiling

export const sprintBotBidsLowForVolume = defineBot({
  id: 'sprint', name: 'Sprint', tagline: 'bids low (~30% of headroom) to win volume',
  bid(state) {
    if (headroom(state) < 2) return null;
    if (state.orderSize >= 4 && headroom(state) / state.orderSize < 2) return null; // volume, but not bulky low-margin
    return clampBid(state, state.cost + Math.max(3, Math.ceil(headroom(state) * 0.3)));
  },
});

export const margeBotBidsForMargin = defineBot({
  id: 'marge', name: 'Marge', tagline: 'holds out for ~60% of the headroom',
  bid(state) {
    if (headroom(state) < 3) return null;
    if (headroom(state) / state.orderSize < 1 && state.ordersLeft > 6) return null;
    return clampBid(state, state.cost + Math.max(3, Math.ceil(headroom(state) * 0.6)));
  },
});

export const taktikV1AdaptsToCapacity = defineBot({
  id: 'taktik-v1', name: 'Taktik v1', tagline: 'adapts to capacity left vs orders left',
  bid(state) {
    if (headroom(state) < 2) return null;
    if (headroom(state) / state.orderSize < 0.7 && state.ordersLeft > 6) return null;
    const capacityPerOrderLeft = state.capacityLeft / state.ordersLeft;
    const share = capacityPerOrderLeft > 1.2 ? 0.35 : capacityPerOrderLeft > 0.7 ? 0.55 : 0.75;
    return clampBid(state, state.cost + Math.max(2, Math.ceil(headroom(state) * share)));
  },
});

export const taktikV2PricesProfitPerUnit = defineBot({
  id: 'taktik-v2', name: 'Taktik v2', tagline: 'v1 + prices profit per unit, guards late capacity',
  bid(state) {
    if (headroom(state) < 1) return null;
    const profitPerUnitAtCeiling = headroom(state) / state.orderSize;
    const late = state.ordersLeft <= 10;
    if (profitPerUnitAtCeiling < 1.2 && state.capacityLeft < 18 && !late) return null; // save room for better orders
    const capacityPerOrderLeft = state.capacityLeft / state.ordersLeft;
    let share = capacityPerOrderLeft > 1.2 ? 0.6 : capacityPerOrderLeft > 0.7 ? 0.75 : 0.9;
    if (profitPerUnitAtCeiling >= 2.5) share *= 0.9; // rich order: shade down just enough to win it
    if (late && state.capacityLeft >= state.orderSize * 2) share *= 0.8; // spend it or lose it
    return clampBid(state, state.cost + Math.max(1, Math.ceil(headroom(state) * share)));
  },
});

// Taktik v3: tuned by measured search, not by feel. A grid over share/gate
// parameters was scored against the whole field (8 opponents x 12 seeds),
// then checked on 12 held-out seeds: v3 averaged 161.7 pts/duel held-out
// vs Taktik v2's 130.6 on the same held-out field. The winning change is a
// strict value-density gate (skip under 1.6 profit/unit while capacity is
// scarce) plus higher shares, so capacity survives for rich orders.
export const taktikV3DensityGateTuned = defineBot({
  id: 'taktik-v3', name: 'Taktik v3', tagline: 'v2 + 1.6/unit density gate, grid-tuned',
  bid(state) {
    if (headroom(state) < 1) return null;
    const profitPerUnitAtCeiling = headroom(state) / state.orderSize;
    const late = state.ordersLeft <= 10;
    if (profitPerUnitAtCeiling < 1.6 && state.capacityLeft < 18 && !late) return null;
    if (profitPerUnitAtCeiling < 0.5 && !late) return null;
    const capacityPerOrderLeft = state.capacityLeft / state.ordersLeft;
    let share = capacityPerOrderLeft > 1.2 ? 0.7 : capacityPerOrderLeft > 0.7 ? 0.85 : 0.95;
    if (state.orderSize >= 4) share *= 1.05; // bulky orders must pay for their capacity
    return clampBid(state, state.cost + Math.max(1, Math.ceil(headroom(state) * share)));
  },
});

export const zufallFixSeededRandomBot = defineBot({
  id: 'zufall-fix', name: 'Zufall-fix', tagline: 'seeded pseudo-random bid, same seed same bids',
  bid(state) {
    if (headroom(state) < 1 || state.random01 < 0.12) return null;
    if (state.orderSize === 5 && headroom(state) < 6) return null;
    return clampBid(state, state.cost + 1 + Math.floor(state.random01 * headroom(state)));
  },
});

export const wacheBotGuardsCapacity = defineBot({
  id: 'wache', name: 'Wache', tagline: 'only bids when profit per unit clears 1.5',
  bid(state) {
    if (headroom(state) / state.orderSize < 1.5) return null;
    const target = state.cost + Math.ceil(state.orderSize * 1.5);
    return clampBid(state, Math.min(state.ceiling, Math.max(target, state.cost + Math.ceil(headroom(state) * 0.4))));
  },
});


export const knappBotUndercutsThin = defineBot({
  id: 'knapp', name: 'Knapp', tagline: 'undercutter: ~30% of headroom, density-gated at 1.0/unit',
  bid(state) {
    if (headroom(state) < 1) return null;
    if (headroom(state) / state.orderSize < 1.0 && state.ordersLeft > 6) return null;
    if (state.orderSize >= 4 && headroom(state) / state.orderSize < 1.2) return null; // bulky + thin: skip
    return clampBid(state, state.cost + Math.max(2, Math.ceil(headroom(state) * 0.3)));
  },
});

export const dichteBotOnlyRichDensity = defineBot({
  id: 'dichte', name: 'Dichte', tagline: 'density hunter: only >=2.0/unit orders',
  bid(state) {
    const perUnit = headroom(state) / state.orderSize;
    if (perUnit < 2.0 && state.ordersLeft > 5) return null;
    if (perUnit < 1.0) return null;
    return clampBid(state, state.cost + Math.max(2, Math.ceil(headroom(state) * 0.45)));
  },
});

export const spaetBotSpendsLate = defineBot({
  id: 'spaet', name: 'Spaet', tagline: 'hoards capacity early, spends it all late',
  bid(state) {
    if (headroom(state) < 1) return null;
    const late = state.ordersLeft <= 8;
    if (!late && headroom(state) / state.orderSize < 1.8) return null;
    const share = late ? 0.3 : 0.8;
    return clampBid(state, state.cost + Math.max(1, Math.ceil(headroom(state) * share)));
  },
});

// Oracle DP: exact dynamic programming over (orders left, capacity left).
// It never sees the rival bid or future orders. It plans against a rival model
// measured from the field (valid-bid rate by density band; bid share of headroom
// ~ Normal(mu, sigma), mu adapted from the revealed tape with a prior), over the
// known order distribution (size 1-5, ceiling 8-28, uniform). The value table
// V[n][c] is the expected remaining margin (own profit - 0.7 x rival profit, so
// denying the rival counts) before the next order is seen; every bid is scored
// exactly: P(win) x (profit + V[n-1][c-size]) + P(lose) x (-0.7 x E[rival
// profit] + V[n-1][c]), and pass is scored too. Grid-tuned on 12 seeds x the
// 10-bot v2 field, then held out on 12 other seeds: 176.0 pts/duel, margin
// +98.1, 119/120 duel wins (Taktik v3 held-out: 166.3, +14.5, 61/120).
export const ORACLE_DP_PARAMS = Object.freeze({
  mu: 0.55, sigma: 0.25, lambda: 0.7, adapt: 6, priorWeight: 6,
  pBidRich: 0.92, pBidThin: 0.8, pBidTrap: 0.45,
});
function normalCdfApprox(x) { return 0.5 * (1 + Math.tanh(0.7978845608 * x * (1 + 0.044715 * x * x))); }
export function oracleRivalBidProbability(size, ceiling, cost) {
  const density = (ceiling - cost) / size;
  return density >= 3.5 ? ORACLE_DP_PARAMS.pBidRich : density >= 1.5 ? ORACLE_DP_PARAMS.pBidThin : ORACLE_DP_PARAMS.pBidTrap;
}
// For one candidate bid: P(win) and E[rival profit | rival wins], under the model.
export function oracleBidOutcome(size, ceiling, cost, bid, mu) {
  const headroomPts = ceiling - cost;
  if (headroomPts <= 0) return { pWin: 1, rivalProfit: 0 };
  const share = (bid - cost) / headroomPts;
  const z = (share - mu) / ORACLE_DP_PARAMS.sigma;
  const pRivalLower = normalCdfApprox(z); // rival share below ours (seat edge ignored in the table)
  const pRivalWins = oracleRivalBidProbability(size, ceiling, cost) * pRivalLower;
  const phi = Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
  const truncatedMean = pRivalLower > 1e-9 ? mu - ORACLE_DP_PARAMS.sigma * phi / pRivalLower : 0;
  return { pWin: 1 - pRivalWins, rivalProfit: Math.max(0, headroomPts * Math.min(Math.max(truncatedMean, 0), 1)) };
}
export function oraclePassValue(size, ceiling, cost, mu, nextValue) {
  const headroomPts = ceiling - cost;
  if (headroomPts <= 0) return nextValue;
  return nextValue - ORACLE_DP_PARAMS.lambda * oracleRivalBidProbability(size, ceiling, cost) *
    headroomPts * Math.min(Math.max(mu, 0.05), 0.95);
}
// The exact DP table V[ordersLeft][capacityLeft] for a rival-share mean mu.
export function oracleValueTable(mu) {
  const outcomes = []; // per order type, per bid: precomputed model outcomes
  for (let size = 1; size <= 5; size++) for (let ceiling = 8; ceiling <= 28; ceiling++) {
    const cost = 3 * size, bids = [];
    for (let bid = cost + 1; bid <= ceiling; bid++) bids.push({ bid, ...oracleBidOutcome(size, ceiling, cost, bid, mu) });
    outcomes.push({ size, ceiling, cost, bids });
  }
  const V = Array.from({ length: 31 }, () => new Float64Array(25));
  for (let n = 1; n <= 30; n++) for (let c = 0; c <= 24; c++) {
    let sum = 0;
    for (const order of outcomes) {
      let best = oraclePassValue(order.size, order.ceiling, order.cost, mu, V[n - 1][c]);
      if (c >= order.size) for (const { bid, pWin, rivalProfit } of order.bids) {
        const value = pWin * ((bid - order.cost) + V[n - 1][c - order.size]) +
          (1 - pWin) * (-ORACLE_DP_PARAMS.lambda * rivalProfit + V[n - 1][c]);
        if (value > best) best = value;
      }
      sum += best;
    }
    V[n][c] = sum / outcomes.length;
  }
  return V;
}
const oracleTableCache = new Map();
function oracleTableForMu(mu) {
  const key = Math.round(mu * 20) / 20;
  if (!oracleTableCache.has(key)) oracleTableCache.set(key, oracleValueTable(key));
  return oracleTableCache.get(key);
}
// Marginal value of one more capacity unit: the DP shadow price of capacity.
export function capacityShadowPricePerUnit(ordersLeft, capacityLeft, mu = ORACLE_DP_PARAMS.mu) {
  const n = Math.max(0, Math.min(30, ordersLeft)), c = Math.max(0, Math.min(24, capacityLeft));
  if (n === 0 || c === 0) return 0;
  const V = oracleTableForMu(mu);
  return V[n][c] - V[n][c - 1];
}
function rivalShareMeanFromTape(history) {
  const shares = [];
  for (const h of history || []) {
    const head = h.ceiling - h.cost;
    if (h.rivalBid !== null && head > 0 && h.rivalBid > h.cost && h.rivalBid <= h.ceiling) {
      shares.push((h.rivalBid - h.cost) / head);
    }
  }
  if (!shares.length) return ORACLE_DP_PARAMS.mu;
  const mean = shares.reduce((x, y) => x + y, 0) / shares.length;
  const { mu, priorWeight, adapt } = ORACLE_DP_PARAMS;
  return (mu * priorWeight + mean * shares.length * adapt) / (priorWeight + shares.length * adapt);
}
export const oracleDpExactPlannerBot = defineBot({
  id: 'oracle-dp', name: 'Oracle DP', tagline: 'exact DP over capacity x orders left, tape-adapted rival model',
  bid(state) {
    const { orderSize: size, ceiling, cost, capacityLeft: c, ordersLeft: n } = state;
    if (c < size || ceiling <= cost) return null;
    const mu = rivalShareMeanFromTape(state.history);
    const V = oracleTableForMu(mu);
    let bestValue = oraclePassValue(size, ceiling, cost, mu, V[n - 1][c]);
    let bestBid = null;
    for (let bid = cost + 1; bid <= ceiling; bid++) {
      const { pWin, rivalProfit } = oracleBidOutcome(size, ceiling, cost, bid, mu);
      const value = pWin * ((bid - cost) + V[n - 1][c - size]) +
        (1 - pWin) * (-ORACLE_DP_PARAMS.lambda * rivalProfit + V[n - 1][c]);
      if (value > bestValue + 1e-9) { bestValue = value; bestBid = bid; }
    }
    return bestBid;
  },
});

// Scalper: reads the revealed tape, prices a shadow bid for the rival (the 95th
// percentile of its revealed bid shares, shrunk to a prior, priced up when the
// rival often passes), then undercuts that shadow price on rich-density orders
// only, so capacity survives for orders worth scalping. Grid-tuned like Oracle
// DP; held-out 170.3 pts/duel, margin +21.5 (Taktik v3 held-out 166.3, +14.5).
export const SCALPER_PARAMS = Object.freeze({ gate: 2.0, quantile: 0.95, priorShare: 0.75, priorWeight: 6, passBoost: 0.3 });
export function tapeShadowPrice(history, size, ceiling, cost) {
  const shares = [];
  let seen = 0, rivalPass = 0;
  for (const h of history || []) {
    seen++;
    const head = h.ceiling - h.cost;
    if (h.rivalBid !== null && head > 0 && h.rivalBid > h.cost && h.rivalBid <= h.ceiling) shares.push((h.rivalBid - h.cost) / head);
    else rivalPass++;
  }
  shares.sort((x, y) => x - y);
  let estimatedShare = SCALPER_PARAMS.priorShare;
  if (shares.length >= 3) {
    const idx = Math.min(shares.length - 1, Math.floor(SCALPER_PARAMS.quantile * shares.length));
    estimatedShare = (shares[idx] * shares.length + SCALPER_PARAMS.priorShare * SCALPER_PARAMS.priorWeight) /
      (shares.length + SCALPER_PARAMS.priorWeight);
  }
  const passRate = seen ? rivalPass / seen : 0.4;
  const shadowShare = estimatedShare + SCALPER_PARAMS.passBoost * Math.max(0, passRate - 0.4);
  return {
    shadowBid: cost + Math.ceil((ceiling - cost) * shadowShare),
    shadowShare, estimatedShare, samples: shares.length, passRate,
  };
}
export const scalperTapeReaderBot = defineBot({
  id: 'scalper', name: 'Scalper', tagline: 'reads the tape: shadow price + adaptive undercut, rich orders only',
  bid(state) {
    const { orderSize: size, ceiling, cost, capacityLeft: c, ordersLeft: n } = state;
    const headroomPts = ceiling - cost;
    if (c < size || headroomPts < 1) return null;
    const density = headroomPts / size, late = n <= 8;
    if (density < SCALPER_PARAMS.gate && c < 18 && !late) return null; // only scalp rich density
    if (density < 0.5 && !late) return null;
    const { shadowShare } = tapeShadowPrice(state.history, size, ceiling, cost);
    let share = shadowShare;
    if (c / n < 0.6 && !late) share = Math.max(share, 0.75); // capacity scarce: demand margin
    if (size >= 4) share *= 1.05; // bulky orders must pay for their capacity
    if (late && c >= size * 2) share *= 0.85; // spend it or lose it
    const bid = Math.min(ceiling, cost + Math.max(1, Math.ceil(headroomPts * share)));
    return bid > cost ? bid : null;
  },
});

// Preset factory for the Developer page editor: three knobs, still a plain
// deterministic defineBot() bot that joins every screen like a built-in.
export function makePresetBot({ id, name, share, minProfitPerUnit, lateShare }) {
  return defineBot({
    id: id || 'preset', name: name || 'Preset',
    tagline: 'preset: share ' + share + ', min ' + minProfitPerUnit + '/unit, late share ' + lateShare,
    bid(state) {
      if (headroom(state) < 1) return null;
      const late = state.ordersLeft <= 8;
      if (headroom(state) / state.orderSize < minProfitPerUnit && !late) return null;
      const useShare = late ? lateShare : share;
      return clampBid(state, state.cost + Math.max(1, Math.ceil(headroom(state) * useShare)));
    },
  });
}

export const BOT_PRESETS = [
  { id: 'preset-volume', name: 'Preset Volume', share: 0.3, minProfitPerUnit: 0.5, lateShare: 0.25 },
  { id: 'preset-balanced', name: 'Preset Balanced', share: 0.55, minProfitPerUnit: 1.0, lateShare: 0.4 },
  { id: 'preset-margin', name: 'Preset Margin', share: 0.8, minProfitPerUnit: 1.8, lateShare: 0.6 },
];

export const builtinBots = [
  sprintBotBidsLowForVolume, margeBotBidsForMargin, taktikV1AdaptsToCapacity,
  taktikV2PricesProfitPerUnit, zufallFixSeededRandomBot, wacheBotGuardsCapacity,
  taktikV3DensityGateTuned, knappBotUndercutsThin, dichteBotOnlyRichDensity, spaetBotSpendsLate,
  oracleDpExactPlannerBot, scalperTapeReaderBot,
];

export function findBuiltinBotById(botId) {
  return builtinBots.find((bot) => bot.id === botId) || builtinBots[0];
}
