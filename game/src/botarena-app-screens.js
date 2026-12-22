// BotArena screens: Arena (live duel), Replay, Leaderboard, Version comparison
// and the Developer page. Every screen is driven by the real duel engine in
// duel-engine-sealed-bid-rules.js; nothing here hard-codes a result.

import { DUEL_RULES, runSealedBidDuel } from './duel-engine-sealed-bid-rules.js';
import { BOT_INTERFACE_EXAMPLE, builtinBots, findBuiltinBotById } from './builtin-bots-and-bot-interface.js';
import { compareBotVersionsOnSameSeeds, runRoundRobinLeaderboard } from './leaderboard-and-version-comparison.js';
import { downloadDuelLogJsonFile, exportDuelLogAsJson, importDuelLogFromJson, verifyDuelLogDeterminism } from './duel-log-export-import.js';

const LEADERBOARD_SEEDS = ['11', '42', '137', '2026', '777'];
const COMPARE_SEEDS = ['42', '137', '2026'];
const query = new URLSearchParams(location.search);

const state = {
  screen: query.get('shot') || 'arena',
  arena: { botA: query.get('a') || 'marge', botB: query.get('b') || 'taktik-v1', seed: query.get('seed') || '106', step: Number(query.get('step') || 0), playing: false, timer: null },
  replay: { botA: query.get('a') || 'marge', botB: query.get('b') || 'taktik-v1', seed: query.get('seed') || '106', step: Number(query.get('rstep') || 39), verifyNote: '', importedLog: null },
  compare: { versionX: 'taktik-v1', versionY: 'taktik-v2' },
  devNote: '',
};
state.arena.log = runSealedBidDuel(findBuiltinBotById(state.arena.botA), findBuiltinBotById(state.arena.botB), state.arena.seed);
state.replay.log = runSealedBidDuel(findBuiltinBotById(state.replay.botA), findBuiltinBotById(state.replay.botB), state.replay.seed);
let leaderboardCache = null, compareCache = null;

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const allEntries = (log) => [...log.legs[0].entries, ...log.legs[1].entries];
const botOptions = (selected) => builtinBots.map((bot) =>
  '<option value="' + bot.id + '"' + (bot.id === selected ? ' selected' : '') + '>' + esc(bot.name) + '</option>').join('');

function headerHtml(log) {
  const tabs = [['arena', '⚔ Arena'], ['replay', '⏪ Replay'], ['leaderboard', '🏆 Leaderboard'], ['compare', '⇄ Version compare'], ['developer', '</> Developer']];
  return '<header><div><div class="logo">BOT<span class="arena">ARENA</span></div>' +
    '<div class="tag">Sealed-bid duels for autonomous bots · 30 orders × 2 legs, seats swapped · lowest valid bid wins</div></div>' +
    '<div class="seedpill"><small>SEED · DUEL-LOG HASH</small>' + esc(log.seed) + ' · #' + log.hash + '</div></header>' +
    '<nav>' + tabs.map(([id, label]) => '<button data-screen="' + id + '" class="' + (state.screen === id ? 'on' : '') + '">' + label + '</button>').join('') + '</nav>';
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
  return '<div class="card ordercard"><div class="orderno">LEG ' + entry.leg + ' OF 2 · ORDER ' + (entry.index + 1) + ' / 30</div>' +
    '<div class="orderbig">Delivery order #' + (entry.index + 1) + '</div><div class="units">' + units + '</div>' +
    '<div class="orderfacts"><span class="fact">size <b>' + entry.size + '</b> units</span>' +
    '<span class="fact">ceiling <b>' + entry.ceiling + '</b> pts</span>' +
    '<span class="fact">cost <b>' + entry.cost + '</b> (3×' + entry.size + ')</span></div>' +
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
      const label = flat >= step ? '' : entry.winnerSide ? entry.profit : '—'; // future orders stay sealed
      return '<div class="cell ' + cls + (flat >= step ? ' future' : '') + (flat === step - 1 ? ' now' : '') +
        '" data-jump="' + (flat + 1) + '" title="Leg ' + entry.leg + ' order ' + (entry.index + 1) + ': ' + esc(entry.why) + '">' + label + '</div>';
    }).join('') + '</div></div>').join('') + '</div>';
}

