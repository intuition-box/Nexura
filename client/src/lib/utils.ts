import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { getPublicClient } from "./viem";
import { Address, WalletClient } from "viem";
import { getMultivaultAddress, PROXY_FEE_CONTRACT, MULTIVAULT_ABI } from "./constants";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
};

/** The text a wallet signs to sign in. It names this site, so a signature collected elsewhere can't be used here. */
export function walletLoginMessage(address: string): string {
  const domain = typeof window !== "undefined" ? window.location.host : "";
  return `Nexura Wallet Login\nDomain: ${domain}\nAddress: ${address}\nNonce: ${Date.now()}`;
}

/** Adds a fresh random `state` to an OAuth link and remembers it in this tab, so a returning sign-in can be checked. */
export function withOAuthState(url: string, key: string): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const state = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  try { sessionStorage.setItem(`nexura:oauth:${key}`, state); } catch { /* storage blocked: the check below will refuse */ }
  return `${url}&state=${state}`;
}

/** True when the returned `state` is the one this tab started with (re-checks of the same value in this tab also pass). */
export function takeOAuthState(key: string, returned: string | null): boolean {
  if (!returned) return false;
  try {
    const okKey = `nexura:oauth-ok:${key}`;
    if (sessionStorage.getItem(okKey) === returned) return true;
    const expected = sessionStorage.getItem(`nexura:oauth:${key}`);
    sessionStorage.removeItem(`nexura:oauth:${key}`);
    if (!expected || expected !== returned) return false;
    sessionStorage.setItem(okKey, returned);
    return true;
  } catch {
    return false;
  }
}

/** Only http(s) links leave the app; anything else (javascript:, data:, vbscript:) becomes no link. Bare domains get https://. */
export function safeHref(raw: unknown, base = "https://"): string | undefined {
  const v = typeof raw === "string" ? raw.trim() : "";
  if (!v) return undefined;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `${base}${v.replace(/^\/+/, "")}`;
  try {
    const u = new URL(candidate);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : undefined;
  } catch {
    return undefined;
  }
}

export const formatNumber = (amount: number, place = "") => {
  if (amount >= 1_000_000_000_000) return (amount / 1_000_000_000_000).toFixed(1).replace(/\.0$/, "") + "T";
  if (amount >= 1_000_000_000) return (amount / 1_000_000_000).toFixed(1).replace(/\.0$/, "") + "B";
  if (amount >= 1_000_000) return (amount / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
  if (amount >= 1_000) return (amount / 1_000).toFixed(1).replace(/\.0$/, "") + "K";
  if (amount < 1_000) {
    if (place === "") return amount.toFixed(2);
  };
  return amount.toString();
};

export const getIntuitionNetworkParams = (isTestnet: boolean, chainId: string) => {
  return [{
		chainId,
		chainName: `Intuition ${isTestnet ? "Testnet" : "Mainnet"}`,
		nativeCurrency: {
			name: "Trust",
			symbol: "TRUST",
			decimals: 18,
		},
		rpcUrls: [
			isTestnet
				? "https://testnet.rpc.intuition.systems"
				: "https://rpc.intuition.systems",
		],
		blockExplorerUrls: [
			isTestnet
				? "https://testnet.explorer.intuition.systems"
				: "https://explorer.intuition.systems",
		],
	}];
};

export const allowToDeposit = async (walletClient: WalletClient, account: Address) => {
  try {
    const publicClient = getPublicClient();

    const { request } = await publicClient.simulateContract({
      abi: MULTIVAULT_ABI,
      address: getMultivaultAddress(),
      args: [PROXY_FEE_CONTRACT, 3],
      functionName: "approve",
      account
    });

    await walletClient.writeContract(request);
  } catch (error: any) {
    throw new Error(error.message);
  }
}