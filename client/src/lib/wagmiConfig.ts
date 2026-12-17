import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import chain, { getChain, intuitionMainnet, intuitionTestnet } from "./chain";
import { DEV_ACCESS_ON } from "./devAccess";

const chainsFor = (first: typeof chain) => (DEV_ACCESS_ON ? [first, first.id === intuitionMainnet.id ? intuitionTestnet : intuitionMainnet] as const : [first] as const);

const walletConnectProjectId =
  process.env.NEXT_PUBLIC_REOWN_PROJECT_ID || "PLACEHOLDER";

export const wagmiConfig = getDefaultConfig({
  appName: "Nexura",
  projectId: walletConnectProjectId,
  chains: chainsFor(chain),
});

let activeConfig: ReturnType<typeof getDefaultConfig> = wagmiConfig;

export const buildWagmiConfig = () => {
  activeConfig = getDefaultConfig({
    appName: "Nexura",
    projectId: walletConnectProjectId,
    chains: chainsFor(getChain()),
  });
  return activeConfig;
};

export const getActiveWagmiConfig = () => activeConfig;
