// BotArena screens: Arena (live duel), Replay, Analytics (regret audit +
// what-if bid simulator), Leaderboard (matrix, Elo, score race, Swiss),
// Version comparison and the Developer page (bot interface, preset editor,
// JSON/CSV export-import). Every screen is driven by the real duel engine;
// nothing here hard-codes a result.

import { DUEL_RULES, runSealedBidDuel } from './duel-engine-sealed-bid-rules.js';
import { BOT_INTERFACE_EXAMPLE, BOT_PRESETS, builtinBots, findBuiltinBotById, makePresetBot } from './builtin-bots-and-bot-interface.js';
import { compareBotVersionsOnSameSeeds, runRoundRobinLeaderboard } from './leaderboard-and-version-comparison.js';
import { downloadDuelLogJsonFile, downloadTextFile, duelLogToCsv, exportDuelLogAsJson, importDuelLogFromJson, leaderboardToCsv, verifyDuelLogDeterminism } from './duel-log-export-import.js';
import { auditDuelRegret, bestWhatIfForSide, duelAnalytics, eloRatings, headToHeadMatrix, runSwissTournament, scoreRace, valueDensityStrip, whatIfBidChanged } from './regret-audit-what-if-and-analytics.js';

const LEADERBOARD_SEEDS = ['11', '42', '137', '2026', '777'];
const COMPARE_SEEDS = ['42', '137', '2026'];
const query = new URLSearchParams(location.search);

const state = {
  screen: query.get('shot') || 'arena',
  arena: { botA: query.get('a') || 'marge', botB: query.get('b') || 'taktik-v1', seed: query.get('seed') || '106', step: Number(query.get('step') || 0), playing: false, timer: null },
  replay: { botA: query.get('a') || 'marge', botB: query.get('b') || 'taktik-v1', seed: query.get('seed') || '106', step: Number(query.get('rstep') || 39), verifyNote: '', importedLog: null },
  analytics: { botA: query.get('a') || 'taktik-v3', botB: query.get('b') || 'wache', seed: query.get('seed') || '106', flat: Number(query.get('wi') || 20), side: 'A', bid: null, pass: false },
  compare: { versionX: 'taktik-v2', versionY: 'taktik-v3' },
  preset: { share: 0.55, minProfitPerUnit: 1.0, lateShare: 0.4, result: '' },
  devNote: '',
};
state.arena.log = runSealedBidDuel(findBuiltinBotById(state.arena.botA), findBuiltinBotById(state.arena.botB), state.arena.seed);
state.replay.log = runSealedBidDuel(findBuiltinBotById(state.replay.botA), findBuiltinBotById(state.replay.botB), state.replay.seed);
let leaderboardCache = null, compareCache = null, bestWhatIfCache = null;

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const allEntries = (log) => [...log.legs[0].entries, ...log.legs[1].entries];
const sign = (n) => (n > 0 ? '+' + n : String(n));
const botOptions = (selected) => builtinBots.map((bot) =>
  '<option value="' + bot.id + '"' + (bot.id === selected ? ' selected' : '') + '>' + esc(bot.name) + '</option>').join('');

function headerHtml(log) {
  const tabs = [['arena', '⚔ Arena'], ['replay', '⏪ Replay'], ['analytics', '📊 Analytics'], ['leaderboard', '🏆 Leaderboard'], ['compare', '⇄ Version compare'], ['developer', '</> Developer']];
  return '<header><div><div class="logo">BOT<span class="arena">ARENA</span></div>' +
    '<div class="tag">Sealed-bid duels for autonomous bots · 10 bots · 30 orders × 2 legs, seats swapped · lowest valid bid wins</div></div>' +
    '<div class="seedpill"><small>SEED · DUEL-LOG HASH</small>' + esc(log.seed) + ' · #' + log.hash + '</div></header>' +
    '<nav>' + tabs.map(([id, label]) => '<button data-screen="' + id + '" class="btn' + (state.screen === id ? ' on' : '') + '">' + label + '</button>').join('') + '</nav>';
}

function capacityPips(capacityLeft, side) {
  let pips = '';
  for (let i = 0; i < DUEL_RULES.capacityPerLeg; i++) pips += '<div class="pip' + (i < capacityLeft ? ' full' : '') + '"></div>';
  return '<div class="caplabel"><span>CAPACITY LEFT</span><span>' + capacityLeft + ' / 24 units</span></div><div class="pips">' + pips + '</div>';
}

function botCardHtml(log, side, entry, revealed) {
  const bot = findBuiltinBotById(log.bots[side].id);
  const seat = entry ? entry.bids[side].seat : (side === 'A' ? 1 : 2);
  const capacity = revealed && entry ? entry.capacityAfter[side] : DUEL_RULES.capacityPerLeg;
  const total = revealed && entry ? entry.totalAfter[side] : 0;
  const legScore = revealed && entry ? entry.legScoreAfter[side] : 0;
  const won = revealed && entry && entry.winnerSide === side;
  return '<div class="card botcard side' + side + (won ? ' winner' : '') + '">' +
    '<div class="botname">' + esc(bot.name) + (won ? ' ★' : '') + '</div><div class="bottag">' + esc(bot.tagline) + '</div>' +
    '<span class="seatbadge">SEAT ' + seat + (seat === DUEL_RULES.tiePrioritySeat ? ' · TIE PRIORITY' : '') + '</span>' +
    '<div class="score">' + total + ' <small>pts total</small></div>' +
    capacityPips(capacity, side) +
    '<div class="legline">this leg <b>' + legScore + ' pts</b> · cost <b>3 / unit</b></div></div>';
}

