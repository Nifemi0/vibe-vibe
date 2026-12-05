import { describe, expect, it } from "vitest";
import { deriveDailySeed, deriveModifiers, type MarketSnapshot } from "../src/index.js";

const snap = (moves: Record<string, [string, number]>): MarketSnapshot => ({
  asOf: "2026-12-05T00:00:00.000Z",
  assets: Object.entries(moves).map(([symbol, [sector, pct]]) => ({
    symbol,
    sector: sector as "tech" | "consumer" | "crypto",
    price24hAgo: 100,
    price: 100 * (1 + pct / 100),
  })),
});

describe("market modifiers", () => {
  it("flags sectors that moved more than 3%", () => {
    const m = deriveModifiers(snap({ NVDA: ["tech", 5], AAPL: ["tech", 3], TSLA: ["consumer", -4], ETH: ["crypto", 1], BTC: ["crypto", 1] }));
    expect(m.sectorsUp).toEqual(["tech"]);
    expect(m.sectorsDown).toEqual(["consumer"]);
    expect(m.bigMover).toBeNull();
    expect(m.cryptoDown).toBe(false);
  });

  it("finds the biggest mover above 8% and detects crypto down", () => {
    const m = deriveModifiers(snap({ NVDA: ["tech", 9.2], TSLA: ["consumer", -11], ETH: ["crypto", -1], BTC: ["crypto", -2] }));
    expect(m.bigMover).toEqual({ symbol: "TSLA", changePct: -11 });
    expect(m.cryptoDown).toBe(true);
    expect(m.volatility).toBe("wild");
  });

  it("calls small days calm", () => {
    const m = deriveModifiers(snap({ NVDA: ["tech", 0.5], AAPL: ["tech", -0.4], ETH: ["crypto", 1] }));
    expect(m.volatility).toBe("calm");
  });

  it("derives the same daily seed regardless of asset order, and a new one for a new nonce", () => {
    const a = snap({ NVDA: ["tech", 1], ETH: ["crypto", 2] });
    const b: MarketSnapshot = { ...a, assets: [...a.assets].reverse() };
    expect(deriveDailySeed("2026-12-05", a, "n1")).toBe(deriveDailySeed("2026-12-05", b, "n1"));
    expect(deriveDailySeed("2026-12-05", a, "n1")).not.toBe(deriveDailySeed("2026-12-05", a, "n2"));
  });
});
