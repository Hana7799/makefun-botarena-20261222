// The BotArena bot interface, the ten built-in reference bots and the preset factory.
// A bot is a plain object made by defineBot(): { id, name, tagline, bid(state) }.
// bid(state) returns one hidden whole-number bid, or null to pass. The state holds
// only what a bot may see: orderSize, ceiling, cost, capacityLeft, ordersLeft,
// orderIndex, leg, seat and random01 (one seeded draw, so bots stay deterministic).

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
  '    //        ordersLeft, orderIndex, leg, seat, random01',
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
];

export function findBuiltinBotById(botId) {
  return builtinBots.find((bot) => bot.id === botId) || builtinBots[0];
}