function bidBoxHtml(log, side, entry, revealed) {
  const name = esc(log.bots[side].name);
  if (!revealed) return '<div class="bid side' + side + '"><div class="who">' + name + ' · SEALED</div><div class="amt">✉ ?</div><div class="note">hidden bid, revealed together</div></div>';
  const bid = entry.bids[side];
  const won = entry.winnerSide === side;
  const amount = bid.bid === null ? 'PASS' : bid.bid;
  const tied = entry.bids.A.valid && entry.bids.B.valid && entry.bids.A.bid === entry.bids.B.bid;
  const note = won ? 'wins · earns ' + bid.bid + ' − cost ' + entry.cost + ' = +' + entry.profit + ' pts'
    : bid.valid && tied ? 'valid — equal bid, seat-1 priority decides'
    : bid.valid ? 'valid, but not the lowest' : 'invalid: ' + esc(bid.reason);
  return '<div class="bid side' + side + (won ? ' won' : '') + '"><div class="who">' + name + ' · SEAT ' + bid.seat + '</div>' +
    '<div class="amt">' + amount + '</div><div class="note">' + note + '</div></div>';
}

function orderCardHtml(log, entry, revealed) {
  const units = '▦'.repeat(entry.size) + '▢'.repeat(5 - entry.size);
  const perUnit = ((entry.ceiling - entry.cost) / entry.size).toFixed(1);
  return '<div class="card ordercard"><div class="orderno">LEG ' + entry.leg + ' OF 2 · ORDER ' + (entry.index + 1) + ' / 30 · DENSITY ' + perUnit + '/UNIT</div>' +
    '<div class="orderbig">Delivery order #' + (entry.index + 1) + '</div><div class="units">' + units + '</div>' +
    '<div class="orderfacts"><span class="fact">size <b>' + entry.size + '</b> units</span>' +
    '<span class="fact">ceiling <b>' + entry.ceiling + '</b> pts</span>' +
    '<span class="fact">cost <b>' + entry.cost + '</b> (3×' + entry.size + ')</span>' +
'</div>' +
    '<div class="bidrow">' + bidBoxHtml(log, 'A', entry, revealed) + '<div class="vs">VS</div>' + bidBoxHtml(log, 'B', entry, revealed) + '</div>' +
    '<div class="why">' + (revealed ? esc(entry.why) + (entry.winnerSide ? ' → <b>' + esc(log.bots[entry.winnerSide].name) + ' +' + entry.profit + '</b>' : '')
      : 'Both bots bid blind: valid only above cost ' + entry.cost + ', at or below ceiling ' + entry.ceiling + ', with capacity to carry ' + entry.size + '.') + '</div></div>';
}

function stripsHtml(log, step) {
  return '<div class="strips">' + log.legs.map((leg, legIndex) =>
    '<div class="striprow"><div class="striplabel">LEG ' + leg.leg + ' · SEAT 1: ' + esc(log.bots[leg.seat1Side].name).toUpperCase() + '</div><div class="strip">' +
    leg.entries.map((entry) => {
      const flat = legIndex * 30 + entry.index;
      const cls = entry.winnerSide || 'none';
      const label = flat >= step ? '' : entry.winnerSide ? entry.profit : '—';
      return '<div class="cell ' + cls + (flat >= step ? ' future' : '') + (flat === step - 1 ? ' now' : '') +
        '" data-jump="' + (flat + 1) + '" title="Leg ' + entry.leg + ' order ' + (entry.index + 1) + ': ' + esc(entry.why) + '">' + label + '</div>';
    }).join('') + '</div></div>').join('') + '</div>';
}

// Value-density strip: (ceiling - cost) / size for all 30 orders, both legs
// share the same sequence. Orders are public, so the strip never leaks bids.
function densityStripHtml(log, step) {
  const { cells, counts } = valueDensityStrip(log.orders);
  return '<div class="striprow" style="margin-top:7px"><div class="striplabel">VALUE DENSITY /UNIT</div><div class="strip">' +
    cells.map((cell) => '<div class="dcell ' + cell.band + (cell.index === (step - 1) % 30 && step > 0 ? ' now' : '') +
      '" title="Order ' + (cell.index + 1) + ': ' + cell.size + 'u, ceiling ' + cell.ceiling + ', density ' + cell.perUnit.toFixed(2) + '/unit (' + cell.band + ')">' +
      cell.perUnit.toFixed(1) + '</div>').join('') + '</div></div>' +
    '<div class="densitylegend"><span class="rich">■ rich ≥7 (' + counts.rich + ')</span><span class="fair">■ fair ≥3.5 (' + counts.fair +
    ')</span><span class="thin">■ thin ≥1.5 (' + counts.thin + ')</span><span class="trap">■ trap &lt;1.5 (' + counts.trap + ')</span>' +
    '<span>density = (ceiling − cost) ÷ size — where capacity earns most</span></div>';
}

function regretCardHtml(log, uptoStep, title) {
  const audit = auditDuelRegret(log, uptoStep);
  const row = (side) => {
    const s = audit.sides[side];
    return '<tr><td><span class="dot' + side + '">' + esc(log.bots[side].name) + '</span></td><td><b>' + s.totalRegret +
      '</b></td><td>' + s.underpriced + '</td><td>' + s.missed + '</td><td>' + s.averageRegretPerOrder.toFixed(1) +
      '</td><td><b>' + Math.round(s.hindsightEfficiency * 100) + '%</b></td></tr>';
  };
  const worst = audit.rows.find((r) => r.regret > 0);
  return '<div class="card"><h3>🔍 ' + title + '</h3>' +
    '<table class="compact"><tr><th>BOT</th><th>REGRET</th><th>UNDERPRICED</th><th>MISSED</th><th>/ORDER</th><th>KEPT</th></tr>' +
    row('A') + row('B') + '</table>' +
    '<div class="rules" style="margin-top:6px">Hindsight audit of ' + audit.uptoStep + ' revealed orders: highest bid that still wins vs actual. ' +
    (worst ? 'Biggest leak: <b>' + esc(worst.bot) + '</b> L' + worst.leg + '#' + (worst.index + 1) + ' ' + worst.kind + ' <b>' + worst.regret +
      '</b> (bid ' + (worst.bid ?? 'pass') + ', optimal ' + worst.optimal + ').' : 'No regret yet.') + '</div></div>';
}

