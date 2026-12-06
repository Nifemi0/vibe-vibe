import { getAddress } from "viem";
import { createSiweMessage } from "viem/siwe";
import { ApiError, call } from "./api";

/**
 * Wallet sign-in: Sign-In with Ethereum (EIP-4361) against apps/api.
 * Uses whatever injected wallet the browser has (MetaMask, Rabby, Coinbase Wallet, a wallet
 * app's in-app browser). The signature only proves you own the address: it is not a
 * transaction, costs no gas and moves no funds.
 */

interface Eip1193 {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}

function injected(): Eip1193 | null {
  return ((window as unknown as { ethereum?: Eip1193 }).ethereum ?? null) as Eip1193 | null;
}

export function hasWallet(): boolean {
  return injected() !== null;
}

export interface Auth {
  token: string;
  address: string;
}

const KEY = "dd:auth:v1";

export function loadAuth(): Auth | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Auth) : null;
  } catch {
    return null;
  }
}

export function saveAuth(a: Auth | null): void {
  if (a) localStorage.setItem(KEY, JSON.stringify(a));
  else localStorage.removeItem(KEY);
}

export function shortAddress(a: string): string {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export async function signIn(): Promise<Auth> {
  const eth = injected();
  if (!eth) throw new ApiError(0, "no_wallet", "No wallet found. Install MetaMask or Rabby, or open this page in your wallet app's browser.");
  let accounts: string[];
  try {
    accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
  } catch {
    throw new ApiError(0, "rejected", "Wallet connection was cancelled");
  }
  const address = getAddress(accounts[0] ?? "0x");
  const n = await call<{ nonce: string; domain: string; uri: string; chainId: number }>("POST", "/auth/nonce", null);
  const message = createSiweMessage({
    domain: n.domain,
    uri: n.uri,
    address,
    chainId: n.chainId,
    nonce: n.nonce,
    version: "1",
    statement: "Sign in to Degen Descent. This is not a transaction and costs nothing.",
    issuedAt: new Date(),
  });
  let signature: string;
  try {
    signature = (await eth.request({ method: "personal_sign", params: [message, address] })) as string;
  } catch {
    throw new ApiError(0, "rejected", "Signature was cancelled");
  }
  const r = await call<{ token: string; address: string }>("POST", "/auth/verify", null, { message, signature });
  const auth = { token: r.token, address: r.address };
  saveAuth(auth);
  return auth;
}

export interface MySeason {
  season: number;
  points: number;
  rank: number | null;
  tier: string;
}

export interface Me {
  address: string;
  vibe: number;
  /** Highest Ascension this player may pick for a ranked run. */
  ascensionUnlocked: number;
  /** This season's Season Points and place (null if the server didn't answer). */
  season: MySeason | null;
  /** Locker items earned on the server (season tiers, events, finishes). */
  items: string[];
}

/** Check a stored session; returns null (and forgets it) when it has expired. */
export async function fetchMe(auth: Auth): Promise<Me | null> {
  try {
    const me = await call<{ address: string; vibe: number | { balance: number }; ascensionUnlocked?: number }>("GET", "/me", auth.token);
    const vibe = typeof me.vibe === "number" ? me.vibe : (me.vibe?.balance ?? 0);
    const [season, locker] = await Promise.all([
      call<MySeason>("GET", "/me/season", auth.token).catch(() => null),
      call<{ items: { id: string }[] }>("GET", "/me/locker", auth.token).catch(() => null),
    ]);
    return { address: me.address, vibe, ascensionUnlocked: me.ascensionUnlocked ?? 0, season, items: locker?.items.map((i) => i.id) ?? [] };
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      saveAuth(null);
      return null;
    }
    throw e;
  }
}
