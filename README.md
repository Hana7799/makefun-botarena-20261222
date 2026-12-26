# BOTARENA — ORACLE DP vs SCALPER SHADOW PRICE, SHA-256 REPLAYS, REGRET AUDIT

[![make.fun bounty](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Hana7799/makefun-botarena-20261222/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Hana7799/makefun-botarena-20261222/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A replayable duel arena for autonomous bots. Two bot strategies bid blind on
delivery orders; you watch the duel order by order with live telemetry (score,
capacity and the exact DP shadow price of capacity), replay a loss from its
seed under a SHA-256 replay hash, audit exactly where each bot leaked points
(regret audit), change one bid and watch the cascade re-simulate (what-if
simulator), and compare two versions of your own bot on identical tasks. The
champion, **Oracle DP**, plans by exact dynamic programming over capacity ×
orders left against a tape-adapted rival model; **Scalper** reads the revealed
tape, prices a shadow bid for the rival and undercuts it on rich orders only.

**12 built-in bots · 30 orders × 2 legs (seats swapped) · 24 capacity a leg ·
330-duel round-robin league with 12×12 matrix, Elo, score race, Swiss and
tribunal profile cards · 6 screens · 0 network requests.**

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Node 22.18 or later, no build step, no dependencies. The app is plain static
files under `game/` and makes no network request; it also opens from any
static file server. `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`
writes the hand-in bundle (`game/`, `screenshots/`, `dossier.json`).

## The sealed-bid rules

- A duel is exactly **30 delivery orders**, each needing **1–5 capacity
  units** with a price ceiling of **8–28 points**.
- Each bot starts each leg with **24 capacity units**.
- On every order both bots see the order size, the ceiling and their own
  remaining capacity, and each submits one hidden whole-number bid, or passes.
- A bid is valid only **above the bot's cost (3 points per unit)**, **not
  above the ceiling**, and with **enough capacity left**.
- The **lowest valid bid wins**; on equal bids the fixed **seat-1 priority**
  decides (shown on screen). An order with no valid bid goes to **nobody**.
- The winner spends the capacity and earns **its bid minus its cost**.
- The same 30 orders are played again in leg 2 with the **seats swapped**,
  capacity reset to 24. The higher total score wins; equal totals are a draw.

## Screens

1. **Arena / live duel** — pick bot A, bot B and a seed; play, pause, step
   through all 60 orders with both bids, the winner, capacity left, running
   score, a value-density strip ((ceiling − cost) ÷ size for all 30 orders),
   live SVG telemetry (score / capacity / DP shadow price per revealed order,
   plus Scalper's tape shadow price for the next order) and a live regret
   audit of the revealed orders.
2. **Replay** — open any finished duel from its seed and step through every
   order, with why each order was won or lost, the seed, the duel-log hash
   and the full SHA-256 replay hash in large type, turning-point analysis
   (biggest margin swing, lead changes, deepest hole overcome), capacity
   efficiency, the full-duel regret audit, and JSON/CSV log export.
   Re-run & verify recomputes both hashes.
3. **Analytics** — the regret audit (underpriced vs missed, per order and in
   total, biggest leaks first) plus a what-if bid simulator: change one bid
   or force a pass and the rest of the duel re-simulates with the capacity
   that change leaves, so you see the cascade, the new totals and a fork
   hash. Turning points, capacity efficiency (profit per unit, utilisation,
   waste), a hindsight oracle bound (exact knapsack, analytics only), profit
   distribution and CSV export included.
4. **Leaderboard** — round-robin of all twelve built-in bots on five seeds
   (66 pairs × 5 = 330 duels, 55 played each, both seat orders), with
   wins/draws/losses, league points (3 per win, 1 per draw), average score,
   Elo ratings, capacity efficiency, a 12×12 head-to-head score-diff matrix,
   a cumulative score race, a 3-round Swiss tournament, tribunal profile
   cards (style, record vs the field, best/worst matchup, efficiency) and
   CSV export.
5. **Version comparison** — run version X and version Y against the same
   three strongest field opponents on the same three seeds; see the score
   and margin difference, duel wins, regret and capacity-efficiency
   differences, an app version diff (v1 → v2 → v3: bots, league duels,
   screens, measured champion, what changed), the orders where the result
   changed (biggest swings first) and the single biggest what-if lever.
6. **Developer page** — the bot interface, a three-knob preset editor
   (share / density gate / late share) with an instant test against the
   Oracle DP champion, plus JSON/CSV export and import of a full duel log
   (import re-hashes the log, short hash and SHA-256, and rejects a
   mismatch).

## Determinism

The same seed and the same two bots always produce exactly the same duel
log. The seed and a short hash of the log are shown in the header and arena
footer; the replay screen shows both in large type plus the full SHA-256 of
the canonical log (plain synchronous JS, verified against Node's crypto in
the playtest; a tampered log changes both hashes). Bots get one seeded
`random01` draw per order from the engine, so even Zufall-fix replays
bit-for-bit; no bot may use `Math.random`. Logs from v1/v2 keep their exact
hashes in v3 (regression-checked: Marge vs Taktik v1 seed 106 is still
`#08d257c5cb06`).

## The bot interface

A bot is a plain object made by `defineBot()` in
`game/src/builtin-bots-and-bot-interface.js`:

```js
import { defineBot } from './builtin-bots-and-bot-interface.js';

export const myBot = defineBot({
  id: 'my-bot', name: 'MyBot', tagline: 'bids cost + 2',
  bid(state) {
    // state: orderSize, ceiling, cost (3/unit), capacityLeft,
    //        ordersLeft, orderIndex, leg, seat, random01,
    //        history (revealed tape of past orders only)
    if (state.capacityLeft < state.orderSize) return null; // pass
    const bid = state.cost + 2;
    return bid <= state.ceiling ? bid : null;
  },
});
```

The state holds only what a bot may see — never the rival's current bid or
future orders. `history` is the revealed tape: past orders with both bids,
after reveal (that is what Scalper reads, and what Oracle DP adapts its rival
model from). Return a whole-number bid or `null` to pass.

## How to add a bot

1. Define it with `defineBot()` in
   `game/src/builtin-bots-and-bot-interface.js` (keep it deterministic:
   use `state.random01`, never `Math.random`).
2. Append it to the exported `builtinBots` array.
3. It now appears in the Arena and Replay pickers, the round-robin
   leaderboard and the version comparison automatically.

## Built-in bots

- **Sprint** — bids low (~30% of headroom) to win volume, skips bulky
  low-margin orders.
- **Marge** — holds out for ~60% of the headroom.
- **Taktik v1** — adapts its share of headroom to capacity left vs orders left.
- **Taktik v2** — v1 plus profit-per-unit pricing and late-capacity guard.
- **Zufall-fix** — seeded pseudo-random bids; same seed, same bids.
- **Wache** — only bids when profit per unit clears 1.5.
- **Taktik v3** — v2 plus a strict 1.6/unit value-density gate, tuned by a
  measured grid search against the whole field and checked on held-out
  seeds (161.7 pts/duel held-out vs Taktik v2's 130.6, 96 duels each).
- **Knapp** — undercutter at ~30% of headroom, density-gated at 1.0/unit.
- **Dichte** — value-density hunter: only orders clearing 2.0 profit/unit.
- **Spaet** — hoards capacity early, spends it all in the last 8 orders.
- **Oracle DP** — exact dynamic programming over (orders left × capacity
  left) against a rival model measured from the field (valid-bid rate by
  density band, bid share ~ Normal(0.55, 0.25) adapted from the revealed
  tape), valuing margin (own profit − 0.7 × rival profit, so denial counts).
  It never sees the rival bid or future orders; the hindsight oracle bound
  on the Analytics screen is a separate, analytics-only upper bound.
- **Scalper** — reads the revealed tape: shadow price = 95th percentile of
  the rival's revealed bid shares (shrunk to a prior, priced up when the
  rival often passes), undercut on rich-density orders only (≥2.0/unit),
  so capacity survives for orders worth scalping.

Measured (grid-tuned on 12 seeds × the 10-bot v2 field, validated on 12
held-out seeds × the same field, 120 duels each): Oracle DP held-out
**176.0 pts/duel, margin +98.1, 119/120 duel wins**; Scalper **170.3,
+21.5, 74/120**; Taktik v3 **166.3, +14.5, 61/120**. On the 330-duel league
Oracle DP is champion with **165 pts, 55-0-0, avg 188.0, Elo 1833** and
wins the Swiss tournament; Scalper is 7th (87 pts, avg 162.5). Taktik v3 →
Oracle DP against the strongest field opponents (Scalper, Dichte, Spaet;
3 seeds each) is 1717 → 1847 pts, margin −60 → +818, duel wins 4 → 9 of 9,
regret −320, efficiency 4.01 → 4.42 pts/unit. The DP table is verified
against brute-force recursion on small cases in the playtest
(101,911 checks).

## Source layout

- `game/src/duel-engine-sealed-bid-rules.js` — order generation, bid
  validity, sealed-bid resolution, the duel runner, log hashing.
- `game/src/builtin-bots-and-bot-interface.js` — `defineBot()`, the twelve
  reference bots (incl. the Oracle DP value table + capacity shadow price
  and Scalper's tape shadow price) and the preset factory.
- `game/src/leaderboard-and-version-comparison.js` — round-robin league
  and same-seed version comparison (regret, margin and capacity-efficiency
  totals).
- `game/src/regret-audit-what-if-and-analytics.js` — hindsight regret
  audit, what-if bid fork with capacity cascade, value-density strip, duel
  analytics, head-to-head matrix, Elo, score race, Swiss tournament.
- `game/src/telemetry-turning-point-sha256-replay.js` — live telemetry
  series, turning-point analysis, capacity efficiency, hindsight oracle
  bound, tribunal profile cards and the SHA-256 replay hash.
- `game/src/duel-log-export-import.js` — JSON/CSV export, JSON import
  (short-hash + SHA-256 check) and the determinism check.
- `game/src/botarena-app-screens.js` — the six screens, all driven by the
  engine above.

Original work, no third-party libraries. MIT licensed; see `LICENSE`.