function shortWhy(why) {
  return why.replace(/equal bids (\d+) = \1: fixed seat-1 priority decides/, 'tie $1=$1 → seat 1')
    .replace(/lowest valid bid wins \((\d+) < (\d+)\)/, 'lowest wins $1<$2')
    .replace(/only seat (\d) bid validly \(seat \d: ([^)]+)\)/, 'only seat $1 valid ($2)')
    .replace(/no valid bid \(([^)]+)\): order goes to nobody/, 'no valid bid → nobody');
}
function logTableHtml(log, step, limit) {
  const entries = allEntries(log).slice(0, step);
  const shown = limit ? entries.slice(-limit) : entries;
  return '<table class="compact"><tr><th>LEG·#</th><th>SIZE</th><th>CEIL</th><th>' + esc(log.bots.A.name).toUpperCase() + ' BID</th><th>' +
    esc(log.bots.B.name).toUpperCase() + ' BID</th><th>WINNER</th><th>WHY</th></tr>' +
    shown.map((entry) => '<tr' + (entry.leg * 30 + entry.index - 29 === step ? ' class="now"' : '') + '><td>L' + entry.leg + '·' + (entry.index + 1) +
      '</td><td>' + entry.size + '</td><td>' + entry.ceiling + '</td><td>' + (entry.bids.A.bid ?? 'pass') +
      '</td><td>' + (entry.bids.B.bid ?? 'pass') + '</td><td>' +
      (entry.winnerSide ? '<span class="dot' + entry.winnerSide + '">' + esc(log.bots[entry.winnerSide].name) + ' +' + entry.profit + '</span>' : '<span class="dotN">nobody</span>') +
      '</td><td>' + esc(shortWhy(entry.why)) + '</td></tr>').join('') + '</table>';
}

const RULES_CARD = '<div class="card"><h3>⚖ The sealed-bid rules</h3><div class="rules">' +
  '<b>30 orders</b> a leg, 1–5 units, ceiling 8–28 · each bot starts a leg with <b>24 capacity</b><br>' +
  'Hidden whole-number bid or pass · valid only <b>above cost (3/unit)</b>, <b>≤ ceiling</b>, with capacity left<br>' +
  '<b>Lowest valid bid wins</b>, earns bid − cost · equal bids: <b>seat 1 priority</b> (fixed, shown)<br>' +
  'No valid bid → <b>nobody</b> · same 30 orders again in leg 2, <b>seats swapped</b> · higher total wins, equal is a draw</div></div>';

function transportHtml(kind, step, playing) {
  return '<div class="transport"><button class="btn" data-act="' + kind + '-start">⏮</button>' +
    '<button class="btn" data-act="' + kind + '-back">◀ Step</button>' +
    '<button class="btn primary" data-act="' + kind + '-play">' + (playing ? '⏸ Pause' : '▶ Play') + '</button>' +
    '<button class="btn" data-act="' + kind + '-fwd">Step ▶</button>' +
    '<button class="btn" data-act="' + kind + '-end">⏭</button>' +
    '<div class="stepLabel">' + (step === 0 ? 'BEFORE ORDER 1' : 'LEG ' + (step > 30 ? 2 : 1) + ' · ORDER ' + ((step - 1) % 30 + 1) + ' / 30') + ' · ' + step + '/60</div></div>';
}

function arenaHtml() {
  const { log, step, playing } = state.arena;
  const entries = allEntries(log);
  const revealed = step > 0;
  const entry = revealed ? entries[step - 1] : entries[0];
  const finished = step >= 60;
  const verdict = finished
    ? (log.winnerSide ? '🏆 ' + esc(log.bots[log.winnerSide].name) + ' wins the duel ' + log.totals.A + ' – ' + log.totals.B
      : '🤝 Draw ' + log.totals.A + ' – ' + log.totals.B)
    : 'Duel in progress — totals count both legs; leg 2 replays the same 30 orders with seats swapped.';
  return '<div class="controls"><label>BOT A</label><select id="arenaA">' + botOptions(state.arena.botA) + '</select>' +
    '<label>BOT B</label><select id="arenaB">' + botOptions(state.arena.botB) + '</select>' +
    '<label>SEED</label><input type="text" id="arenaSeed" value="' + esc(state.arena.seed) + '" size="7">' +
    '<button class="btn primary" data-act="arena-new">New duel</button>' + transportHtml('arena', step, playing) + '</div>' +
    '<div class="board">' + botCardHtml(log, 'A', entry, revealed) + orderCardHtml(log, entry, revealed) + botCardHtml(log, 'B', entry, revealed) + '</div>' +
    stripsHtml(log, step) + densityStripHtml(log, step) +
    '<div class="lower"><div class="card"><h3>📜 Duel log — latest orders</h3>' +
    (step ? logTableHtml(log, step, 4) : '<div class="rules">Press ▶ Play or Step ▶: bids stay sealed until both are in, then reveal together.</div>') +
    '</div>' + regretCardHtml(log, Math.max(step, 0), 'Regret audit — revealed orders') + '</div>' +
    '<div class="foot"><span class="mono">seed ' + esc(log.seed) + ' · log #' + log.hash + '</span><span>' + verdict +
    ' Rules: bid &gt; cost (3/unit), ≤ ceiling, capacity 24/leg; lowest valid wins bid − cost; ties to seat 1; no valid bid → nobody.</span></div>';
}

function analyticsChipsHtml(log) {
  const a = duelAnalytics(log);
  const chip = (label, value) => '<span class="chip"><small>' + label + '</small><b>' + value + '</b></span>';
  return '<div class="chips">' +
    chip('SEAT 1 WINS', a.seatWins[1] + ' / 60') + chip('SEAT 2 WINS', a.seatWins[2] + ' / 60') +
    chip('TIES → SEAT 1', a.ties) + chip('NOBODY', a.nobody) +
    chip('AVG WINNING SHARE', Math.round(a.averageWinningShare * 100) + '% of headroom') +
    chip('BIGGEST PROFIT', '+' + a.biggestProfit) +
    chip('CAPACITY USED', esc(log.bots.A.name) + ' ' + a.capacityUsed.A + '/48 · ' + esc(log.bots.B.name) + ' ' + a.capacityUsed.B + '/48') +
    chip('VALID BIDS', esc(log.bots.A.name) + ' ' + a.perSide.A.valid + ' · ' + esc(log.bots.B.name) + ' ' + a.perSide.B.valid) + '</div>';
}

