import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().int().default(8787),
  HOST: z.string().default("0.0.0.0"),
  DATABASE_URL: z.string().default("postgres://degen:degen@localhost:5432/degen"),
  /** HMAC secret for session tokens. Must be set (32+ chars) in production. */
  JWT_SECRET: z.string().min(32).default("dev-only-secret-change-me-dev-only-secret"),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(24 * 7),
  /** SIWE: the domain and URI the front end signs for. */
  SIWE_DOMAIN: z.string().default("localhost:5173"),
  SIWE_URI: z.string().default("http://localhost:5173"),
  /** Robinhood Chain mainnet is 4663, testnet 46630. */
  CHAIN_ID: z.coerce.number().int().default(4663),
  RPC_URL: z.string().default("https://rpc.mainnet.chain.robinhood.com"),
  /** "stub" (deterministic fake prices) or "chainlink" (reads CHAINLINK_FEEDS on RPC_URL). */
  PRICE_SOURCE: z.enum(["stub", "chainlink"]).default("stub"),
  /** JSON array: [{"symbol":"NVDA","sector":"tech","address":"0x..."}] */
  CHAINLINK_FEEDS: z.string().default("[]"),
  /** Bearer token for /admin routes. Admin routes are disabled when unset. */
  ADMIN_TOKEN: z.string().optional(),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  NODE_ENV: z.string().default("development"),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const cfg = schema.parse(env);
  if (cfg.NODE_ENV === "production" && cfg.JWT_SECRET.startsWith("dev-only")) {
    throw new Error("Set JWT_SECRET in production");
  }
  return cfg;
}
