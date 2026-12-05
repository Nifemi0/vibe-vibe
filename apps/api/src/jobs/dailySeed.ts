/**
 * Build today's Market Seed. Schedule at 00:00 UTC (cron, Vercel Cron, GitHub Actions...).
 * Usage: npm run seed:daily [-- YYYY-MM-DD]
 */
import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { priceSourceFromConfig } from "../market/fromConfig.js";
import { ensureDailySeed } from "../services/seeds.js";
import { utcDate } from "../time.js";

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
const date = process.argv[2] ?? utcDate();
try {
  const seed = await ensureDailySeed(db, date, priceSourceFromConfig(config));
  console.log(JSON.stringify({ date: seed.date, seed: seed.seed, source: seed.source, modifiers: seed.modifiers }, null, 2));
} finally {
  await db.end();
}
