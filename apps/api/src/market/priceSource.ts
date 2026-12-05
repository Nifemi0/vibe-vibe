import { createPublicClient, http, type Address, type PublicClient } from "viem";
import { z } from "zod";
import { hash128, type AssetQuote, type MarketSnapshot, type Sector } from "@degen/engine";
import { robinhoodChain } from "./chain.js";

export interface PriceSource {
  readonly name: string;
  /** Prices at `at` and about 24 hours earlier for the seed basket. */
  snapshot(at: Date): Promise<MarketSnapshot>;
}

/** The fixed basket from the design doc: 5 stock tokens and 2 crypto assets. */
export const DEFAULT_BASKET: { symbol: string; sector: Sector; base: number }[] = [
  { symbol: "NVDA", sector: "tech", base: 180 },
  { symbol: "AAPL", sector: "tech", base: 230 },
  { symbol: "GOOG", sector: "tech", base: 190 },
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
    symbol: z.string(),
    sector: z.enum(["tech", "consumer", "crypto"]),
    address: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  }),
);
export type FeedConfig = z.infer<typeof feedsSchema>[number];

export function parseFeeds(json: string): FeedConfig[] {
  return feedsSchema.parse(JSON.parse(json));
}

const aggregatorAbi = [
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  {
    type: "function", name: "latestRoundData", stateMutability: "view", inputs: [],
    outputs: [
      { name: "roundId", type: "uint80" }, { name: "answer", type: "int256" }, { name: "startedAt", type: "uint256" },
      { name: "updatedAt", type: "uint256" }, { name: "answeredInRound", type: "uint80" },
    ],
  },
  {
    type: "function", name: "getRoundData", stateMutability: "view", inputs: [{ name: "_roundId", type: "uint80" }],
    outputs: [
      { name: "roundId", type: "uint80" }, { name: "answer", type: "int256" }, { name: "startedAt", type: "uint256" },
      { name: "updatedAt", type: "uint256" }, { name: "answeredInRound", type: "uint80" },
    ],
  },
] as const;

/**
 * Reads Chainlink price feeds (AggregatorV3Interface proxies) on Robinhood Chain.
 * The 24h-ago price is found by walking back through rounds of the current phase.
 */
export class ChainlinkPriceSource implements PriceSource {
  readonly name = "chainlink";
  private readonly client: PublicClient;

  constructor(
    private readonly feeds: FeedConfig[],
    opts: { chainId: number; rpcUrl: string; maxRoundsBack?: number },
    client?: PublicClient,
  ) {
    if (feeds.length === 0) throw new Error("ChainlinkPriceSource needs at least one feed (CHAINLINK_FEEDS)");
    this.client = client ?? (createPublicClient({ chain: robinhoodChain(opts.chainId, opts.rpcUrl), transport: http(opts.rpcUrl) }) as PublicClient);
    this.maxRoundsBack = opts.maxRoundsBack ?? 200;
  }
  private readonly maxRoundsBack: number;

  async snapshot(at: Date): Promise<MarketSnapshot> {
    const target = BigInt(Math.floor(at.getTime() / 1000) - 24 * 3600);
    const assets = await Promise.all(this.feeds.map((f) => this.quote(f, target)));
    return { asOf: at.toISOString(), assets };
  }

  private async quote(feed: FeedConfig, target: bigint): Promise<AssetQuote> {
    const address = feed.address as Address;
    const [decimals, latest] = await Promise.all([
      this.client.readContract({ address, abi: aggregatorAbi, functionName: "decimals" }),
      this.client.readContract({ address, abi: aggregatorAbi, functionName: "latestRoundData" }),
    ]);
    const scale = 10 ** Number(decimals);
    const [roundId, answer] = latest;
    let before = answer;
    // Round ids are (phaseId << 64) | aggregatorRoundId; walk back within the phase.
    const phaseBase = (roundId >> 64n) << 64n;
    for (let i = 1n; i <= BigInt(this.maxRoundsBack) && roundId - i > phaseBase; i++) {
      try {
        const r = await this.client.readContract({ address, abi: aggregatorAbi, functionName: "getRoundData", args: [roundId - i] });
        before = r[1];
        if (r[3] <= target) break;
      } catch {
        break;
      }
    }
    return { symbol: feed.symbol, sector: feed.sector, price: Number(answer) / scale, price24hAgo: Number(before) / scale };
  }
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
