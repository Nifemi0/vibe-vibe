/**
 * Read the real Chainlink prices a day's Market Seed would use, without touching the database.
 * Usage: npm run prices:check -w @degen/api [-- YYYY-MM-DD]
 */
import { deriveModifiers } from "@degen/engine";
import { loadConfig } from "../config.js";
import { priceSourceFromConfig } from "../market/fromConfig.js";
import { utcDate } from "../time.js";

const config = loadConfig({ PRICE_SOURCE: "chainlink", ...process.env });
const date = process.argv[2] ?? utcDate();
const t0 = Date.now();
const snapshot = await priceSourceFromConfig(config).snapshot(new Date(`${date}T00:00:00Z`));
for (const a of snapshot.assets) {
  const pct = ((a.price - a.price24hAgo) / a.price24hAgo) * 100;
  console.log(`${a.symbol.padEnd(6)} ${a.price24hAgo.toFixed(2).padStart(10)} -> ${a.price.toFixed(2).padStart(10)}  ${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%  (updated ${a.feed?.updatedAt})`);
}
console.log(JSON.stringify(deriveModifiers(snapshot)), `${Date.now() - t0}ms`);
