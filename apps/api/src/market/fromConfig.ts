import type { Config } from "../config.js";
import { defaultFeeds } from "./feeds.js";
import { ChainlinkPriceSource, parseFeeds, StubPriceSource, type PriceSource } from "./priceSource.js";

export function priceSourceFromConfig(cfg: Config): PriceSource {
  if (cfg.PRICE_SOURCE === "chainlink") {
    const feeds = cfg.CHAINLINK_FEEDS.trim() ? parseFeeds(cfg.CHAINLINK_FEEDS) : defaultFeeds(cfg.CHAIN_ID);
    return new ChainlinkPriceSource(feeds, { chainId: cfg.CHAIN_ID, rpcUrl: cfg.RPC_URL });
  }
  return new StubPriceSource();
}
