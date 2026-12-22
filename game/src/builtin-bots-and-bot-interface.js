// The BotArena bot interface and the six built-in reference bots.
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

export const builtinBots = [
  sprintBotBidsLowForVolume, margeBotBidsForMargin, taktikV1AdaptsToCapacity,
  taktikV2PricesProfitPerUnit, zufallFixSeededRandomBot, wacheBotGuardsCapacity,
];

export function findBuiltinBotById(botId) {
  return builtinBots.find((bot) => bot.id === botId) || builtinBots[0];
}
