import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { auth, setup, signIn, teardown, type TestCtx } from "./helpers.js";

let ctx: TestCtx;
beforeAll(async () => {
  ctx = await setup();
});
afterAll(() => teardown(ctx));

async function signed(over: Partial<Parameters<typeof createSiweMessage>[0]> = {}) {
  const account = privateKeyToAccount(generatePrivateKey());
  const { nonce, domain, uri, chainId } = (await ctx.app.inject({ method: "POST", url: "/auth/nonce" })).json();
  const message = createSiweMessage({ address: account.address, chainId, domain, nonce, uri, version: "1", issuedAt: ctx.clock.now, ...over });
  return { account, message, signature: await account.signMessage({ message }) };
}

describe("SIWE sign-in", () => {
  it("signs in, creates the player once, and returns a working session", async () => {
    const key = generatePrivateKey();
    const first = await signIn(ctx, key);
    const second = await signIn(ctx, key);
    const me = await ctx.app.inject({ method: "GET", url: "/me", headers: auth(first.token) });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ address: first.address, vibe: 0 });
    const me2 = await ctx.app.inject({ method: "GET", url: "/me", headers: auth(second.token) });
    expect(me2.json().playerId).toBe(me.json().playerId);
  });

  it("refuses a reused nonce", async () => {
    const { message, signature } = await signed();
    expect((await ctx.app.inject({ method: "POST", url: "/auth/verify", payload: { message, signature } })).statusCode).toBe(200);
    const again = await ctx.app.inject({ method: "POST", url: "/auth/verify", payload: { message, signature } });
    expect(again.statusCode).toBe(401);
    expect(again.json().message).toMatch(/Nonce/);
  });

  it("refuses a signature from another wallet", async () => {
    const { message } = await signed();
    const other = privateKeyToAccount(generatePrivateKey());
    const res = await ctx.app.inject({ method: "POST", url: "/auth/verify", payload: { message, signature: await other.signMessage({ message }) } });
    expect(res.statusCode).toBe(401);
  });

  it("refuses the wrong domain, chain, or an expired message", async () => {
    for (const over of [{ domain: "evil.example" }, { chainId: 1 }, { expirationTime: new Date("2026-12-05T11:00:00Z") }]) {
      const { message, signature } = await signed(over);
      const res = await ctx.app.inject({ method: "POST", url: "/auth/verify", payload: { message, signature } });
      expect(res.statusCode).toBe(401);
    }
  });

  it("refuses a made-up nonce", async () => {
    const { message, signature } = await signed({ nonce: "notarealnonce123" });
    expect((await ctx.app.inject({ method: "POST", url: "/auth/verify", payload: { message, signature } })).statusCode).toBe(401);
  });

  it("rejects missing or forged tokens", async () => {
    expect((await ctx.app.inject({ method: "GET", url: "/me" })).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: "GET", url: "/me", headers: auth("abc.def.ghi") })).statusCode).toBe(401);
  });
});

describe("hardening", () => {
  it("refuses to start outside dev/test without a real JWT secret", async () => {
    const { loadConfig } = await import("../src/config.js");
    expect(() => loadConfig({ NODE_ENV: "production" })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ NODE_ENV: "staging" })).toThrow(/JWT_SECRET/);
    // Dev gets a random per-process secret, never a shared well-known one.
    expect(loadConfig({ NODE_ENV: "development" }).JWT_SECRET).not.toBe(loadConfig({ NODE_ENV: "development" }).JWT_SECRET);
  });

  it("rate-limits nonce requests per IP", async () => {
    const limited = await setup({ RATE_LIMIT_PER_MIN: "25" });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 7; i++) codes.push((await limited.app.inject({ method: "POST", url: "/auth/nonce" })).statusCode);
      expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true);
      expect(codes.at(-1)).toBe(429);
    } finally {
      await teardown(limited);
    }
  });
});
