# Degen Descent

A single-player roguelike deckbuilder: a trader fights down through a crashing market, built for Robinhood Chain.

This repo holds the backend and the shared game rules. The Phaser front end will live in `apps/web` (not started yet).

## Layout

| Path | What it is |
| --- | --- |
| `packages/engine` (`@degen/engine`) | Deterministic, seeded game rules: cards, leverage, positions, enemies, map, run state, scoring, replay. Pure TypeScript with no I/O, so it runs the same in the browser and on the server. |
| `apps/api` (`@degen/api`) | Fastify API: SIWE wallet sign-in, daily Market Seed from Chainlink prices, run start and submission with server-side replay, daily leaderboard, off-chain Degen Points in Postgres. |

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
3. **Ranked runs are sealed.** Shuffles, draws, enemy volatility and event gambles don't come from the seed: before every move that needs fresh randomness (entering a room, ending a turn, an event choice) the client sends its uncommitted actions plus that move to `POST /runs/:id/actions`, and only then does the server reveal that move's entropy (an HMAC of a per-run secret). So nobody can simulate ahead, take a move back, or reload to retry; a reload resumes from the last committed turn. The map, encounters, card rewards and shops still come from the seed, so every daily player walks the same dungeon.
4. At the end it sends the whole action list (and optionally `summarize(state).checksum`) to `POST /runs/:id/submit`. The committed part must match what the server stored, and the rest can't contain moves that needed entropy.
5. The server replays the whole run with the same engine, checking every entropy value. Only finished runs that replay cleanly (and match the checksum, if sent) are verified, ranked and paid Degen Points. An illegal action anywhere rejects the run for good. A run that ends inside a commit (death at end of turn) is verified right there; re-submitting the same log just returns the result.

Free Runs on a custom seed or a past day's seed are **practice**: anyone can solve those offline, so they're replayed once at the end and never pay Degen Points.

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
| GET | `/health`, `/rules` | | Rules version, Degen Points rules, chain id |
| POST | `/auth/nonce` | | SIWE nonce plus the domain/uri/chainId to sign for |
| POST | `/auth/verify` | | `{ message, signature }` → `{ token }` (Bearer, HS256) |
| GET | `/me`, `/me/vibe` | Bearer | Address, Degen Points balance and history |
| GET | `/seeds/:date\|today` | | Market Seed: seed, nonce, price snapshot, modifiers (all public, so anyone can recompute them) |
| POST | `/runs` | Bearer | `{ mode: "daily" }` (one ranked attempt per day; reload resumes) or `{ mode: "free", seed?, date?, ascension? }` |
| GET | `/runs/:id` | owner, or public once verified | Verified runs include their action log (daily runs only once the day is settled) |
| POST | `/runs/:id/actions` | Bearer | Ranked runs: `{ from, actions }` → `{ committed, entropy? }` (entropy for the last action) |
| POST | `/runs/:id/submit` | Bearer | `{ actions, checksum? }` → verified summary and Degen Points awarded |
| GET | `/leaderboard/daily/:date\|today` | | `?limit&offset` |
| GET | `/admin/stats` | `ADMIN_TOKEN` | Signed-in player and run counts (the `/admin` page shows them) |
| POST | `/admin/seeds/:date` | `ADMIN_TOKEN` | Build a day's seed |
| POST | `/admin/daily/:date/settle` | `ADMIN_TOKEN` | Pay out a finished day's leaderboard (idempotent) |
| GET | `/seasons/:n\|current` | | Season dates, today's events (weekly + market), tiers, reward items |
| GET | `/seasons/:n\|current/standings` | | Public Season Points standings (`?limit&offset`); frozen once the season is settled |
| GET | `/me/season`, `/me/locker` | Bearer | Your SP, rank and tier; locker items earned on the server |
| POST | `/admin/seasons/:n/settle` | `ADMIN_TOKEN` | Close a finished season (idempotent) |
| GET | `/cron/daily` | `CRON_SECRET` | Daily job: build today's seed, settle yesterday, close ended seasons |

Scheduled jobs: on Vercel, `apps/web/vercel.json` runs `/api/cron/daily` at 00:05 UTC (needs `CRON_SECRET` in the project env). Elsewhere: `npm run seed:daily -w @degen/api` at 00:00 UTC and `npm run settle:daily -w @degen/api` just after. `npm run prices:check -w @degen/api [-- YYYY-MM-DD]` prints the real prices a day would use, without touching the database.

### Market Seed

The Daily Market is built from real prices: Chainlink feeds on Robinhood Chain mainnet (chain 4663) for NVDA, AAPL, GOOGL, TSLA, AMZN, ETH and BTC (addresses in `apps/api/src/market/feeds.ts`). Each feed is read **as of 00:00 UTC** that day and 24 hours earlier, by binary search over its rounds, so the result doesn't depend on when the server asked; the round ids and update times are published in the snapshot (`/seeds/:date`), so anyone can check them on-chain and recompute the modifiers and seed. The stock feeds are 24/5: when the 24h window falls on a closed market, stocks read flat and only crypto moves. If the feeds can't be read, the API answers 503 and stores nothing (no fake-price day); the next request or the cron tries again.

`PRICE_SOURCE` defaults to `chainlink` when `NODE_ENV=production` and `stub` (deterministic fake prices per date) otherwise. Prices only change gameplay (volatility, sector rooms, Market Event room) and season market events; they never change Degen Points payouts.

### Seasons

Four-week seasons from 2026-12-07 (`packages/engine/src/seasons.ts`, shared by server and client and outside the rules, so they never change a replay). Season Points (SP) come only from server-verified ranked runs: score / 10, +50 for a Daily Run with 5+ floors, +25 per Ascension level on a win, plus event bonuses, for the same first 5 ranked starts per player per UTC day as Degen Points. Daily placement adds SP when the day is settled (top 1%: 300, top 10%: 100). A run counts in the season and events of the day it started. Weekly events rotate (Opening Bell, Leverage Week, Elite Hunt, Closing Bell) and each has a one-time locker goal; market events (Flash Crash on a wild day, a Big Mover day) come from the real Daily Market and only boost that day's Daily Run. Tiers (Bronze 300, Silver 1,500, Gold 4,000, Diamond 9,000 SP) grant that season's locker items as you reach them. A day after a season ends it is settled: standings freeze, the top 10 at Silver or better get a trophy, #1 gets the crown with 10+ players, and late points stop. Each new season starts everyone at 0 SP; Degen Points, Ascension unlocks and locker items carry over.

### Degen Points (off-chain points)

`vibe_ledger` is append-only with an idempotency key per award; the balance is the sum. Ranked runs that clear at least 5 floors pay 5, plus 5 per act boss beaten, plus 20 for a win, for the first 5 paying runs per player per UTC day (practice runs pay nothing). Daily settlement pays #1: 1,000 (only with 10+ players; otherwise the top 1% prize), top 1%: 200, top 10%: 50, and only to runs that cleared at least 5 floors. On-chain claims (EIP-712 vouchers) come later.
