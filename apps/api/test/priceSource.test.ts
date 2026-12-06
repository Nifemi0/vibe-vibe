import { describe, expect, it } from "vitest";
import type { PublicClient } from "viem";
import { ChainlinkPriceSource, parseFeeds, StubPriceSource } from "../src/market/priceSource.js";
import { ROBINHOOD_MAINNET_FEEDS } from "../src/market/feeds.js";
import { priceSourceFromConfig } from "../src/market/fromConfig.js";
import { loadConfig } from "../src/config.js";

describe("price sources", () => {
  it("stub prices are deterministic per day and differ between days", async () => {
    const s = new StubPriceSource();
    const a = await s.snapshot(new Date("2026-12-05T00:00:00Z"));
    const b = await s.snapshot(new Date("2026-12-05T13:00:00Z"));
    const c = await s.snapshot(new Date("2026-12-06T00:00:00Z"));
    expect(a.assets).toEqual(b.assets);
    expect(a.assets).not.toEqual(c.assets);
  });

  /** A fake feed: one round per hour, price 100 at round 1 rising by 1 per round, up to `latest`. */
  function fakeFeed(opts: { start: number; latest: bigint; phase?: bigint; calls?: { n: number } }) {
    const phase = (opts.phase ?? 2n) << 64n;
    const round = (i: bigint) => [phase + i, (99n + i) * 10n ** 8n, 0n, BigInt(opts.start) + (i - 1n) * 3600n, phase + i] as const;
    return {
      readContract: async ({ functionName, args }: { functionName: string; args?: readonly bigint[] }) => {
        if (opts.calls) opts.calls.n++;
        if (functionName === "decimals") return 8;
        if (functionName === "latestRoundData") return round(opts.latest);
        const i = args![0]! - phase;
        if (i < 1n || i > opts.latest) throw new Error("No data present");
        return round(i);
      },
    } as unknown as PublicClient;
  }
  const nvda = parseFeeds(JSON.stringify([{ symbol: "NVDA", sector: "tech", address: "0x" + "11".repeat(20) }]));

  it("reads each feed AS OF a moment (not its latest round) and 24h before, by binary search", async () => {
    const start = Math.floor(new Date("2026-12-01T00:00:00Z").getTime() / 1000);
    const calls = { n: 0 };
    // 200 hourly rounds: from 12-01 00:00 to 12-09 07:00. We ask for 12-05 00:00 (round 97).
    const src = new ChainlinkPriceSource(nvda, { chainId: 4663, rpcUrl: "http://unused" }, fakeFeed({ start, latest: 200n, calls }));
    const snap = await src.snapshot(new Date("2026-12-05T00:00:00Z"));
    expect(snap.assets[0]).toMatchObject({ symbol: "NVDA", sector: "tech", price: 196, price24hAgo: 172 });
    expect(snap.assets[0]!.feed).toMatchObject({
      chainId: 4663,
      round: ((2n << 64n) + 97n).toString(),
      updatedAt: "2026-12-05T00:00:00.000Z",
      round24hAgo: ((2n << 64n) + 73n).toString(),
      updatedAt24hAgo: "2026-12-04T00:00:00.000Z",
    });
    // Binary search, not a walk: far fewer reads than rounds.
    expect(calls.n).toBeLessThan(40);
    // Same moment, read later (more rounds exist): same answer.
    const later = new ChainlinkPriceSource(nvda, { chainId: 4663, rpcUrl: "http://unused" }, fakeFeed({ start, latest: 260n }));
    expect((await later.snapshot(new Date("2026-12-05T00:00:00Z"))).assets).toEqual(snap.assets);
  });

  it("a feed that stopped updating (market closed) shows a flat price", async () => {
    const start = Math.floor(new Date("2026-12-01T00:00:00Z").getTime() / 1000);
    // Last round is 12-02 03:00; asking for 12-05 means both ends use it.
    const src = new ChainlinkPriceSource(nvda, { chainId: 4663, rpcUrl: "http://unused" }, fakeFeed({ start, latest: 28n }));
    const a = (await src.snapshot(new Date("2026-12-05T00:00:00Z"))).assets[0]!;
    expect(a.price).toBe(a.price24hAgo);
  });

  it("fails (rather than guessing) when a feed has no data that far back", async () => {
    const start = Math.floor(new Date("2026-12-04T12:00:00Z").getTime() / 1000);
    const src = new ChainlinkPriceSource(nvda, { chainId: 4663, rpcUrl: "http://unused", attempts: 1 }, fakeFeed({ start, latest: 50n }));
    await expect(src.snapshot(new Date("2026-12-05T00:00:00Z"))).rejects.toThrow(/no round before/);
  });

  it("uses the built-in Robinhood Chain mainnet basket by default", () => {
    expect(ROBINHOOD_MAINNET_FEEDS.map((f) => f.symbol)).toEqual(["NVDA", "AAPL", "GOOGL", "TSLA", "AMZN", "ETH", "BTC"]);
    const cfg = loadConfig({ NODE_ENV: "production", JWT_SECRET: "x".repeat(32) });
    expect(cfg.PRICE_SOURCE).toBe("chainlink");
    expect(priceSourceFromConfig(cfg).name).toBe("chainlink");
    expect(loadConfig({ NODE_ENV: "test" }).PRICE_SOURCE).toBe("stub");
  });

  it("validates feed config", () => {
    expect(() => parseFeeds(JSON.stringify([{ symbol: "X", sector: "food", address: "0x1" }]))).toThrow();
  });
});
