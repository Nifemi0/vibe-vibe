import type { Config } from "../config.js";
import { ChainlinkPriceSource, parseFeeds, StubPriceSource, type PriceSource } from "./priceSource.js";

export function priceSourceFromConfig(cfg: Config): PriceSource {
  if (cfg.PRICE_SOURCE === "chainlink") {
    return new ChainlinkPriceSource(parseFeeds(cfg.CHAINLINK_FEEDS), { chainId: cfg.CHAIN_ID, rpcUrl: cfg.RPC_URL });
  }
  return new StubPriceSource();
}
