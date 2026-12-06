import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hitRateLimit } from "../src/services/rateLimit.js";
import { setup, teardown, type TestCtx } from "./helpers.js";

let ctx: TestCtx;
beforeAll(async () => {
  ctx = await setup();
});
afterAll(async () => teardown(ctx));

describe("shared rate limit", () => {
  it("counts across callers, including concurrent ones, and resets each minute", async () => {
    const t = new Date("2026-12-06T10:00:10Z");
    const results = await Promise.all(Array.from({ length: 8 }, () => hitRateLimit(ctx.db, "auth:1.2.3.4", 5, t)));
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
    expect(results.find((r) => !r.allowed)?.resetIn).toBe(50);
    // Another IP has its own bucket.
    expect((await hitRateLimit(ctx.db, "auth:5.6.7.8", 5, t)).allowed).toBe(true);
    // The next minute starts fresh.
    expect((await hitRateLimit(ctx.db, "auth:1.2.3.4", 5, new Date("2026-12-06T10:01:00Z"))).allowed).toBe(true);
  });
});
