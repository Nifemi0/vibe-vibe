import pg from "pg";

export type Db = pg.Pool;
export type Queryable = pg.Pool | pg.PoolClient;

// Return DATE columns as plain 'YYYY-MM-DD' strings instead of local-time Date objects.
pg.types.setTypeParser(1082, (v: string) => v);
// BIGINT ids fit comfortably in a JS number for this app.
pg.types.setTypeParser(20, (v: string) => Number(v));

export function createPool(url: string): Db {
  return new pg.Pool({ connectionString: url, max: 10 });
}

export async function withTx<T>(db: Db, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
