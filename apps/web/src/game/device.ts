/**
 * What are we running on? Phones and the in-app browsers of crypto wallets (MetaMask, Coinbase,
 * Trust, Rainbow, OKX, Phantom, Rabby…) are often mid-range Android WebViews, so they get a
 * lighter render path: lower pixel ratio, smaller shadow maps, no MSAA, fewer particles.
 */
export type Quality = "high" | "low";

export interface DeviceInfo {
  touch: boolean;
  phone: boolean;
  /** Name of the wallet whose in-app browser we're inside, if any. */
  wallet: string | null;
  quality: Quality;
}

const WALLETS: [RegExp, string][] = [
  [/MetaMaskMobile/i, "MetaMask"],
  [/CoinbaseWallet|CoinbaseBrowser/i, "Coinbase Wallet"],
  [/Trust\/|TrustWallet/i, "Trust Wallet"],
  [/Rainbow/i, "Rainbow"],
  [/OKApp|OKEx/i, "OKX Wallet"],
  [/Phantom/i, "Phantom"],
  [/Rabby/i, "Rabby"],
  [/BitKeep|Bitget/i, "Bitget Wallet"],
  [/imToken/i, "imToken"],
  [/TokenPocket/i, "TokenPocket"],
];

let cached: DeviceInfo | null = null;

export function device(): DeviceInfo {
  if (cached) return cached;
  if (typeof window === "undefined") return { touch: false, phone: false, wallet: null, quality: "high" };
  const ua = navigator.userAgent;
  const touch = window.matchMedia?.("(pointer: coarse)").matches ?? "ontouchstart" in window;
  const phone = touch && Math.min(window.screen.width, window.screen.height) < 600;
  let wallet: string | null = null;
  for (const [re, name] of WALLETS) if (re.test(ua)) wallet = name;
  // Injected providers in mobile in-app browsers also flag themselves.
  const eth = (window as unknown as { ethereum?: Record<string, unknown> }).ethereum;
  if (!wallet && touch && eth) {
    if (eth.isMetaMask) wallet = "MetaMask";
    else if (eth.isCoinbaseWallet) wallet = "Coinbase Wallet";
    else if (eth.isTrust) wallet = "Trust Wallet";
    else if (eth.isRainbow) wallet = "Rainbow";
    else wallet = "Wallet";
  }
  const cores = navigator.hardwareConcurrency ?? 4;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4;
  const override = new URLSearchParams(window.location.search).get("quality");
  const quality: Quality = override === "high" || override === "low" ? override : phone || wallet || cores <= 4 || mem <= 3 ? "low" : "high";
  cached = { touch, phone, wallet, quality };
  return cached;
}
