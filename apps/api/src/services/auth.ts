import { SignJWT, jwtVerify } from "jose";
import { getAddress, isAddress, verifyMessage, type Hex } from "viem";
import { generateSiweNonce, parseSiweMessage, validateSiweMessage } from "viem/siwe";
import type { Config } from "../config.js";
import type { Queryable } from "../db/pool.js";
import { HttpError, unauthorized } from "../errors.js";

const NONCE_TTL_MS = 10 * 60 * 1000;

export interface Session {
  playerId: number;
  address: string;
}

export async function issueNonce(db: Queryable, now = new Date()): Promise<{ nonce: string; expiresAt: string }> {
  const nonce = generateSiweNonce();
  const expiresAt = new Date(now.getTime() + NONCE_TTL_MS);
  // Sweep old nonces so unauthenticated calls can't grow the table forever.
  await db.query("DELETE FROM siwe_nonces WHERE expires_at < $1", [new Date(now.getTime() - NONCE_TTL_MS)]);
  await db.query("INSERT INTO siwe_nonces (nonce, expires_at) VALUES ($1, $2)", [nonce, expiresAt]);
  return { nonce, expiresAt: expiresAt.toISOString() };
}

const bad = (msg: string) => new HttpError(401, "siwe_invalid", msg);

/**
 * Verify a Sign-In with Ethereum (EIP-4361) message and signature, burn its nonce,
 * and return the signed-in player (created on first sign-in).
 * Signatures are checked as EOA signatures (ecrecover).
 */
export async function verifySiwe(
  db: Queryable,
  cfg: Pick<Config, "SIWE_DOMAIN" | "SIWE_URI" | "CHAIN_ID">,
  message: string,
  signature: string,
  now = new Date(),
): Promise<Session> {
  let parsed: ReturnType<typeof parseSiweMessage>;
  try {
    parsed = parseSiweMessage(message);
  } catch {
    throw bad("Malformed SIWE message");
  }
  if (!parsed.address || !isAddress(parsed.address)) throw bad("Missing address");
  if (!parsed.nonce) throw bad("Missing nonce");
  if (parsed.chainId !== cfg.CHAIN_ID) throw bad(`Wrong chain (expected ${cfg.CHAIN_ID})`);
  if (parsed.uri !== cfg.SIWE_URI) throw bad("Wrong URI");
  if (!validateSiweMessage({ message: parsed, domain: cfg.SIWE_DOMAIN, time: now })) {
    throw bad("Message is expired, not yet valid, or for another domain");
  }

  let valid = false;
  try {
    valid = await verifyMessage({ address: parsed.address, message, signature: signature as Hex });
  } catch {
    valid = false;
  }
  if (!valid) throw bad("Signature does not match address");

  const used = await db.query(
    "UPDATE siwe_nonces SET used_at = $2 WHERE nonce = $1 AND used_at IS NULL AND expires_at > $2 RETURNING nonce",
    [parsed.nonce, now],
  );
  if (!used.rowCount) throw bad("Nonce is unknown, expired or already used");

  const address = getAddress(parsed.address).toLowerCase();
  const r = await db.query(
    `INSERT INTO players (address, last_login_at) VALUES ($1, $2)
     ON CONFLICT (address) DO UPDATE SET last_login_at = EXCLUDED.last_login_at
     RETURNING id`,
    [address, now],
  );
  return { playerId: r.rows[0].id as number, address };
}

function key(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function issueToken(cfg: Pick<Config, "JWT_SECRET" | "SESSION_TTL_HOURS">, s: Session): Promise<string> {
  return new SignJWT({ addr: s.address })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(s.playerId))
    .setIssuedAt()
    .setExpirationTime(`${cfg.SESSION_TTL_HOURS}h`)
    .setIssuer("degen-descent")
    .sign(key(cfg.JWT_SECRET));
}

export async function verifyToken(cfg: Pick<Config, "JWT_SECRET">, token: string): Promise<Session> {
  try {
    const { payload } = await jwtVerify(token, key(cfg.JWT_SECRET), { issuer: "degen-descent", algorithms: ["HS256"] });
    const playerId = Number(payload.sub);
    if (!Number.isSafeInteger(playerId) || typeof payload.addr !== "string") throw new Error("bad claims");
    return { playerId, address: payload.addr };
  } catch {
    throw unauthorized("Session expired or invalid");
  }
}
