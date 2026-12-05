import { defineChain } from "viem";

/** Robinhood Chain (Arbitrum Orbit L2, ETH gas). */
export function robinhoodChain(id: number, rpcUrl: string) {
  return defineChain({
    id,
    name: id === 4663 ? "Robinhood Chain" : "Robinhood Chain Testnet",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  });
}