function replayHtml() {
  const { log, step } = state.replay;
  const entries = allEntries(log);
  const entry = entries[Math.max(0, Math.min(59, step - 1))];
  return '<div class="banner"><div class="bigseed"><small>REPLAY · SEED</small>' + esc(log.seed) + '</div>' +
    '<div class="bigseed"><small>DUEL-LOG HASH</small>#' + log.hash + '</div>' +
    '<div class="bigseed"><small>FINAL</small>' + log.totals.A + ' – ' + log.totals.B + '</div></div>' +
    '<div class="controls"><label>BOT A</label><select id="replayA">' + botOptions(state.replay.botA) + '</select>' +
    '<label>BOT B</label><select id="replayB">' + botOptions(state.replay.botB) + '</select>' +
    '<label>SEED</label><input type="text" id="replaySeed" value="' + esc(state.replay.seed) + '" size="7">' +
    '<button class="btn primary" data-act="replay-open">Open replay</button>' +
    '<button class="btn" data-act="replay-verify">↻ Re-run &amp; verify hash</button>' +
    '<button class="btn" data-act="replay-export">⬇ Log JSON</button>' +
    '<button class="btn" data-act="replay-csv">⬇ Log CSV</button>' +
    (state.replay.verifyNote ? '<span class="ok">' + esc(state.replay.verifyNote) + '</span>' : '') + '</div>' +
    '<div class="controls">' + transportHtml('replay', step, false) +
    '<input type="range" id="replayRange" min="1" max="60" value="' + step + '"></div>' +
    '<div class="board">' + botCardHtml(log, 'A', entry, true) + orderCardHtml(log, entry, true) + botCardHtml(log, 'B', entry, true) + '</div>' +
    stripsHtml(log, step) + analyticsChipsHtml(log) +
    '<div class="lower"><div class="card"><h3>📜 Every order — why it was won or lost</h3><div class="scrollbox" style="max-height:190px">' +
    logTableHtml(log, 60, 0) + '</div></div>' + regretCardHtml(log, 60, 'Regret audit — full duel') + '</div>';
}

function analyticsHtml() {
  const a = state.analytics;
  const botA = findBuiltinBotById(a.botA), botB = findBuiltinBotById(a.botB);
  const log = runSealedBidDuel(botA, botB, a.seed);
  const flat = Math.max(1, Math.min(60, a.flat));
  const entry = allEntries(log)[flat - 1];
  const side = a.side;
  const currentBid = entry.bids[side].bid;
  const bid = a.pass ? null : Math.min(entry.ceiling, Math.max(entry.cost + 1, a.bid === null ? (currentBid ?? entry.cost + 1) + 3 : a.bid));
  const r = whatIfBidChanged(botA, botB, a.seed, { leg: entry.leg, index: entry.index, side, bid });
  const audit = auditDuelRegret(log, 60);
  const stats = duelAnalytics(log);
  const bucketLabels = ['+1–3', '+4–6', '+7–10', '+11+'];
  const maxBucket = Math.max(1, ...stats.profitBuckets);
  const outcome = (e) => e.winnerSide ? esc(log.bots[e.winnerSide].name) + ' +' + e.profit : 'nobody';
  return '<h2>📊 Analytics — regret audit &amp; what-if bid simulator</h2>' +
    '<div class="controls"><label>BOT A</label><select id="anA">' + botOptions(a.botA) + '</select>' +
    '<label>BOT B</label><select id="anB">' + botOptions(a.botB) + '</select>' +
    '<label>SEED</label><input type="text" id="anSeed" value="' + esc(a.seed) + '" size="7">' +
    '<button class="btn primary" data-act="an-open">Analyse duel</button>' +
    '<button class="btn" data-act="an-csv">⬇ Duel CSV (60 rows)</button>' +
    '<span class="rules">final <b>' + log.totals.A + ' – ' + log.totals.B + '</b> · seed ' + esc(log.seed) + ' · #' + log.hash + '</span></div>' +
    '<div class="grid2"><div class="card"><h3>🎚 What-if: change one bid, cascade re-simulated</h3>' +
    '<div class="sliderrow"><label>ORDER</label><input type="range" id="wiFlat" min="1" max="60" value="' + flat + '">' +
    '<b>L' + entry.leg + '#' + (entry.index + 1) + '</b><span class="rules">' + entry.size + 'u · ceiling ' + entry.ceiling + ' · cost ' + entry.cost + '</span></div>' +
    '<div class="sliderrow"><label>BIDDER</label><button class="btn' + (side === 'A' ? ' on' : '') + '" data-act="wi-side-a">' + esc(botA.name) + '</button>' +
    '<button class="btn' + (side === 'B' ? ' on' : '') + '" data-act="wi-side-b">' + esc(botB.name) + '</button>' +
    '<span class="rules">actual bid <b>' + (currentBid ?? 'pass') + '</b> (seat ' + entry.bids[side].seat + ')</span></div>' +
    '<div class="sliderrow"><label>NEW BID</label><input type="range" id="wiBid" min="' + entry.cost + '" max="' + entry.ceiling + '" value="' + (bid ?? entry.cost + 1) + '">' +
    '<b>' + (a.pass ? 'PASS' : bid) + '</b><button class="btn" data-act="wi-pass">' + (a.pass ? 'Bid instead' : 'Force pass') + '</button></div>' +
    '<table class="compact"><tr><th></th><th>THIS ORDER</th><th>DUEL TOTAL</th></tr>' +
    '<tr><td>actual</td><td>' + outcome(r.targetBefore) + '</td><td>' + r.original.totals.A + ' – ' + r.original.totals.B + '</td></tr>' +
    '<tr class="now"><td>what-if</td><td>' + outcome(r.targetAfter) + '</td><td><b>' + r.fork.totals.A + ' – ' + r.fork.totals.B + '</b> (' +
    esc(botA.name) + ' ' + sign(r.deltaTotals.A) + ', ' + esc(botB.name) + ' ' + sign(r.deltaTotals.B) + ')</td></tr></table>' +
    '<div class="rules" style="margin-top:6px">The fork replays every later order with the capacity this bid leaves: <b>' + r.changedOrders +
    ' of 60 orders change</b>. Fork hash #' + r.fork.hash + ' — the original log #' + log.hash + ' is untouched.</div></div>' +
    '<div>' + regretCardHtml(log, 60, 'Regret audit — full duel') +
    '<div class="card" style="margin-top:14px"><h3>Biggest regret leaks</h3><table class="compact"><tr><th>BOT · ORDER</th><th>KIND</th><th>BID → OPTIMAL</th><th>REGRET</th></tr>' +
    audit.rows.filter((row) => row.regret > 0).slice(0, 5).map((row) => '<tr><td>' + esc(row.bot) + ' · L' + row.leg + '#' + (row.index + 1) +
      ' (' + row.size + 'u, ceil ' + row.ceiling + ')</td><td>' + row.kind + '</td><td>' + (row.bid ?? 'pass') + ' → ' + row.optimal +
      '</td><td><b>' + row.regret + '</b></td></tr>').join('') + '</table></div></div></div>' +
    densityStripHtml(log, flat) + analyticsChipsHtml(log) +
    '<div class="card" style="margin-top:11px"><h3>Profit distribution — winning orders by profit</h3>' +
    stats.profitBuckets.map((count, i) => '<div class="barrow"><span>' + bucketLabels[i] + '</span><div class="bar"><div style="width:' +
      Math.round(count / maxBucket * 100) + '%"></div></div><b>' + count + '</b></div>').join('') + '</div>';
}

