import type { Sector } from "@degen/engine";

export interface FeedConfig {
  symbol: string;
  sector: Sector;
  /** Chainlink AggregatorV3 proxy. */
  address: string;
}

/**
 * Chainlink price feeds on Robinhood Chain mainnet (chain 4663), for the design doc's basket:
 * five stock tokens and two crypto assets. Taken from Chainlink's feed directory
 * (https://docs.chain.link/data-feeds/tokenized-equity-feeds, reference data
 * "feeds-robinhood-mainnet") on 2026-12-06. The stock feeds are the 24/5 "primary tokenized
 * price" feeds, which already include corporate-action multipliers. All use 8 decimals.
 * Override with CHAINLINK_FEEDS (same JSON shape) if Chainlink moves a feed.
 */
export const ROBINHOOD_MAINNET_FEEDS: FeedConfig[] = [
  { symbol: "NVDA", sector: "tech", address: "0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15" },
  { symbol: "AAPL", sector: "tech", address: "0x6B22A786bAa607d76728168703a39Ea9C99f2cD0" },
  { symbol: "GOOGL", sector: "tech", address: "0xF6f373a037c30F0e5010d854385cA89185AE638b" },
  { symbol: "TSLA", sector: "consumer", address: "0x4A1166a659A55625345e9515b32adECea5547C38" },
  { symbol: "AMZN", sector: "consumer", address: "0xD5a1508ceD74c084eBf3cBe853e2C968fB2a651C" },
  { symbol: "ETH", sector: "crypto", address: "0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9" },
  { symbol: "BTC", sector: "crypto", address: "0xa2c5184bF03d373Dc9dE4876eb4Bce595B460251" },
];

export function defaultFeeds(chainId: number): FeedConfig[] {
  return chainId === 4663 ? ROBINHOOD_MAINNET_FEEDS : [];
}
