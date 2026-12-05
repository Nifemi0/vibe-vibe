# Degen Descent

A single-player roguelike deckbuilder: a trader fights down through a crashing market, built for Robinhood Chain.

This repo holds the backend and the shared game rules. The Phaser front end will live in `apps/web` (not started yet).

## Layout

| Path | What it is |
| --- | --- |
| `packages/engine` (`@degen/engine`) | Deterministic, seeded game rules: cards, leverage, positions, enemies, map, run state, scoring, replay. Pure TypeScript with no I/O, so it runs the same in the browser and on the server. |
| `apps/api` (`@degen/api`) | Fastify API: SIWE wallet sign-in, daily Market Seed from Chainlink prices, run start and submission with server-side replay, daily leaderboard, off-chain VIBE points in Postgres. |

## Quick start

```bash
npm install
# Postgres 16 running locally, with a database the API can use:
createdb degen && createdb degen_test
cp apps/api/.env.example apps/api/.env   # optional; defaults work for local dev
npm run dev:api                           # migrates, then serves on :8787
npm test                                  # engine + API tests (API tests need degen_test)
```

## How a run is kept honest

1. The client calls `POST /runs` and gets a run id plus a `RunConfig` (seed, trader, modifiers).
2. The client runs the game with `@degen/engine`: `createRun(config)`, then `step(state, action)` for every input, recording each action.
3. At the end it sends the action list (and optionally `summarize(state).checksum`) to `POST /runs/:id/submit`.
4. The server replays the whole run with the same engine. Only finished runs that replay cleanly (and match the checksum, if sent) are verified, ranked and paid VIBE. An illegal action anywhere rejects the run for good.

Because rules changes break old replays, every run stores `RULES_VERSION`; bump it in `packages/engine/src/index.ts` whenever a rules change would change the outcome of the same actions.

## Engine in one screen

```ts
import { createRun, step, availableNodes, NEUTRAL_MODIFIERS } from "@degen/engine";

let run = createRun({ seed: "abc", mode: "free", trader: "bull", ascension: 0, modifiers: NEUTRAL_MODIFIERS, acts: 1 });
run = step(run, { type: "pick_bonus", index: 0 });
run = step(run, { type: "choose_node", nodeId: availableNodes(run)[0] });
// run.phase === "combat": run.combat.hand, run.combat.enemies[i].intent, run.combat.positions ...
run = step(run, { type: "shift_leverage", dir: "up" });
run = step(run, { type: "play_card", uid: run.combat!.hand[0], target: 1 });
run = step(run, { type: "end_turn" });
```

`step` never mutates its input and throws `EngineError` for an illegal action, so a UI can try an action and show the message. Phases: `bonus → map → combat | shop | rest | event | reward → ... → victory | gameover`. All state is plain JSON (save it, send it, diff it).

Content lives in `packages/engine/src/content/` as data (cards, enemies, relics, events). Today it covers the prototype slice: The Bull, 27 playable cards plus 2 junk cards, 10 relics, Act 1 (4 normal enemies, 2 elites, The Great Bear), the Market Event room and Ascension 1/4/7/10 rules.

## API

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/health`, `/rules` | | Rules version, VIBE rules, chain id |
| POST | `/auth/nonce` | | SIWE nonce plus the domain/uri/chainId to sign for |
| POST | `/auth/verify` | | `{ message, signature }` → `{ token }` (Bearer, HS256) |
| GET | `/me`, `/me/vibe` | Bearer | Address, VIBE balance and history |
| GET | `/seeds/:date\|today` | | Market Seed: seed, nonce, price snapshot, modifiers (all public, so anyone can recompute them) |
| POST | `/runs` | Bearer | `{ mode: "daily" }` (one ranked attempt per day; reload resumes) or `{ mode: "free", seed?, date?, ascension? }` |
| GET | `/runs/:id` | owner, or public once verified | Verified runs include their action log (replays) |
| POST | `/runs/:id/submit` | Bearer | `{ actions, checksum? }` → verified summary and VIBE awarded |
| GET | `/leaderboard/daily/:date\|today` | | `?limit&offset` |
| POST | `/admin/seeds/:date` | `ADMIN_TOKEN` | Build a day's seed |
| POST | `/admin/daily/:date/settle` | `ADMIN_TOKEN` | Pay out a finished day's leaderboard (idempotent) |

Scheduled jobs: `npm run seed:daily -w @degen/api` at 00:00 UTC and `npm run settle:daily -w @degen/api` just after.

### Market Seed

`PRICE_SOURCE=stub` (default) gives deterministic fake prices per date. `PRICE_SOURCE=chainlink` reads Chainlink AggregatorV3 proxies on Robinhood Chain (`CHAINLINK_FEEDS`, `RPC_URL`); the 24h-ago price comes from walking back feed rounds. Feed addresses aren't filled in yet: take them from Chainlink's data feeds directory for Robinhood Chain. Prices only change gameplay (volatility, sector rooms, Market Event room); they never change VIBE payouts.

### VIBE (off-chain points)

`vibe_ledger` is append-only with an idempotency key per award; the balance is the sum. Runs pay 5 per act reached + 20 for a win, for the first 5 runs per player per UTC day. Daily settlement pays #1: 1,000, top 1%: 200, top 10%: 50. On-chain claims (EIP-712 vouchers) come later.
