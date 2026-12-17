"use client";

import { graphChain, graphNetwork, graphSymbol, setGraphNetwork } from "@/lib/socialGraph/network";
import { useAccount } from "wagmi";
import { intuitionMainnet, intuitionTestnet } from "@/lib/chain";
import { DEV_ACCESS_ON } from "@/lib/devAccess";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { formatEther, getAddress, isAddress } from "viem";
import { graphPublicClient } from "@/lib/socialGraph/actions";
import { useWallet } from "@/hooks/use-wallet";
import { readUrlParam, writeUrlParam } from "@/hooks/use-url-state";
import { CHECKER } from "@/lib/socialGraph/config";
import { getTrust, getVerifiedMembers, graphConfig, listProjects, myPositions, type Person, type Position, type Project } from "@/lib/socialGraph/graph";
import { Loading, loadCampaigns, useLoad, type CampaignSummary } from "./kit";

export type Panel = { kind: "project"; id: string } | { kind: "person"; address: string } | { kind: "opinion"; id: string } | null;

type Graph = {
  me: string | null;
  isChecker: boolean;
  balance: { amount: number; symbol: string } | null;
  signedInAs: string | null;
  connect: () => void;
  circle: Set<string>;
  myTrust: { trusts: Person[]; trustedBy: Person[] } | null;
  projects: Project[] | null;
  projectsLoading: boolean;
  projectsError: string | null;
  campaigns: Map<string, CampaignSummary>;
  verified: Set<string>;
  panel: Panel;
  openProject: (id: string) => void;
  openPerson: (address: string) => void;
  openOpinion: (tripleId: string) => void;
  opportunity: string | null;
  openCampaign: (id: string) => void;
  closeOpportunity: () => void;
  closePanel: () => void;
  listOpen: { website?: string } | null;
  openList: (prefill?: { website?: string }) => void;
  closeList: () => void;
  refresh: () => void;
  positions: Position[] | null;
  positionsFor: (...terms: string[]) => Position[];
  stake: StakeRequest | null;
  openStake: (req: StakeRequest) => void;
  closeStake: () => void;
};

export type StakeRequest = {
  kind: "trust" | "opinion" | "recommend" | "info" | "sponsor";
  title: string; claim?: string;
  subject?: { person?: string; projectId?: string; name: string; image?: string };
  terms: { for: string; against?: string; alias?: string[] };
  side?: "for" | "against"; mode?: "buy" | "sell"; curve?: 1 | 2;
  run: (side: "for" | "against", curve: 1 | 2, amount: string) => Promise<unknown>;
  sell?: (side: "for" | "against", curve: 1 | 2, part: number) => Promise<unknown>;
  done: (side: "for" | "against") => string;
  onDone?: () => void;
};

const Ctx = createContext<Graph | null>(null);
export const useGraph = () => {
  const g = useContext(Ctx);
  if (!g) throw new Error("useGraph outside GraphProvider");
  return g;
};

const initialPanel = (): Panel => {
  const p = readUrlParam("project");
  if (p && /^0x[0-9a-f]{64}$/i.test(p)) return { kind: "project", id: p };
  const o = readUrlParam("opinion");
  if (o && /^0x[0-9a-f]{64}$/i.test(o)) return { kind: "opinion", id: o };
  const a = readUrlParam("person");
  if (a && isAddress(a)) return { kind: "person", address: getAddress(a) };
  return null;
};

type BrowserWallet = { account: string | null; chainId: number | null };
function useBrowserWallet(): BrowserWallet {
  const [state, setState] = useState<BrowserWallet>({ account: null, chainId: null });
  useEffect(() => {
    const eth = (window as any).ethereum;
    if (!eth?.request) return;
    let live = true;
    const read = async () => {
      try {
        const [accounts, chain] = await Promise.all([eth.request({ method: "eth_accounts" }), eth.request({ method: "eth_chainId" })]);
        const a = accounts?.[0];
        if (live) setState({ account: typeof a === "string" && isAddress(a) ? getAddress(a) : null, chainId: chain ? Number.parseInt(String(chain), 16) : null });
      } catch {}
    };
    void read();
    eth.on?.("accountsChanged", read);
    eth.on?.("chainChanged", read);
    return () => { live = false; eth.removeListener?.("accountsChanged", read); eth.removeListener?.("chainChanged", read); };
  }, []);
  return state;
}

export function GraphProvider({ children }: { children: ReactNode }) {
  const cfg = useLoad(graphConfig, []);
  const { chainId: wagmiChain } = useAccount();
  const browser = useBrowserWallet();
  if (cfg.loading && !cfg.data) return <Loading />;
  const chainId = wagmiChain ?? browser.chainId;
  if (DEV_ACCESS_ON && chainId === intuitionTestnet.id) setGraphNetwork("testnet");
  else if (DEV_ACCESS_ON && chainId === intuitionMainnet.id) setGraphNetwork("mainnet");
  return <GraphState key={graphNetwork()} browserAccount={browser.account}>{children}</GraphState>;
}

