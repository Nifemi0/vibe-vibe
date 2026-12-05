import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../config.js";
import { createPool, withTx, type Db } from "./pool.js";

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../migrations");

/** Apply any .sql files in migrations/ that haven't run yet, in name order. */
export async function migrate(db: Db, log: (msg: string) => void = () => {}): Promise<string[]> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const name of files) {
    const done = await db.query("SELECT 1 FROM schema_migrations WHERE name = $1", [name]);
    if (done.rowCount) continue;
    const sql = await readFile(join(MIGRATIONS_DIR, name), "utf8");
    await withTx(db, async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(4663)");
      const again = await c.query("SELECT 1 FROM schema_migrations WHERE name = $1", [name]);
      if (again.rowCount) return;
      await c.query(sql);
      await c.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
      applied.push(name);
      log(`applied ${name}`);
    });
  }
  return applied;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = createPool(loadConfig().DATABASE_URL);
  migrate(db, console.log)
    .then((a) => console.log(a.length ? `done (${a.length} applied)` : "up to date"))
    .finally(() => db.end());
}