function leaderboardData() {
  if (!leaderboardCache) {
    const lb = runRoundRobinLeaderboard(builtinBots, LEADERBOARD_SEEDS);
    leaderboardCache = { ...lb, elo: eloRatings(builtinBots, lb.duels),
      matrix: headToHeadMatrix(builtinBots, lb.duels), race: scoreRace(builtinBots, lb.duels),
      swiss: runSwissTournament(builtinBots, LEADERBOARD_SEEDS, 3) };
  }
  return leaderboardCache;
}

function leaderboardHtml() {
  const { table, duels, elo, matrix, race, swiss } = leaderboardData();
  const medals = ['🥇', '🥈', '🥉', '4', '5', '6', '7', '8', '9', '10'];
  const short = (bot) => bot.name.replace('Taktik ', 'T').replace('Zufall-fix', 'Zu').slice(0, 4);
  const matrixHtml = '<table class="matrix"><tr><th></th>' + builtinBots.map((b) => '<th>' + esc(short(b)) + '</th>').join('') + '</tr>' +
    builtinBots.map((rowBot) => '<tr><th>' + esc(short(rowBot)) + '</th>' + builtinBots.map((colBot) => {
      if (rowBot.id === colBot.id) return '<td class="diag">·</td>';
      const c = matrix[rowBot.id][colBot.id];
      const cls = c.diff > 0 ? 'pos' : c.diff < 0 ? 'neg' : '';
      return '<td class="' + cls + '" title="' + esc(rowBot.name) + ' vs ' + esc(colBot.name) + ': ' + c.wins + 'W ' + c.draws + 'D ' + c.losses + 'L">' + sign(c.diff) + '</td>';
    }).join('') + '</tr>').join('') + '</table>';
  const top4 = table.slice(0, 4);
  const maxPts = Math.max(...top4.map((r) => r.leaguePoints));
  const colors = ['#22d3ee', '#fbbf24', '#34d399', '#a78bfa'];
  const raceSvg = '<svg viewBox="0 0 520 118" class="race">' + top4.map((row, i) => {
    const series = race[row.bot.id];
    const pts = series.map((v, x) => (x / (series.length - 1) * 500 + 10).toFixed(1) + ',' + (108 - v / maxPts * 96).toFixed(1)).join(' ');
    return '<polyline fill="none" stroke="' + colors[i] + '" stroke-width="2.5" points="' + pts + '"/>';
  }).join('') + '</svg><div class="densitylegend">' + top4.map((row, i) =>
    '<span style="color:' + colors[i] + '">■ ' + esc(row.bot.name) + ' ' + row.leaguePoints + ' pts</span>').join('') + '</div>';
  return '<h2>🏆 Round-robin leaderboard — all ' + builtinBots.length + ' built-in bots, ' + duels.length + ' duels</h2>' +
    '<div class="rules" style="margin-bottom:10px">Every pair duels on seeds <b>' + LEADERBOARD_SEEDS.join(', ') + '</b> (45 pairs × 5 seeds). ' +
    'Each duel plays both seat orders. League <b>3 win · 1 draw · 0 loss</b> · Elo K=24 from 1500 over the same duels · ' +
    'League points reward winning duels, AVG rewards scoring: a low-scoring grinder can top the table while a high-scorer leads AVG/Elo. ' +
    'Swiss 3 rounds champion: <b>' + esc(swiss.champion.bot.name) + '</b> (' + swiss.champion.points + ' pts, ' + swiss.matches.length + ' matches). ' +
    '<button class="btn" data-act="lb-csv">⬇ Leaderboard CSV</button></div>' +
    '<div class="lbgrid"><div class="card"><table class="compact"><tr><th>#</th><th>BOT</th><th>P</th><th>W</th><th>D</th><th>L</th><th>PTS</th><th>AVG</th><th>ELO</th><th>FOR–AGAINST</th></tr>' +
    table.map((row, i) => '<tr' + (i === 0 ? ' class="rank1"' : '') + '><td class="medal">' + medals[i] + '</td><td><b>' + esc(row.bot.name) +
      '</b></td><td>' + row.played + '</td><td>' + row.wins + '</td><td>' + row.draws + '</td><td>' + row.losses +
      '</td><td><b>' + row.leaguePoints + '</b></td><td>' + row.averageScore.toFixed(1) + '</td><td><b>' + Math.round(elo[row.bot.id]) + '</b></td><td>' + row.scoreFor + '–' + row.scoreAgainst + '</td></tr>').join('') +
    '</table></div><div><div class="card"><h3>Head-to-head matrix — score diff, row vs column (5 duels)</h3>' + matrixHtml + '</div>' +
    '<div class="card" style="margin-top:14px"><h3>Score race — cumulative league points, top 4</h3>' + raceSvg + '</div></div></div>' +
    '<div class="foot"><span class="mono">seed ' + esc(state.arena.log.seed) + ' · log #' + state.arena.log.hash + '</span><span>Deterministic: same seed + same two bots = identical log, every time. ' +
    'Write your own with <b>defineBot({ id, name, bid(state) })</b> — Developer tab has the interface, preset editor and JSON/CSV export.</span></div>';
}