function GraphState({ children, browserAccount }: { children: ReactNode; browserAccount: string | null }) {
  const { address, connectWallet } = useWallet();
  const [signedIn, setSignedIn] = useState<string | null>(null);
  useEffect(() => {
    const read = () => { try { const a = JSON.parse(localStorage.getItem("nexura:wallet") ?? "null")?.address; setSignedIn(typeof a === "string" && isAddress(a) ? getAddress(a) : null); } catch { setSignedIn(null); } };
    read();
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, [address]);
  const live = address && isAddress(address) ? getAddress(address) : null;
  const me = live ?? browserAccount ?? signedIn;
  const [panel, setPanel] = useState<Panel>(initialPanel);
  const [listOpen, setListOpen] = useState<{ website?: string } | null>(null);
  const [opportunity, setOpportunity] = useState<string | null>(() => { const c = readUrlParam("campaign"); return c && /^[0-9a-f]{24}$/i.test(c) ? c : null; });
  const openOpportunity = useCallback((id: string | null) => {
    setOpportunity(id);
    writeUrlParam("campaign", id);
    if (!id) writeUrlParam("invite", null);
  }, []);

  const projects = useLoad(listProjects, []);
  const [balance, setBalance] = useState<{ amount: number; symbol: string } | null>(null);
  const loadBalance = useCallback(async () => {
    if (!me) { setBalance(null); return; }
    try {
      const wei = await graphPublicClient().getBalance({ address: me as `0x${string}` });
      setBalance({ amount: Number(formatEther(wei)), symbol: graphSymbol() });
    } catch {}
  }, [me]);
  useEffect(() => {
    void loadBalance();
    const stop = graphPublicClient().watchBlockNumber({ pollingInterval: 3_000, emitOnBegin: false, onBlockNumber: () => void loadBalance(), onError: () => {} });
    const backup = setInterval(() => void loadBalance(), 10_000);
    const onFocus = () => void loadBalance();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => { stop(); clearInterval(backup); window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onFocus); };
  }, [loadBalance]);
  const trust = useLoad(async () => (me ? getTrust(me) : null), [me]);
  const campaigns = useLoad(loadCampaigns, []);
  const verified = useLoad(getVerifiedMembers, []);
  const positions = useLoad(async () => (me ? myPositions(me) : null), [me]);
  const [stake, setStake] = useState<StakeRequest | null>(null);
  const byTerm = useMemo(() => {
    const m = new Map<string, Position[]>();
    for (const p of positions.data ?? []) m.set(p.term.toLowerCase(), [...(m.get(p.term.toLowerCase()) ?? []), p]);
    return m;
  }, [positions.data]);

  const show = useCallback((p: Panel) => {
    setPanel(p);
    writeUrlParam("project", p?.kind === "project" ? p.id : null);
    writeUrlParam("person", p?.kind === "person" ? p.address : null);
    writeUrlParam("opinion", p?.kind === "opinion" ? p.id : null);
  }, []);

  const value = useMemo<Graph>(() => ({
    me,
    isChecker: !!me && me === CHECKER,
    balance,
    signedInAs: signedIn,
    connect: () => connectWallet(),
    circle: new Set(trust.data?.trusts.map((p) => p.address) ?? []),
    myTrust: trust.data ?? null,
    projects: projects.data,
    projectsLoading: projects.loading,
    projectsError: projects.error,
    campaigns: campaigns.data ?? new Map(),
    verified: verified.data ?? new Set(),
    panel,
    openProject: (id) => show({ kind: "project", id }),
    openPerson: (a) => show({ kind: "person", address: getAddress(a) }),
    openOpinion: (id) => show({ kind: "opinion", id }),
    opportunity,
    openCampaign: (id) => { show(null); openOpportunity(id); },
    closeOpportunity: () => openOpportunity(null),
    closePanel: () => show(null),
    listOpen,
    openList: (prefill) => (me ? setListOpen(prefill ?? {}) : connectWallet()),
    closeList: () => setListOpen(null),
    refresh: () => { void projects.reload(); void trust.reload(); void loadBalance(); void positions.reload(); },
    positions: positions.data ?? null,
    positionsFor: (...terms: string[]) => terms.flatMap((t) => byTerm.get(t.toLowerCase()) ?? []),
    stake,
    openStake: (req: StakeRequest) => (me ? setStake(req) : connectWallet()),
    closeStake: () => setStake(null),
  }), [positions.data, byTerm, stake, me, trust.data, projects.data, projects.loading, projects.error, campaigns.data, verified.data, panel, listOpen, show, opportunity, openOpportunity, balance, loadBalance, signedIn]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