function logTableHtml(log, step, limit) {
  const entries = allEntries(log).slice(0, step);
  const shown = limit ? entries.slice(-limit) : entries;
  return '<table><tr><th>LEG·#</th><th>SIZE</th><th>CEIL</th><th>' + esc(log.bots.A.name).toUpperCase() + ' BID</th><th>' +
    esc(log.bots.B.name).toUpperCase() + ' BID</th><th>WINNER</th><th>WHY</th></tr>' +
    shown.map((entry) => '<tr' + (entry.leg * 30 + entry.index - 29 === step ? ' class="now"' : '') + '><td>L' + entry.leg + '·' + (entry.index + 1) +
      '</td><td>' + entry.size + '</td><td>' + entry.ceiling + '</td><td>' + (entry.bids.A.bid ?? 'pass') +
      '</td><td>' + (entry.bids.B.bid ?? 'pass') + '</td><td>' +
      (entry.winnerSide ? '<span class="dot' + entry.winnerSide + '">' + esc(log.bots[entry.winnerSide].name) + ' +' + entry.profit + '</span>' : '<span class="dotN">nobody</span>') +
      '</td><td>' + esc(entry.why) + '</td></tr>').join('') + '</table>';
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
    stripsHtml(log, step) +
    '<div class="lower"><div class="card"><h3>📜 Duel log — latest orders</h3>' +
    (step ? logTableHtml(log, step, 6) : '<div class="rules">Press ▶ Play or Step ▶: bids stay sealed until both are in, then reveal together.</div>') +
    '</div>' + RULES_CARD + '</div>' +
    '<div class="foot"><span class="mono">seed ' + esc(log.seed) + ' · log #' + log.hash + '</span><span>' + verdict + '</span></div>';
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
    '<button class="btn" data-act="replay-export">⬇ Export log JSON</button>' +
    (state.replay.verifyNote ? '<span class="ok">' + esc(state.replay.verifyNote) + '</span>' : '') + '</div>' +
    '<div class="controls">' + transportHtml('replay', step, false) +
    '<input type="range" id="replayRange" min="1" max="60" value="' + step + '"></div>' +
    '<div class="board">' + botCardHtml(log, 'A', entry, true) + orderCardHtml(log, entry, true) + botCardHtml(log, 'B', entry, true) + '</div>' +
    stripsHtml(log, step) +
    '<div class="card" style="margin-top:14px"><h3>📜 Every order — why it was won or lost</h3><div class="scrollbox">' +
    logTableHtml(log, 60, 0) + '</div></div>';
}

function leaderboardHtml() {
  if (!leaderboardCache) leaderboardCache = runRoundRobinLeaderboard(builtinBots, LEADERBOARD_SEEDS);
  const { table, duels } = leaderboardCache;
  const medals = ['🥇', '🥈', '🥉', '4', '5', '6'];
  return '<h2>🏆 Round-robin leaderboard — all ' + builtinBots.length + ' built-in bots</h2>' +
    '<div class="rules" style="margin-bottom:10px">Every pair duels on seeds <b>' + LEADERBOARD_SEEDS.join(', ') + '</b> (' + duels.length +
    ' duels). Each duel plays both seat orders: 30 orders, then the same 30 with seats swapped, 24 capacity each leg. League points: <b>3 win · 1 draw · 0 loss</b>.</div>' +
    '<div class="card"><table><tr><th>#</th><th>BOT</th><th>STYLE</th><th>P</th><th>W</th><th>D</th><th>L</th><th>LEAGUE PTS</th><th>AVG SCORE</th><th>FOR – AGAINST</th></tr>' +
    table.map((row, i) => '<tr' + (i === 0 ? ' class="rank1"' : '') + '><td class="medal">' + medals[i] + '</td><td><b>' + esc(row.bot.name) +
      '</b></td><td>' + esc(row.bot.tagline) + '</td><td>' + row.played + '</td><td>' + row.wins + '</td><td>' + row.draws + '</td><td>' + row.losses +
      '</td><td><b>' + row.leaguePoints + '</b></td><td>' + row.averageScore.toFixed(1) + '</td><td>' + row.scoreFor + ' – ' + row.scoreAgainst + '</td></tr>').join('') +
    '</table></div>' +
    '<div class="lower"><div class="card"><h3>How to read it</h3><div class="rules">Average score is points per duel across both legs. ' +
    'A bot can top the table on league points while another scores more per duel — volume (Sprint) vs margin (Marge) is exactly the trade-off the arena is built to expose. ' +
    'Re-run any pairing from the Arena tab with the same seed and you get the identical log hash.</div></div>' + RULES_CARD + '</div>' +
     '<div class="foot"><span class="mono">seed ' + esc(state.arena.log.seed) + ' · log #' + state.arena.log.hash + '</span><span>Deterministic: same seed + same two bots = identical log, every time. ' +
    'Write your own with <b>defineBot({ id, name, bid(state) })</b> — Developer tab has the interface and JSON log export/import.</span></div>';
}

