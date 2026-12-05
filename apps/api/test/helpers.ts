import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import type { FastifyInstance } from "fastify";
import { applyAction, botAction, createRun, needsEntropy, seedRng, summarize, withEntropy, type Action, type RunConfig, type RunState } from "@degen/engine";
import { buildApp } from "../src/app.js";
import { loadConfig, type Config } from "../src/config.js";
import { migrate } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";
import { StubPriceSource } from "../src/market/priceSource.js";

export const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgres://degen:degen@localhost:5432/degen_test";

export interface TestCtx {
  app: FastifyInstance;
  db: Db;
  config: Config;
  clock: { now: Date };
}

export async function setup(env: Record<string, string> = {}): Promise<TestCtx> {
  const config = loadConfig({ DATABASE_URL: TEST_DB, ADMIN_TOKEN: "admin-secret", NODE_ENV: "test", RATE_LIMIT_PER_MIN: "0", ...env });
  const db = createPool(TEST_DB);
  await db.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migrate(db);
  const clock = { now: new Date("2026-12-05T12:00:00Z") };
  const app = buildApp({ config, db, prices: new StubPriceSource(), now: () => clock.now });
  await app.ready();
  return { app, db, config, clock };
}

export async function teardown(ctx: TestCtx): Promise<void> {
  await ctx.app.close();
  await ctx.db.end();
}

/** Sign in with a fresh (or given) wallet and return its bearer token. */
export async function signIn(ctx: TestCtx, key = generatePrivateKey()): Promise<{ token: string; address: string }> {
  const account = privateKeyToAccount(key);
  const nonceRes = await ctx.app.inject({ method: "POST", url: "/auth/nonce" });
  const { nonce, domain, uri, chainId } = nonceRes.json();
  const message = createSiweMessage({ address: account.address, chainId, domain, nonce, uri, version: "1", issuedAt: ctx.clock.now });
  const signature = await account.signMessage({ message });
  const res = await ctx.app.inject({ method: "POST", url: "/auth/verify", payload: { message, signature } });
  if (res.statusCode !== 200) throw new Error(`sign in failed: ${res.body}`);
  return { token: res.json().token, address: account.address.toLowerCase() };
}

export const auth = (token: string) => ({ authorization: `Bearer ${token}` });

export interface RankedPlay {
  log: Action[];
  state: RunState;
  committed: number;
  /** Response of the final submit (undefined if stopped early). */
  submit?: { statusCode: number; json: () => any };
}

/**
 * Play a ranked run with the engine bot the way the web client does: commit pending
 * actions to the server before every move that needs entropy, then submit the log.
 * `resume` continues from actions the server already holds; `stopAfter` stops early.
 */
export async function playRanked(
  ctx: TestCtx,
  token: string,
  run: { id: string; config: RunConfig },
  botSeed: string,
  opts: { resume?: Action[]; stopAfter?: number; submit?: boolean } = {},
): Promise<RankedPlay> {
  const state = createRun(run.config);
  const log: Action[] = [];
  for (const a of opts.resume ?? []) {
    applyAction(state, a);
    log.push(a);
  }
  let committed = log.length;
  const rng = seedRng(botSeed, "bot");
  while (state.phase !== "gameover" && state.phase !== "victory") {
    if (opts.stopAfter !== undefined && log.length >= opts.stopAfter) return { log, state, committed };
    let a = botAction(state, rng);
    if (needsEntropy(run.config, a)) {
      const res = await ctx.app.inject({
        method: "POST", url: `/runs/${run.id}/actions`, headers: auth(token),
        payload: { from: committed, actions: [...log.slice(committed), a] },
      });
      if (res.statusCode !== 200) throw new Error(`commit failed: ${res.body}`);
      a = withEntropy(a, res.json().entropy);
      applyAction(state, a);
      log.push(a);
      committed = log.length;
      continue;
    }
    applyAction(state, a);
    log.push(a);
  }
  if (opts.submit === false) return { log, state, committed };
  const submit = await ctx.app.inject({
    method: "POST", url: `/runs/${run.id}/submit`, headers: auth(token),
    payload: { actions: log, checksum: summarize(state).checksum },
  });
  return { log, state, committed, submit };
}
