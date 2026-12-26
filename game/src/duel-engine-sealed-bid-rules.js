// BotArena duel engine: the sealed-bid delivery-order rules, exactly as briefed.
// 30 orders (1-5 units, ceiling 8-28) are played twice with seats swapped; each bot
// starts each leg with 24 capacity; cost is 3 points per unit; the lowest valid
// hidden bid wins and earns bid minus cost; equal bids go to seat 1 (fixed, shown).

export const DUEL_RULES = Object.freeze({
  ordersPerLeg: 30, legsPerDuel: 2, capacityPerLeg: 24, costPerUnit: 3,
  minOrderSize: 1, maxOrderSize: 5, minCeiling: 8, maxCeiling: 28,
  tiePrioritySeat: 1, // fixed: on equal valid bids, the bot in seat 1 wins the order
});

export function hashSeedTextToUint32(seedText) {
  let h = 0x811c9dc5;
  const text = String(seedText);
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

export function makeSeededRandom(seedText) { // mulberry32: same seed, same stream, everywhere
  let state = hashSeedTextToUint32(seedText) || 0x9e3779b9;
  return function nextRandom01() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateOrderSequenceFromSeed(seed) {
  const random = makeSeededRandom('botarena-orders:' + seed);
  const orders = [];
  for (let i = 0; i < DUEL_RULES.ordersPerLeg; i++) {
    const size = DUEL_RULES.minOrderSize + Math.floor(random() * 5);
    const ceiling = DUEL_RULES.minCeiling + Math.floor(random() * 21);
    orders.push({ index: i, size, ceiling, cost: size * DUEL_RULES.costPerUnit });
  }
  return orders;
}

export function explainBidValidity(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: 'pass' };
  if (!Number.isInteger(bid)) return { valid: false, reason: 'not a whole number' };
  if (capacityLeft < order.size) return { valid: false, reason: 'not enough capacity left' };
  if (bid <= order.cost) return { valid: false, reason: 'at or below cost ' + order.cost };
  if (bid > order.ceiling) return { valid: false, reason: 'above ceiling ' + order.ceiling };
  return { valid: true, reason: 'valid: cost ' + order.cost + ' < bid ' + bid + ' <= ceiling ' + order.ceiling };
}

export function resolveSealedBidsForOrder(order, seat1Bid, seat2Bid, seat1Capacity, seat2Capacity) {
  const seat1 = explainBidValidity(seat1Bid, order, seat1Capacity);
  const seat2 = explainBidValidity(seat2Bid, order, seat2Capacity);
  let winnerSeat = null, why;
  if (seat1.valid && seat2.valid) {
    if (seat1Bid < seat2Bid) { winnerSeat = 1; why = 'lowest valid bid wins (' + seat1Bid + ' < ' + seat2Bid + ')'; }
    else if (seat2Bid < seat1Bid) { winnerSeat = 2; why = 'lowest valid bid wins (' + seat2Bid + ' < ' + seat1Bid + ')'; }
    else { winnerSeat = DUEL_RULES.tiePrioritySeat; why = 'equal bids ' + seat1Bid + ' = ' + seat2Bid + ': fixed seat-1 priority decides'; }
  } else if (seat1.valid) { winnerSeat = 1; why = 'only seat 1 bid validly (seat 2: ' + seat2.reason + ')'; }
  else if (seat2.valid) { winnerSeat = 2; why = 'only seat 2 bid validly (seat 1: ' + seat1.reason + ')'; }
  else why = 'no valid bid (' + seat1.reason + ' / ' + seat2.reason + '): order goes to nobody';
  const winningBid = winnerSeat === 1 ? seat1Bid : winnerSeat === 2 ? seat2Bid : null;
  return { seat1, seat2, winnerSeat, winningBid, profit: winningBid === null ? 0 : winningBid - order.cost, why };
}

function visibleStateForBot(seed, leg, order, seat, capacityLeft, botId, history) {
  // A bot sees only the order, the ceiling, its own capacity, orders left, its seat,
  // one seeded random draw, and the revealed tape: past orders whose bids were
  // already revealed to both bots (ownBid/rivalBid/winner per past order).
  // It never sees the rival's current bid, future orders, or unrevealed state.
  const random = makeSeededRandom(['botarena-bot', seed, leg, order.index, seat, botId].join(':'));
  return Object.freeze({
    orderSize: order.size, ceiling: order.ceiling, cost: order.cost,
    costPerUnit: DUEL_RULES.costPerUnit, capacityLeft,
    ordersLeft: DUEL_RULES.ordersPerLeg - order.index,
    orderIndex: order.index, leg, seat, random01: random(),
    history: Object.freeze(history.slice()),
  });
}

export function runSealedBidDuel(botA, botB, seed) {
  return runSealedBidDuelWithBidOverrides(botA, botB, seed, []);
}

// Same duel, except listed bids are forced ({leg, index, side, bid}; bid null
// forces a pass). The what-if simulator uses this: one changed bid, then the
// bots play on with the capacity that change leaves them, so effects cascade.
// With no overrides the log (and its hash) is exactly the plain duel's.
export function runSealedBidDuelWithBidOverrides(botA, botB, seed, overrides) {
  const overrideByKey = new Map((overrides || []).map((o) => [o.leg + ':' + o.index + ':' + o.side, o.bid]));
  const orders = generateOrderSequenceFromSeed(seed);
  const sides = { A: botA, B: botB };
  const totals = { A: 0, B: 0 };
  const legs = [];
  const tape = { A: [], B: [] }; // revealed past orders, from each side's seat
  for (let leg = 1; leg <= DUEL_RULES.legsPerDuel; leg++) {
    const seat1Side = leg === 1 ? 'A' : 'B'; // leg 2 swaps the seats, same order sequence
    const seat2Side = leg === 1 ? 'B' : 'A';
    const capacity = { A: DUEL_RULES.capacityPerLeg, B: DUEL_RULES.capacityPerLeg };
    const legScore = { A: 0, B: 0 };
    const entries = [];
    for (const order of orders) {
      const key1 = leg + ':' + order.index + ':' + seat1Side;
      const key2 = leg + ':' + order.index + ':' + seat2Side;
      const bid1 = overrideByKey.has(key1) ? overrideByKey.get(key1)
        : sides[seat1Side].bid(visibleStateForBot(seed, leg, order, 1, capacity[seat1Side], sides[seat1Side].id, tape[seat1Side]));
      const bid2 = overrideByKey.has(key2) ? overrideByKey.get(key2)
        : sides[seat2Side].bid(visibleStateForBot(seed, leg, order, 2, capacity[seat2Side], sides[seat2Side].id, tape[seat2Side]));
      const r = resolveSealedBidsForOrder(order, bid1, bid2, capacity[seat1Side], capacity[seat2Side]);
      const winnerSide = r.winnerSeat === 1 ? seat1Side : r.winnerSeat === 2 ? seat2Side : null;
      if (winnerSide) { capacity[winnerSide] -= order.size; legScore[winnerSide] += r.profit; totals[winnerSide] += r.profit; }
      for (const side of ['A', 'B']) {
        const ownBid = side === seat1Side ? bid1 : bid2;
        const rivalBid = side === seat1Side ? bid2 : bid1;
        tape[side].push(Object.freeze({
          leg, index: order.index, size: order.size, ceiling: order.ceiling, cost: order.cost,
          ownBid, rivalBid,
          winner: winnerSide === null ? 'nobody' : winnerSide === side ? 'me' : 'rival',
          profit: r.profit,
        }));
      }
      entries.push({
        leg, index: order.index, size: order.size, ceiling: order.ceiling, cost: order.cost,
        bids: {
          A: { bot: botA.id, bid: seat1Side === 'A' ? bid1 : bid2, valid: (seat1Side === 'A' ? r.seat1 : r.seat2).valid, reason: (seat1Side === 'A' ? r.seat1 : r.seat2).reason, seat: seat1Side === 'A' ? 1 : 2 },
          B: { bot: botB.id, bid: seat1Side === 'B' ? bid1 : bid2, valid: (seat1Side === 'B' ? r.seat1 : r.seat2).valid, reason: (seat1Side === 'B' ? r.seat1 : r.seat2).reason, seat: seat1Side === 'B' ? 1 : 2 },
        },
        winnerSide, winnerSeat: r.winnerSeat, winningBid: r.winningBid, profit: r.profit, why: r.why,
        capacityAfter: { A: capacity.A, B: capacity.B },
        legScoreAfter: { A: legScore.A, B: legScore.B },
        totalAfter: { A: totals.A, B: totals.B },
      });
    }
    legs.push({ leg, seat1Side, seat2Side, entries, legScore: { ...legScore }, capacityLeft: { ...capacity } });
  }
  const log = {
    format: 'botarena-duel-log/v1', seed: String(seed),
    bots: { A: { id: botA.id, name: botA.name }, B: { id: botB.id, name: botB.name } },
    rules: { ...DUEL_RULES }, orders, legs, totals,
    winnerSide: totals.A > totals.B ? 'A' : totals.B > totals.A ? 'B' : null, // equal totals: draw
  };
  if (overrideByKey.size) log.whatIf = { overrides: [...overrides] };
  log.hash = hashDuelLog(log);
  return log;
}

export function canonicalDuelLogText(log) {
  const { hash, ...rest } = log;
  return JSON.stringify(rest);
}

export function hashDuelLog(log) { // cyrb53 over the canonical log text: short, stable, shown on screen
  const text = canonicalDuelLogText(log);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')).slice(0, 12);
}
