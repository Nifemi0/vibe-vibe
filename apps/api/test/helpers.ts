import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import type { FastifyInstance } from "fastify";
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

export async function setup(): Promise<TestCtx> {
  const config = loadConfig({ DATABASE_URL: TEST_DB, ADMIN_TOKEN: "admin-secret", NODE_ENV: "test" });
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