function compareHtml() {
  const versionX = findBuiltinBotById(state.compare.versionX);
  const versionY = findBuiltinBotById(state.compare.versionY);
  const preferred = ['sprint', 'marge', 'wache', 'knapp', 'dichte'];
  const opponents = preferred.map(findBuiltinBotById).filter((bot) => bot.id !== versionX.id && bot.id !== versionY.id).slice(0, 3);
  const cacheKey = versionX.id + '>' + versionY.id;
  if (!compareCache || compareCache.key !== cacheKey) {
    compareCache = { key: cacheKey, result: compareBotVersionsOnSameSeeds(versionX, versionY, opponents, COMPARE_SEEDS) };
  }
  const r = compareCache.result;
  if (!bestWhatIfCache || bestWhatIfCache.key !== cacheKey) {
    bestWhatIfCache = { key: cacheKey, result: bestWhatIfForSide(versionY, opponents[opponents.length - 1], COMPARE_SEEDS[COMPARE_SEEDS.length - 1], 'A') };
  }
  const lever = bestWhatIfCache.result.best;
  return '<h2>⇄ Version comparison — same opponents, same seeds, only the bot changes</h2>' +
    '<div class="controls"><label>VERSION X</label><select id="compareX">' + botOptions(state.compare.versionX) + '</select>' +
    '<label>VERSION Y</label><select id="compareY">' + botOptions(state.compare.versionY) + '</select>' +
    '<span class="rules">vs <b>' + opponents.map((o) => esc(o.name)).join(', ') + '</b> · seeds <b>' + COMPARE_SEEDS.join(', ') + '</b> · ' + r.duels + ' duels each</span></div>' +
    '<div class="board" style="grid-template-columns:1fr 1fr 1.3fr">' +
    '<div class="card"><div class="botname" style="color:var(--a)">' + esc(versionX.name) + '</div><div class="score">' + r.totalX + ' <small>pts total</small></div><div class="rules">' + esc(versionX.tagline) + '<br>regret <b>' + r.regretX + '</b> over ' + r.duels + ' duels</div></div>' +
    '<div class="card"><div class="botname" style="color:var(--b)">' + esc(versionY.name) + '</div><div class="score">' + r.totalY + ' <small>pts total</small></div><div class="rules">' + esc(versionY.tagline) + '<br>regret <b>' + r.regretY + '</b> over ' + r.duels + ' duels</div></div>' +
    '<div class="card" style="text-align:center"><div class="orderno">DIFFERENCE (Y − X)</div><div class="diffbig">' + sign(r.diff) + ' pts</div>' +
    '<div class="rules">' + r.changedOrders.length + ' of ' + (r.duels * 60) + ' orders changed result · regret ' + sign(r.regretDiff) +
    ' · identical tasks, so every point is the version, not the draw</div></div></div>' +
    '<div class="lower"><div class="card"><h3>Per opponent (3 seeds each)</h3><table class="compact"><tr><th>OPPONENT</th><th>X SCORE</th><th>Y SCORE</th><th>DIFF</th><th>DUEL WINS X→Y</th></tr>' +
    r.perOpponent.map((row) => '<tr><td><b>' + esc(row.opponent.name) + '</b></td><td>' + row.scoreX + ' (opp ' + row.oppScoreX + ')</td><td>' + row.scoreY +
      ' (opp ' + row.oppScoreY + ')</td><td><b>' + sign(row.diff) + '</b></td><td>' + row.winsX + ' → ' + row.winsY + '</td></tr>').join('') + '</table></div>' +
    '<div class="card"><h3>Orders where the result changed (biggest swings)</h3><table class="compact"><tr><th>VS · SEED · ORDER</th><th>X</th><th>Y</th><th>SWING</th></tr>' +
    r.changedOrders.slice(0, 5).map((c) => '<tr><td>' + esc(c.opponent) + ' · ' + c.seed + ' · L' + c.leg + '#' + (c.index + 1) + ' (' + c.size + 'u, ceil ' + c.ceiling + ')</td>' +
      '<td>' + c.x.result + (c.x.bid === null ? ' (pass)' : ' @' + c.x.bid) + '</td><td>' + c.y.result + (c.y.bid === null ? ' (pass)' : ' @' + c.y.bid) +
      '</td><td><b>' + sign(c.swing) + '</b></td></tr>').join('') + '</table></div></div>' +
    '<div class="foot"><span class="mono">🎚 biggest what-if lever:</span><span>' + esc(versionY.name) + ' vs ' + esc(opponents[opponents.length - 1].name) + ' seed ' + COMPARE_SEEDS[COMPARE_SEEDS.length - 1] +
    ' — change L' + lever.leg + '#' + (lever.index + 1) + ' bid ' + (lever.fromBid ?? 'pass') + ' → ' + lever.toBid + ' and the cascade is worth <b>' + sign(lever.gain) +
    ' pts</b> (' + lever.changedOrders + ' orders change). Try any bid yourself on the Analytics tab.</span></div>';
}

