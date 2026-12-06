import { createPublicClient, http, type Address, type PublicClient } from "viem";
import { z } from "zod";
import { hash128, type AssetQuote, type MarketSnapshot, type Sector } from "@degen/engine";
import { robinhoodChain } from "./chain.js";
import type { FeedConfig } from "./feeds.js";

export type { FeedConfig };

export interface PriceSource {
  readonly name: string;
  /** Prices at `at` and about 24 hours earlier for the seed basket. */
  snapshot(at: Date): Promise<MarketSnapshot>;
}

/** The fixed basket from the design doc: 5 stock tokens and 2 crypto assets. */
export const DEFAULT_BASKET: { symbol: string; sector: Sector; base: number }[] = [
  { symbol: "NVDA", sector: "tech", base: 180 },
  { symbol: "AAPL", sector: "tech", base: 230 },
  { symbol: "GOOGL", sector: "tech", base: 190 },
  { symbol: "TSLA", sector: "consumer", base: 330 },
  { symbol: "AMZN", sector: "consumer", base: 220 },
  { symbol: "ETH", sector: "crypto", base: 3500 },
  { symbol: "BTC", sector: "crypto", base: 95000 },
];

/**
 * Deterministic fake prices for local dev and tests. Each day's move per asset is
 * derived from a hash of the date, so the same date always gives the same market.
 */
export class StubPriceSource implements PriceSource {
  readonly name = "stub";
  constructor(private readonly basket = DEFAULT_BASKET) {}

  async snapshot(at: Date): Promise<MarketSnapshot> {
    const day = at.toISOString().slice(0, 10);
    const assets: AssetQuote[] = this.basket.map((a) => {
      const [h1, h2] = hash128(`stub:${day}:${a.symbol}`);
      // Moves between roughly -12% and +12%, skewed toward small moves.
      const u = (h1! / 2 ** 32) * 2 - 1;
      const pct = u * u * u * 12;
      const drift = 1 + ((h2! / 2 ** 32) - 0.5) * 0.4;
      const before = round(a.base * drift);
      return { symbol: a.symbol, sector: a.sector, price24hAgo: before, price: round(before * (1 + pct / 100)) };
    });
    return { asOf: at.toISOString(), assets };
  }
}

const feedsSchema = z.array(
  z.object({
    symbol: z.string().min(1).max(12),
    sector: z.enum(["tech", "consumer", "crypto"]),
    address: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  }),
);

export function parseFeeds(json: string): FeedConfig[] {
  return feedsSchema.parse(JSON.parse(json));
}

const roundOutputs = [
  { name: "roundId", type: "uint80" }, { name: "answer", type: "int256" }, { name: "startedAt", type: "uint256" },
  { name: "updatedAt", type: "uint256" }, { name: "answeredInRound", type: "uint80" },
] as const;
const aggregatorAbi = [
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  { type: "function", name: "latestRoundData", stateMutability: "view", inputs: [], outputs: roundOutputs },
  { type: "function", name: "getRoundData", stateMutability: "view", inputs: [{ name: "_roundId", type: "uint80" }], outputs: roundOutputs },
] as const;

type RoundData = readonly [bigint, bigint, bigint, bigint, bigint];

export class PriceSourceError extends Error {}

const AGG_MASK = (1n << 64n) - 1n;

/**
 * Reads Chainlink price feeds (AggregatorV3Interface proxies) on Robinhood Chain.
 *
 * A snapshot is the price each feed showed AT a fixed moment (the start of the UTC day for
 * the Daily Market) and exactly 24 hours before it. Each is found by binary search over the
 * feed's rounds, so it doesn't depend on when the server happened to ask, and the round ids
 * are published with the snapshot so anyone can check them on-chain.
 *
 * The stock feeds are 24/5: over a weekend they stop updating, so a day whose 24h window
 * falls on a closed market sees flat stocks (0% move) and only crypto moves.
 */
