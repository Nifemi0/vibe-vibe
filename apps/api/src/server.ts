import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { migrate } from "./db/migrate.js";
import { createPool } from "./db/pool.js";
import { priceSourceFromConfig } from "./market/fromConfig.js";

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
await migrate(db, (m) => console.log(`[migrate] ${m}`));
const app = buildApp({ config, db, prices: priceSourceFromConfig(config), logger: true });
await app.listen({ port: config.PORT, host: config.HOST });

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    void app.close().then(() => db.end()).then(() => process.exit(0));
  });
}