function developerHtml() {
  const log = state.arena.log;
  const p = state.preset;
  return '<h2>&lt;/&gt; Developer page — write a bot, tune a preset, export &amp; import logs</h2>' +
    '<div class="grid2"><div class="card"><h3>The bot interface</h3><pre>' + esc(BOT_INTERFACE_EXAMPLE) + '</pre>' +
    '<div class="rules">A bot sees <b>only</b> the order size, ceiling, its cost (3/unit), its own capacity left, orders left, its seat and one seeded <b>random01</b> draw — never the rival bid, capacity or score. ' +
    'Return a whole-number bid (valid only above cost, ≤ ceiling, with capacity) or <b>null</b> to pass. Add a bot: define it in <b>builtin-bots-and-bot-interface.js</b>, append it to <b>builtinBots</b>, and it joins the Arena, Analytics, leaderboard and comparison automatically. Keep it deterministic: use state.random01, never Math.random.</div></div>' +
    '<div><div class="card"><h3>🎛 Bot preset editor — three knobs, instant test</h3>' +
    '<div class="sliderrow"><label>SHARE</label><input type="range" id="presetShare" min="0.1" max="0.95" step="0.05" value="' + p.share + '"><b>' + p.share.toFixed(2) + '</b><span class="rules">of headroom bid</span></div>' +
    '<div class="sliderrow"><label>MIN /UNIT</label><input type="range" id="presetMin" min="0" max="2.5" step="0.1" value="' + p.minProfitPerUnit + '"><b>' + p.minProfitPerUnit.toFixed(1) + '</b><span class="rules">density gate</span></div>' +
    '<div class="sliderrow"><label>LATE SHARE</label><input type="range" id="presetLate" min="0.1" max="0.95" step="0.05" value="' + p.lateShare + '"><b>' + p.lateShare.toFixed(2) + '</b><span class="rules">last 8 orders</span></div>' +
    '<div class="controls" style="margin:8px 0 0"><button class="btn primary" data-act="preset-test">Test preset vs Taktik v3 (5 seeds)</button>' +
    BOT_PRESETS.map((preset, i) => '<button class="btn" data-act="preset-load-' + i + '">' + esc(preset.name.replace('Preset ', '')) + '</button>').join('') + '</div>' +
    (p.result ? '<div class="rules" style="margin-top:8px">' + p.result + '</div>' : '<div class="rules" style="margin-top:8px">Presets are plain <b>makePresetBot()</b> bots: deterministic, same interface, no code needed.</div>') + '</div>' +
    '<div class="card" style="margin-top:14px"><h3>Duel log — export / import</h3>' +
    '<div class="controls"><button class="btn" data-act="dev-download">⬇ Log JSON</button>' +
    '<button class="btn" data-act="dev-csv">⬇ Log CSV</button>' +
    '<button class="btn" data-act="dev-fill">Show JSON below</button></div>' +
    '<textarea id="devJson" placeholder="Paste a botarena-duel-log/v1 JSON here, then Import. Current duel: seed ' + esc(log.seed) + ', hash #' + log.hash + '"></textarea>' +
    '<div class="controls" style="margin-top:10px"><button class="btn primary" data-act="dev-import">Import into Replay</button>' +
    (state.devNote ? '<span class="' + (state.devNote.startsWith('✓') ? 'ok' : 'err') + '">' + esc(state.devNote) + '</span>' : '') + '</div>' +
    '<div class="rules">Import re-hashes the log and checks it against the stored hash before opening it in Replay, so a tampered or truncated log is caught. ' +
    'Same seed + same two bots always reproduce the identical log — that is the determinism contract.</div></div></div></div>' +
    '<div style="margin-top:14px">' + RULES_CARD + '</div>';
}

function render() {
  const log = state.screen === 'replay' ? state.replay.log : state.arena.log;
  const body = state.screen === 'arena' ? arenaHtml()
    : state.screen === 'replay' ? replayHtml()
    : state.screen === 'analytics' ? analyticsHtml()
    : state.screen === 'leaderboard' ? leaderboardHtml()
    : state.screen === 'compare' ? compareHtml() : developerHtml();
  document.getElementById('app').innerHTML = headerHtml(log) + body;
  const range = document.getElementById('replayRange');
  if (range) range.addEventListener('input', () => { state.replay.step = Number(range.value); render(); });
  const wiFlat = document.getElementById('wiFlat');
  if (wiFlat) wiFlat.addEventListener('change', () => { state.analytics.flat = Number(wiFlat.value); state.analytics.bid = null; state.analytics.pass = false; render(); });
  const wiBid = document.getElementById('wiBid');
  if (wiBid) wiBid.addEventListener('change', () => { state.analytics.bid = Number(wiBid.value); state.analytics.pass = false; render(); });
  const presetShare = document.getElementById('presetShare');
  if (presetShare) presetShare.addEventListener('change', () => { state.preset.share = Number(presetShare.value); render(); });
  const presetMin = document.getElementById('presetMin');
  if (presetMin) presetMin.addEventListener('change', () => { state.preset.minProfitPerUnit = Number(presetMin.value); render(); });
  const presetLate = document.getElementById('presetLate');
  if (presetLate) presetLate.addEventListener('change', () => { state.preset.lateShare = Number(presetLate.value); render(); });
}

function stopPlaying() {
  state.arena.playing = false;
  if (state.arena.timer) clearInterval(state.arena.timer);
  state.arena.timer = null;
}
function newArenaDuel() {
  stopPlaying();
  state.arena.botA = document.getElementById('arenaA').value;
  state.arena.botB = document.getElementById('arenaB').value;
  state.arena.seed = document.getElementById('arenaSeed').value.trim() || '42';
  state.arena.log = runSealedBidDuel(findBuiltinBotById(state.arena.botA), findBuiltinBotById(state.arena.botB), state.arena.seed);
  state.arena.step = 0;
}