export class ChainlinkPriceSource implements PriceSource {
  readonly name = "chainlink";
  private readonly client: PublicClient;
  private readonly chainId: number;
  private readonly attempts: number;

  constructor(
    private readonly feeds: FeedConfig[],
    opts: { chainId: number; rpcUrl: string; attempts?: number },
    client?: PublicClient,
  ) {
    if (feeds.length === 0) throw new Error("ChainlinkPriceSource needs at least one feed (CHAINLINK_FEEDS)");
    this.chainId = opts.chainId;
    this.attempts = opts.attempts ?? 3;
    this.client =
      client ??
      (createPublicClient({
        chain: robinhoodChain(opts.chainId, opts.rpcUrl),
        transport: http(opts.rpcUrl, { timeout: 10_000, retryCount: 2 }),
        batch: { multicall: false },
      }) as PublicClient);
  }

  async snapshot(at: Date): Promise<MarketSnapshot> {
    const t = BigInt(Math.floor(at.getTime() / 1000));
    let lastErr: unknown;
    for (let i = 0; i < this.attempts; i++) {
      try {
        const assets = await Promise.all(this.feeds.map((f) => this.quote(f, t)));
        return { asOf: at.toISOString(), assets };
      } catch (err) {
        lastErr = err;
      }
    }
    throw new PriceSourceError(`Couldn't read Chainlink prices: ${(lastErr as Error)?.message ?? lastErr}`);
  }

  private read(address: Address, round?: bigint): Promise<RoundData> {
    return (round === undefined
      ? this.client.readContract({ address, abi: aggregatorAbi, functionName: "latestRoundData" })
      : this.client.readContract({ address, abi: aggregatorAbi, functionName: "getRoundData", args: [round] })) as Promise<RoundData>;
  }

  /** The newest round of a feed whose update is at or before `t`. */
  private async roundAt(address: Address, latest: RoundData, t: bigint): Promise<RoundData> {
    if (latest[3] <= t) return latest;
    // Round ids are (phaseId << 64) | aggregatorRound, and aggregator rounds are contiguous from 1.
    const phase = latest[0] & ~AGG_MASK;
    let lo = 1n;
    let hi = (latest[0] & AGG_MASK) - 1n;
    if (hi < lo) throw new PriceSourceError(`Feed ${address} has no round before ${t}`);
    const first = await this.read(address, phase | lo);
    if (first[3] > t) throw new PriceSourceError(`Feed ${address} has no round before ${t} in its current phase`);
    let best = first;
    while (lo < hi) {
      const mid = (lo + hi + 1n) / 2n;
      const r = await this.read(address, phase | mid);
      if (r[3] !== 0n && r[3] <= t) {
        best = r;
        lo = mid;
      } else hi = mid - 1n;
    }
    return best; // always the round at index `lo`
  }

  private async quote(feed: FeedConfig, t: bigint): Promise<AssetQuote> {
    const address = feed.address as Address;
    const [decimals, latest] = await Promise.all([
      this.client.readContract({ address, abi: aggregatorAbi, functionName: "decimals" }),
      this.read(address),
    ]);
    const now = await this.roundAt(address, latest, t);
    const before = await this.roundAt(address, now, t - 24n * 3600n);
    const scale = 10 ** Number(decimals);
    for (const r of [now, before]) {
      if (r[1] <= 0n) throw new PriceSourceError(`Feed ${feed.symbol} reported a non-positive price`);
    }
    return {
      symbol: feed.symbol,
      sector: feed.sector,
      price: Number(now[1]) / scale,
      price24hAgo: Number(before[1]) / scale,
      feed: {
        address: feed.address,
        chainId: this.chainId,
        round: now[0].toString(),
        updatedAt: new Date(Number(now[3]) * 1000).toISOString(),
        round24hAgo: before[0].toString(),
        updatedAt24hAgo: new Date(Number(before[3]) * 1000).toISOString(),
      },
    };
  }
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
