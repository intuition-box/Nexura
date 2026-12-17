import { intuitionMainnet, intuitionTestnet } from "@/lib/chain";
import { DEV_ACCESS_ON } from "@/lib/devAccess";
import { getNetwork } from "@/lib/runtimeNetwork";

type Network = "testnet" | "mainnet";

let current: Network = DEV_ACCESS_ON ? "testnet" : getNetwork();

export const graphNetwork = () => current;
export const setGraphNetwork = (n: unknown) => { if (n === "testnet" || n === "mainnet") current = n; };
export const graphChain = () => (current === "mainnet" ? intuitionMainnet : intuitionTestnet);
export const graphSymbol = () => graphChain().nativeCurrency.symbol;
export const graphMultivault = (): `0x${string}` =>
  current === "mainnet" ? "0x6E35cF57A41fA15eA0EaE9C33e751b01A784Fe7e" : "0x2Ece8D4dEdcB9918A398528f3fa4688b1d2CAB91";