document.addEventListener('click', (event) => {
  const screenButton = event.target.closest('[data-screen]');
  if (screenButton) { stopPlaying(); state.screen = screenButton.dataset.screen; render(); return; }
  const jump = event.target.closest('[data-jump]');
  if (jump) {
    if (state.screen === 'replay') state.replay.step = Number(jump.dataset.jump);
    else { stopPlaying(); state.arena.step = Number(jump.dataset.jump); }
    render(); return;
  }
  const button = event.target.closest('[data-act]');
  if (!button) return;
  const act = button.dataset.act;
  if (act === 'arena-new') newArenaDuel();
  else if (act === 'arena-start') { stopPlaying(); state.arena.step = 0; }
  else if (act === 'arena-back') { stopPlaying(); state.arena.step = Math.max(0, state.arena.step - 1); }
  else if (act === 'arena-fwd') { stopPlaying(); state.arena.step = Math.min(60, state.arena.step + 1); }
  else if (act === 'arena-end') { stopPlaying(); state.arena.step = 60; }
  else if (act === 'arena-play') {
    if (state.arena.playing) stopPlaying();
    else {
      if (state.arena.step >= 60) state.arena.step = 0;
      state.arena.playing = true;
      state.arena.timer = setInterval(() => {
        state.arena.step = Math.min(60, state.arena.step + 1);
        if (state.arena.step >= 60) stopPlaying();
        render();
      }, 850);
    }
  }
  else if (act === 'replay-open') {
    state.replay.botA = document.getElementById('replayA').value;
    state.replay.botB = document.getElementById('replayB').value;
    state.replay.seed = document.getElementById('replaySeed').value.trim() || '42';
    state.replay.log = runSealedBidDuel(findBuiltinBotById(state.replay.botA), findBuiltinBotById(state.replay.botB), state.replay.seed);
    state.replay.step = 1; state.replay.verifyNote = '';
  }
  else if (act === 'replay-start') state.replay.step = 1;
  else if (act === 'replay-back') state.replay.step = Math.max(1, state.replay.step - 1);
  else if (act === 'replay-fwd' || act === 'replay-play') state.replay.step = Math.min(60, state.replay.step + 1);
  else if (act === 'replay-end') state.replay.step = 60;
  else if (act === 'replay-verify') {
    const check = verifyDuelLogDeterminism(state.replay.log, findBuiltinBotById(state.replay.log.bots.A.id), findBuiltinBotById(state.replay.log.bots.B.id));
    state.replay.verifyNote = check.identical ? '✓ re-run identical: #' + check.rerunHash : '✗ MISMATCH #' + check.rerunHash;
  }
  else if (act === 'replay-export' || act === 'dev-download') downloadDuelLogJsonFile(state.screen === 'replay' ? state.replay.log : state.arena.log);
  else if (act === 'replay-csv') downloadTextFile('botarena-duel-seed-' + state.replay.log.seed + '.csv', duelLogToCsv(state.replay.log), 'text/csv');
  else if (act === 'dev-csv') downloadTextFile('botarena-duel-seed-' + state.arena.log.seed + '.csv', duelLogToCsv(state.arena.log), 'text/csv');
  else if (act === 'lb-csv') { const d = leaderboardData(); downloadTextFile('botarena-leaderboard.csv', leaderboardToCsv(d.table, d.elo), 'text/csv'); }
  else if (act === 'an-open') {
    state.analytics.botA = document.getElementById('anA').value;
    state.analytics.botB = document.getElementById('anB').value;
    state.analytics.seed = document.getElementById('anSeed').value.trim() || '42';
    state.analytics.bid = null; state.analytics.pass = false;
  }
  else if (act === 'an-csv') {
    const log = runSealedBidDuel(findBuiltinBotById(state.analytics.botA), findBuiltinBotById(state.analytics.botB), state.analytics.seed);
    downloadTextFile('botarena-duel-seed-' + log.seed + '.csv', duelLogToCsv(log), 'text/csv');
  }
  else if (act === 'wi-side-a') { state.analytics.side = 'A'; state.analytics.bid = null; }
  else if (act === 'wi-side-b') { state.analytics.side = 'B'; state.analytics.bid = null; }
  else if (act === 'wi-pass') state.analytics.pass = !state.analytics.pass;
  else if (act.startsWith('preset-load-')) {
    const preset = BOT_PRESETS[Number(act.slice(-1))];
    state.preset = { share: preset.share, minProfitPerUnit: preset.minProfitPerUnit, lateShare: preset.lateShare, result: '' };
  }
  else if (act === 'preset-test') {
    const presetBot = makePresetBot({ id: 'preset-custom', name: 'Your preset', share: state.preset.share,
      minProfitPerUnit: state.preset.minProfitPerUnit, lateShare: state.preset.lateShare });
    const champion = findBuiltinBotById('taktik-v3');
    let presetTotal = 0, championTotal = 0, wins = 0;
    for (const seed of LEADERBOARD_SEEDS) {
      const log = runSealedBidDuel(presetBot, champion, seed);
      presetTotal += log.totals.A; championTotal += log.totals.B;
      if (log.winnerSide === 'A') wins++;
    }
    state.preset.result = 'Your preset <b>' + presetTotal + '</b> vs Taktik v3 <b>' + championTotal + '</b> over 5 seeds (' +
      wins + '/5 duel wins, avg ' + (presetTotal / 5).toFixed(1) + ' pts/duel). ' +
      (presetTotal > championTotal ? 'It beats the champion — ship it as a built-in.' : 'Tune the knobs and test again; the regret audit shows where points leak.');
  }
  else if (act === 'dev-fill') { document.getElementById('devJson').value = exportDuelLogAsJson(state.arena.log); return; }
  else if (act === 'dev-import') {
    try {
      const { log, hashMatches, recomputedHash } = importDuelLogFromJson(document.getElementById('devJson').value);
      if (!hashMatches) { state.devNote = '✗ hash mismatch: stored #' + log.hash + ', recomputed #' + recomputedHash; }
      else {
        state.replay.log = log; state.replay.botA = log.bots.A.id; state.replay.botB = log.bots.B.id;
        state.replay.seed = log.seed; state.replay.step = 1;
        state.devNote = '✓ imported seed ' + log.seed + ' #' + log.hash + ' — open the Replay tab';
      }
    } catch (error) { state.devNote = '✗ ' + error.message; }
  }
  render();
});
document.addEventListener('change', (event) => {
  if (event.target.id === 'compareX') { state.compare.versionX = event.target.value; render(); }
  if (event.target.id === 'compareY') { state.compare.versionY = event.target.value; render(); }
});

render();
