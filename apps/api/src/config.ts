import { randomBytes } from "node:crypto";
import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().int().default(8787),
  HOST: z.string().default("0.0.0.0"),
  DATABASE_URL: z.string().default("postgres://degen:degen@localhost:5432/degen"),
  /** HMAC secret for session tokens, 32+ chars. Required unless NODE_ENV is development or test. */
  JWT_SECRET: z.string().min(32).optional(),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(24 * 7),
  /** SIWE: the domain and URI the front end signs for. */
  SIWE_DOMAIN: z.string().default("localhost:3000"),
  SIWE_URI: z.string().default("http://localhost:3000"),
  /** Robinhood Chain mainnet is 4663, testnet 46630. */
  CHAIN_ID: z.coerce.number().int().default(4663),
  RPC_URL: z.string().default("https://rpc.mainnet.chain.robinhood.com"),
  /**
   * "chainlink" (real Robinhood Chain prices) or "stub" (deterministic fake prices).
   * Defaults to chainlink when NODE_ENV is production, stub otherwise (dev and tests).
   */
  PRICE_SOURCE: z.enum(["stub", "chainlink"]).optional(),
  /** JSON array [{"symbol":"NVDA","sector":"tech","address":"0x..."}]. Empty: the built-in mainnet basket. */
  CHAINLINK_FEEDS: z.string().default(""),
  /** Vercel Cron sends this as a bearer token to /cron/daily. The cron route is off when unset. */
  CRON_SECRET: z.string().min(16).optional(),
  /** Bearer token for /admin routes. Admin routes are disabled when unset. */
  ADMIN_TOKEN: z.string().optional(),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  NODE_ENV: z.string().default("development"),
  /** Behind a load balancer: "true" or the proxy IPs/CIDRs, so rate limits see real client IPs. */
  TRUST_PROXY: z.string().default(""),
  /** Requests per minute per IP. Sign-in endpoints get a fifth of this. 0 turns limits off. */
  RATE_LIMIT_PER_MIN: z.coerce.number().int().min(0).default(300),
});

export type Config = Omit<z.infer<typeof schema>, "JWT_SECRET" | "PRICE_SOURCE"> & { JWT_SECRET: string; PRICE_SOURCE: "stub" | "chainlink" };

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const cfg = schema.parse(env);
  let secret = cfg.JWT_SECRET;
  if (!secret) {
    // Never fall back to a shared, well-known secret: anyone could forge sessions.
    if (cfg.NODE_ENV !== "development" && cfg.NODE_ENV !== "test") throw new Error("Set JWT_SECRET (32+ random characters)");
    secret = randomBytes(32).toString("hex");
  }
  const PRICE_SOURCE = cfg.PRICE_SOURCE ?? (cfg.NODE_ENV === "production" ? "chainlink" : "stub");
  return { ...cfg, JWT_SECRET: secret, PRICE_SOURCE };
}
