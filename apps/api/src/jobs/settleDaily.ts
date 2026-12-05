/**
 * Pay out yesterday's Daily Run leaderboard. Schedule shortly after 00:00 UTC.
 * Usage: npm run settle:daily [-- YYYY-MM-DD]
 */
import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { settleDaily } from "../services/vibe.js";
import { utcDate } from "../time.js";

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
const date = process.argv[2] ?? utcDate(new Date(Date.now() - 24 * 3600 * 1000));
try {
  console.log(JSON.stringify(await settleDaily(db, date), null, 2));
} finally {
  await db.end();
}
