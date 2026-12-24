# BOTARENA — SEALED BIDS, OPEN REPLAYS, REGRET AUDIT

[![make.fun bounty](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Hana7799/makefun-botarena-20261222/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Hana7799/makefun-botarena-20261222/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A replayable duel arena for autonomous bots. Two bot strategies bid blind on
delivery orders; you watch the duel order by order, replay a loss from its
seed, audit exactly where each bot leaked points (regret audit), change one
bid and watch the cascade re-simulate (what-if simulator), and compare two
versions of your own bot on identical tasks.

**10 built-in bots · 30 orders × 2 legs (seats swapped) · 24 capacity a leg ·
225-duel round-robin league with head-to-head matrix, Elo and score race ·
6 screens · 0 network requests.**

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
   score, a value-density strip ((ceiling − cost) ÷ size for all 30 orders)
   and a live regret audit of the revealed orders.
2. **Replay** — open any finished duel from its seed and step through every
   order, with why each order was won or lost, the seed and the duel-log
   hash in large type, duel analytics (seat wins, ties, nobody orders,
   capacity used), the full-duel regret audit, and JSON/CSV log export.
3. **Analytics** — the regret audit (underpriced vs missed, per order and in
   total, biggest leaks first) plus a what-if bid simulator: change one bid
   or force a pass and the rest of the duel re-simulates with the capacity
   that change leaves, so you see the cascade, the new totals and a fork
   hash. Profit distribution and CSV export included.
4. **Leaderboard** — round-robin of all ten built-in bots on five seeds
   (45 pairs × 5 = 225 duels, each playing both seat orders), with
   wins/draws/losses, league points (3 per win, 1 per draw), average score,
   Elo ratings, a head-to-head score-diff matrix, a cumulative score race,
   a 3-round Swiss tournament and CSV export.
5. **Version comparison** — run version X and version Y against the same
   three opponents on the same three seeds; see the total difference, the
   regret difference, the orders where the result changed (biggest swings
   first) and the single biggest what-if lever in a sample duel.
6. **Developer page** — the bot interface, a three-knob preset editor
   (share / density gate / late share) with an instant test against the
   champion, plus JSON/CSV export and import of a full duel log (import
   re-hashes the log and rejects a mismatch).

## Determinism

The same seed and the same two bots always produce exactly the same duel
log. The seed and a short hash of the log are shown in the header, on the
arena footer and in large type on the replay screen. Bots get one seeded
`random01` draw per order from the engine, so even Zufall-fix replays
bit-for-bit; no bot may use `Math.random`.

## The bot interface

A bot is a plain object made by `defineBot()` in
`game/src/builtin-bots-and-bot-interface.js`:

```js
import { defineBot } from './builtin-bots-and-bot-interface.js';

export const myBot = defineBot({
  id: 'my-bot', name: 'MyBot', tagline: 'bids cost + 2',
  bid(state) {
    // state: orderSize, ceiling, cost (3/unit), capacityLeft,
    //        ordersLeft, orderIndex, leg, seat, random01
    if (state.capacityLeft < state.orderSize) return null; // pass
    const bid = state.cost + 2;
    return bid <= state.ceiling ? bid : null;
  },
});
```

The state holds only what a bot may see — never the rival's bid, capacity
or score. Return a whole-number bid or `null` to pass.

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

Measured on the leaderboard seeds: Wache tops the league table (97 pts,
winning low-scoring duels) while Taktik v3 leads average score (177.3
pts/duel) and wins the Swiss tournament; Taktik v2 → v3 on identical tasks
is 1316 → 1704 pts (+388) with regret down 134.

## Source layout

- `game/src/duel-engine-sealed-bid-rules.js` — order generation, bid
  validity, sealed-bid resolution, the duel runner, log hashing.
- `game/src/builtin-bots-and-bot-interface.js` — `defineBot()` and the six
  reference bots.
- `game/src/leaderboard-and-version-comparison.js` — round-robin league
  and same-seed version comparison (with regret totals).
- `game/src/regret-audit-what-if-and-analytics.js` — hindsight regret
  audit, what-if bid fork with capacity cascade, value-density strip, duel
  analytics, head-to-head matrix, Elo, score race, Swiss tournament.
- `game/src/duel-log-export-import.js` — JSON/CSV export, JSON import and
  the determinism check.
- `game/src/botarena-app-screens.js` — the six screens, all driven by the
  engine above.

Original work, no third-party libraries. MIT licensed; see `LICENSE`.
