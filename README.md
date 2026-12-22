# BOTARENA — SEALED BIDS, OPEN REPLAYS

[![make.fun bounty](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Hana7799/makefun-botarena-20261222/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Hana7799/makefun-botarena-20261222/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A replayable duel arena for autonomous bots. Two bot strategies bid blind on
delivery orders; you watch the duel order by order, replay a loss from its
seed, and compare two versions of your own bot on identical tasks.

**6 built-in bots · 30 orders × 2 legs (seats swapped) · 24 capacity a leg ·
75-duel round-robin league · 5 screens · 0 network requests.**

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
   forward and back through all 60 orders with both bids, the winner,
   capacity left and running score visible.
2. **Replay** — open any finished duel from its seed and step through every
   order, with why each order was won or lost, the seed and the duel-log
   hash in large type, and a re-run button that verifies determinism.
3. **Leaderboard** — round-robin of all six built-in bots on five seeds
   (75 duels, each playing both seat orders), with wins/draws/losses,
   league points (3 per win, 1 per draw) and average score.
4. **Version comparison** — run version X and version Y against the same
   three opponents on the same three seeds; see the total difference and
   the orders where the result changed, biggest swings first.
5. **Developer page** — the bot interface, plus JSON export and import of a
   full duel log (import re-hashes the log and rejects a mismatch).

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

## Source layout

- `game/src/duel-engine-sealed-bid-rules.js` — order generation, bid
  validity, sealed-bid resolution, the duel runner, log hashing.
- `game/src/builtin-bots-and-bot-interface.js` — `defineBot()` and the six
  reference bots.
- `game/src/leaderboard-and-version-comparison.js` — round-robin league
  and same-seed version comparison.
- `game/src/duel-log-export-import.js` — JSON export/import and the
  determinism check.
- `game/src/botarena-app-screens.js` — the five screens, all driven by the
  engine above.

Original work, no third-party libraries. MIT licensed; see `LICENSE`.
