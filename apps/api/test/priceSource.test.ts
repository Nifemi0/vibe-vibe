import { describe, expect, it } from "vitest";
import type { PublicClient } from "viem";
import { ChainlinkPriceSource, parseFeeds, StubPriceSource } from "../src/market/priceSource.js";

describe("price sources", () => {
  it("stub prices are deterministic per day and differ between days", async () => {
    const s = new StubPriceSource();
    const a = await s.snapshot(new Date("2026-12-05T00:00:00Z"));
    const b = await s.snapshot(new Date("2026-12-05T13:00:00Z"));
    const c = await s.snapshot(new Date("2026-12-06T00:00:00Z"));
    expect(a.assets).toEqual(b.assets);
    expect(a.assets).not.toEqual(c.assets);
  });

  it("reads Chainlink feeds and walks back rounds to ~24h ago", async () => {
    const now = Math.floor(new Date("2026-12-05T00:00:00Z").getTime() / 1000);
    const phase = 2n << 64n;
    // Rounds start at 1 (as on Chainlink). One round per hour, price 100 at round 1 (24h ago) up to 124 at round 25.
    const round = (i: bigint) => [phase + i, (99n + i) * 10n ** 8n, 0n, BigInt(now) - (25n - i) * 3600n, phase + i] as const;
    const client = {
      readContract: async ({ functionName, args }: { functionName: string; args?: readonly bigint[] }) => {
        if (functionName === "decimals") return 8;
        if (functionName === "latestRoundData") return round(25n);
        return round(args![0]! - phase);
      },
    } as unknown as PublicClient;
    const feeds = parseFeeds(JSON.stringify([{ symbol: "NVDA", sector: "tech", address: "0x" + "11".repeat(20) }]));
    const src = new ChainlinkPriceSource(feeds, { chainId: 4663, rpcUrl: "http://unused" }, client);
    const snap = await src.snapshot(new Date(now * 1000));
    expect(snap.assets[0]).toEqual({ symbol: "NVDA", sector: "tech", price: 124, price24hAgo: 100 });
  });

  it("validates feed config", () => {
    expect(() => parseFeeds(JSON.stringify([{ symbol: "X", sector: "food", address: "0x1" }]))).toThrow();
  });
});