function compareHtml() {
  const versionX = findBuiltinBotById(state.compare.versionX);
  const versionY = findBuiltinBotById(state.compare.versionY);
  const opponents = builtinBots.filter((bot) => bot.id !== versionX.id && bot.id !== versionY.id).slice(0, 3);
  const cacheKey = versionX.id + '>' + versionY.id;
  if (!compareCache || compareCache.key !== cacheKey) {
    compareCache = { key: cacheKey, result: compareBotVersionsOnSameSeeds(versionX, versionY, opponents, COMPARE_SEEDS) };
  }
  const r = compareCache.result;
  const sign = (n) => (n > 0 ? '+' + n : String(n));
  return '<h2>⇄ Version comparison — same opponents, same seeds, only the bot changes</h2>' +
    '<div class="controls"><label>VERSION X</label><select id="compareX">' + botOptions(state.compare.versionX) + '</select>' +
    '<label>VERSION Y</label><select id="compareY">' + botOptions(state.compare.versionY) + '</select>' +
    '<span class="rules">vs <b>' + opponents.map((o) => esc(o.name)).join(', ') + '</b> · seeds <b>' + COMPARE_SEEDS.join(', ') + '</b> · ' + r.duels + ' duels each</span></div>' +
    '<div class="board" style="grid-template-columns:1fr 1fr 1.3fr">' +
    '<div class="card"><div class="botname" style="color:var(--a)">' + esc(versionX.name) + '</div><div class="score">' + r.totalX + ' <small>pts total</small></div><div class="rules">' + esc(versionX.tagline) + '</div></div>' +
    '<div class="card"><div class="botname" style="color:var(--b)">' + esc(versionY.name) + '</div><div class="score">' + r.totalY + ' <small>pts total</small></div><div class="rules">' + esc(versionY.tagline) + '</div></div>' +
    '<div class="card" style="text-align:center"><div class="orderno">DIFFERENCE (Y − X)</div><div class="diffbig">' + sign(r.diff) + ' pts</div>' +
    '<div class="rules">' + r.changedOrders.length + ' of ' + (r.duels * 60) + ' orders changed result · identical tasks, so every point is the version, not the draw</div></div></div>' +
    '<div class="foot"><span class="mono">&lt;/&gt; bot interface:</span><span><b>defineBot({ id, name, bid(state) })</b> — state: orderSize, ceiling, cost, capacityLeft, ordersLeft, seat, random01 → return a whole-number bid or null to pass. Full guide + JSON log export/import on the Developer tab.</span></div>' +
    '<div class="lower"><div class="card"><h3>Per opponent (3 seeds each)</h3><table><tr><th>OPPONENT</th><th>X SCORE</th><th>Y SCORE</th><th>DIFF</th><th>DUEL WINS X→Y</th></tr>' +
    r.perOpponent.map((row) => '<tr><td><b>' + esc(row.opponent.name) + '</b></td><td>' + row.scoreX + ' (opp ' + row.oppScoreX + ')</td><td>' + row.scoreY +
      ' (opp ' + row.oppScoreY + ')</td><td><b>' + sign(row.diff) + '</b></td><td>' + row.winsX + ' → ' + row.winsY + '</td></tr>').join('') + '</table></div>' +
    '<div class="card"><h3>Orders where the result changed (biggest swings)</h3><table><tr><th>VS · SEED · ORDER</th><th>X</th><th>Y</th><th>SWING</th></tr>' +
    r.changedOrders.slice(0, 5).map((c) => '<tr><td>' + esc(c.opponent) + ' · ' + c.seed + ' · L' + c.leg + '#' + (c.index + 1) + ' (' + c.size + 'u, ceil ' + c.ceiling + ')</td>' +
      '<td>' + c.x.result + (c.x.bid === null ? ' (pass)' : ' @' + c.x.bid) + '</td><td>' + c.y.result + (c.y.bid === null ? ' (pass)' : ' @' + c.y.bid) +
      '</td><td><b>' + sign(c.swing) + '</b></td></tr>').join('') + '</table></div></div>';
}

function developerHtml() {
  const log = state.arena.log;
  return '<h2>&lt;/&gt; Developer page — write a bot, export &amp; import duel logs</h2>' +
    '<div class="grid2"><div class="card"><h3>The bot interface</h3><pre>' + esc(BOT_INTERFACE_EXAMPLE) + '</pre>' +
    '<div class="rules">A bot sees <b>only</b> the order size, ceiling, its cost (3/unit), its own capacity left, orders left, its seat and one seeded <b>random01</b> draw — never the rival bid, capacity or score. ' +
    'Return a whole-number bid (valid only above cost, ≤ ceiling, with capacity) or <b>null</b> to pass. Add a bot: define it in <b>builtin-bots-and-bot-interface.js</b>, append it to <b>builtinBots</b>, and it joins the Arena, leaderboard and comparison automatically. Keep it deterministic: use state.random01, never Math.random.</div></div>' +
    '<div class="card"><h3>Duel log JSON — export / import</h3>' +
    '<div class="controls"><button class="btn" data-act="dev-download">⬇ Download current duel log</button>' +
    '<button class="btn" data-act="dev-fill">Show JSON below</button></div>' +
    '<textarea id="devJson" placeholder="Paste a botarena-duel-log/v1 JSON here, then Import. Current duel: seed ' + esc(log.seed) + ', hash #' + log.hash + '"></textarea>' +
    '<div class="controls" style="margin-top:10px"><button class="btn primary" data-act="dev-import">Import into Replay</button>' +
    (state.devNote ? '<span class="' + (state.devNote.startsWith('✓') ? 'ok' : 'err') + '">' + esc(state.devNote) + '</span>' : '') + '</div>' +
    '<div class="rules">Import re-hashes the log and checks it against the stored hash before opening it in Replay, so a tampered or truncated log is caught. ' +
    'Same seed + same two bots always reproduce the identical log — that is the determinism contract.</div></div></div>' +
    '<div style="margin-top:14px">' + RULES_CARD + '</div>';
}

function render() {
  const log = state.screen === 'replay' ? state.replay.log : state.arena.log;
  const body = state.screen === 'arena' ? arenaHtml()
    : state.screen === 'replay' ? replayHtml()
    : state.screen === 'leaderboard' ? leaderboardHtml()
    : state.screen === 'compare' ? compareHtml() : developerHtml();
  document.getElementById('app').innerHTML = headerHtml(log) + body;
  const range = document.getElementById('replayRange');
  if (range) range.addEventListener('input', () => { state.replay.step = Number(range.value); render(); });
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
  else if (act.startsWith('compare')) return;
  render();
});
document.addEventListener('change', (event) => {
  if (event.target.id === 'compareX') { state.compare.versionX = event.target.value; render(); }
  if (event.target.id === 'compareY') { state.compare.versionY = event.target.value; render(); }
});

render();
