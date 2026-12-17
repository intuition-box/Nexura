"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CircleUserRound, Compass, Home, Megaphone, Plus } from "lucide-react";
import { readUrlParam, useUrlState, writeUrlParam } from "@/hooks/use-url-state";
import { OpenPageButton, OpinionPage, PersonPage, ProjectPage } from "@/components/socialGraph/pages";
import { StakeModal } from "@/components/socialGraph/stake";
import { NodeField } from "@/components/socialGraph/nodefield";
import { GraphProvider, useGraph } from "@/components/socialGraph/context";
import { Avatar, FONT, LABEL, ScoreChip, SidePanel, compactNum, trustAmount, useLoad, useScores } from "@/components/socialGraph/kit";
import { pageOpinions } from "@/lib/socialGraph/paged";
import { MyProfileTab, PeopleTab, ProjectsTab } from "@/components/socialGraph/tabs";
import { OpinionTable } from "@/components/socialGraph/lists";
import { HomeView } from "@/components/socialGraph/home";
import OpinionPanel from "@/components/socialGraph/OpinionPanel";
import { OpportunityDetail, OpportunitiesTab } from "@/components/socialGraph/campaigns";
import ProjectPanel from "@/components/socialGraph/ProjectPanel";
import PersonPanel from "@/components/socialGraph/PersonPanel";
import ListProjectModal from "@/components/socialGraph/ListProjectModal";

const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const TABS = ["feed", "people", "projects", "opinions", "opportunities", "profile", "person", "project", "opinion"] as const;
type Tab = (typeof TABS)[number];
const DISCOVER = ["people", "projects", "opinions"] as const;
const inDiscover = (t: Tab) => (DISCOVER as readonly Tab[]).includes(t);
const NAV: { id: Tab; label: string; icon: typeof Compass; on: (t: Tab) => boolean }[] = [
  { id: "feed", label: "Feed", icon: Home, on: (t) => t === "feed" },
  { id: "people", label: "Discover", icon: Compass, on: inDiscover },
  { id: "opportunities", label: "Opportunities", icon: Megaphone, on: (t) => t === "opportunities" },
];

export default function SocialGraphPage() {
  return (
    <GraphProvider>
      <Workspace />
    </GraphProvider>
  );
}

function Workspace() {
  const g = useGraph();
  const [tab, setTab] = useUrlState<Tab>("tab", "feed", TABS);
  useEffect(() => { document.body.classList.add("social-graph-page"); return () => document.body.classList.remove("social-graph-page"); }, []);
  const [pageId, setPageId] = useState<string | null>(null);
  const [from, setFrom] = useState<Tab>("feed");
  useEffect(() => setPageId(readUrlParam("id")), []);
  const openPage = (kind: "person" | "project" | "opinion", id: string) => {
    if (tab !== "person" && tab !== "project" && tab !== "opinion") setFrom(tab);
    setPageId(id);
    writeUrlParam("id", id);
    g.closePanel();
    setTab(kind);
    document.querySelector("main")?.scrollTo({ top: 0 });
  };
  const back = () => { writeUrlParam("id", null); setPageId(null); setTab(from); };

  return (
    <div style={FONT} className="text-[#1c2533]" data-testid="social-graph-page">
      <NodeField />
      <div className="relative z-[1] mx-auto w-full max-w-[1240px] px-4 pb-[96px] md:px-[28px] md:pb-[40px]">
      <header className="sticky top-0 z-20 -mx-4 mb-[12px] border-b-[0.833px] border-[#ebe8f1] bg-[#f8f7f4]/90 px-4 backdrop-blur-md md:-mx-[28px] md:px-[28px]">
        <div className="flex flex-wrap items-end gap-x-[12px] gap-y-[8px] pt-[8px]">
          <nav className="-mb-[0.833px] hidden min-w-0 max-w-full gap-[2px] md:flex" aria-label="Social graph">
            {NAV.map(({ id, label, icon: Icon, on }) => (
              <button key={id} type="button" onClick={() => setTab(id)} aria-current={on(tab) ? "page" : undefined}
                className={`flex shrink-0 items-center gap-[6px] border-b-[2px] px-[12px] pb-[10px] pt-[6px] text-[14px] font-semibold transition ${on(tab) ? "border-[#8b3efe] text-[#8b3efe]" : "border-transparent text-[#6b6780] hover:text-[#1c2533]"}`}>
                <Icon className="size-[16px]" />{label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-[8px] pb-[6px] [&_button]:!min-h-[34px] [&_input]:!h-[34px]">
            <MeChip onOpen={() => setTab("profile")} />
          </div>
        </div>
        {g.me && g.signedInAs && g.me !== g.signedInAs && (
          <p className="mt-[10px] rounded-[10px] bg-[rgba(245,158,11,0.12)] px-[12px] py-[8px] text-[12px] text-[#8a5a00]">Wallet <b>{shortAddr(g.me)}</b> is not your Nexura account <b>{shortAddr(g.signedInAs)}</b></p>
        )}
      </header>

      {g.me && tab === "profile" && <YouStrip onOpen={() => setTab("profile")} />}
      {inDiscover(tab) && (
        <div className="mb-[16px] flex flex-wrap items-center justify-between gap-[12px] px-[4px]">
          <h1 className="text-[28px] font-semibold leading-[32px] tracking-[-0.8px]">Discover</h1>
          <div className="flex flex-wrap items-center gap-[8px]">
            <div className="flex rounded-full border-[0.833px] border-[#ebe8f1] bg-white p-[4px]">
              {DISCOVER.map((d) => (
                <button key={d} type="button" onClick={() => setTab(d)} aria-current={tab === d ? "page" : undefined}
                  className={`rounded-full px-[16px] py-[7px] text-[14px] font-semibold capitalize transition ${tab === d ? "bg-[#8b3efe] text-white" : "text-[#6b6780] hover:text-[#1c2533]"}`}>{d}</button>
              ))}
            </div>
            {tab === "projects" && <button type="button" onClick={() => g.openList()} className="inline-flex min-h-[42px] items-center gap-[8px] rounded-full bg-[#8b3efe] px-[18px] text-[14px] font-semibold text-white transition hover:bg-[#7c2ff0]"><Plus className="size-[16px]" />List a project</button>}
          </div>
        </div>
      )}
      {HEADS[tab] && (
        <div className="mb-[16px] flex flex-wrap items-end justify-between gap-[12px] px-[4px]">
          <h1 className="text-[28px] font-semibold leading-[32px] tracking-[-0.8px]">{HEADS[tab]}</h1>
        </div>
      )}
      <div className="contents">
      {tab === "feed" && <HomeView goTo={setTab} />}
      {tab === "opportunities" && <OpportunitiesTab />}
      {tab === "people" && <PeopleTab />}
      {tab === "projects" && <ProjectsTab />}
      {tab === "profile" && <MyProfileTab />}
      {tab === "opinions" && <OpinionTable />}
      {tab === "person" && pageId && <PersonPage key={pageId} address={pageId} onBack={back} />}
      {tab === "project" && pageId && <ProjectPage key={pageId} id={pageId} onBack={back} />}
      {tab === "opinion" && pageId && <OpinionPage key={pageId} id={pageId} onBack={back} />}
      </div>

      <SidePanel narrow={!g.panel && !!g.opportunity} open={!!g.panel || !!g.opportunity} onClose={g.panel ? g.closePanel : g.closeOpportunity} label={g.panel?.kind === "project" ? "Project" : g.panel?.kind === "opinion" ? "Opinion" : g.panel ? "Person" : "Opportunity"}>
        {!g.panel && g.opportunity && <OpportunityDetail key={g.opportunity} id={g.opportunity} />}
        {g.panel?.kind === "opinion" && <><OpenPageButton onOpen={() => openPage("opinion", (g.panel as { id: string }).id)} /><OpinionPanel key={g.panel.id} id={g.panel.id} /></>}
        {g.panel?.kind === "project" && <><OpenPageButton onOpen={() => openPage("project", (g.panel as { id: string }).id)} /><ProjectPanel key={g.panel.id} id={g.panel.id} /></>}
        {g.panel?.kind === "person" && <><OpenPageButton onOpen={() => openPage("person", (g.panel as { address: string }).address)} /><PersonPanel key={g.panel.address} address={g.panel.address} /></>}
      </SidePanel>
      <nav aria-label="Social graph" className="fixed inset-x-0 bottom-0 z-30 flex border-t-[0.833px] border-[#ebe8f1] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {[...NAV, { id: "profile" as Tab, label: "Profile", icon: CircleUserRound, on: (t: Tab) => t === "profile" }].map(({ id, label, icon: Icon, on }) => (
          <button key={id} type="button" onClick={() => (id === "profile" && !g.me ? g.connect() : setTab(id))} aria-current={on(tab) ? "page" : undefined}
            className={`flex flex-1 flex-col items-center gap-[3px] py-[9px] text-[11px] font-semibold transition ${on(tab) ? "text-[#8b3efe]" : "text-[#6b6780]"}`}>
            <Icon className="size-[20px]" />{label}
          </button>
        ))}
      </nav>
      {g.listOpen && <ListProjectModal />}
      <StakeModal />
      </div>
    </div>
  );
}

const HEADS: Partial<Record<Tab, string>> = {
  opportunities: "Opportunities",
};

function YouStrip({ onOpen }: { onOpen: () => void }) {
  const g = useGraph();
  const score = useScores(g.me ? [g.me] : []);
  const about = useLoad(async () => (g.me ? (await pageOpinions({ filter: "aboutMe", sort: "newest", search: "", offset: 0, me: g.me, circle: [...g.circle] })).total : null), [g.me]);
  const trusts = g.myTrust?.trusts ?? [], trustedBy = g.myTrust?.trustedBy ?? [];
  const staked = trusts.reduce((t, p) => t + p.staked, 0);
  const s = score(g.me!);
  const value = (g.positions ?? []).reduce((t, p) => t + p.value, 0);
  const dep = (g.positions ?? []).reduce((t, p) => t + p.deposited, 0);
  const pnl = (g.positions ?? []).reduce((t, p) => t + p.pnl, 0);
  const items: [string, ReactNode][] = [
    ["Positions", g.positions ? <>{compactNum(value)} <small>TRUST</small></> : "…"],
    ["P&L", g.positions ? <span className={pnl > 0.00001 ? "text-[#0b8a6a]" : pnl < -0.00001 ? "text-[#c2414a]" : ""}>{pnl > 0 ? "+" : ""}{pnl.toFixed(3)} <small>{dep ? `${pnl > 0 ? "+" : ""}${((pnl / dep) * 100).toFixed(1)}%` : ""}</small></span> : "…"],
    ["Staked on trust", <>{compactNum(staked)} <small>TRUST</small></>],
    ["You trust", g.myTrust ? trusts.length : "…"],
    ["Trust you", g.myTrust ? trustedBy.length : "…"],
    ["Opinions about you", about.data ?? "…"],
    ["Nexura score", s?.nexuraScore != null ? `${s.nexuraScore}%` : s === undefined ? "…" : "None yet"],
  ];
  return (
    <button type="button" onClick={onOpen} className="mb-[12px] grid w-full grid-cols-2 gap-x-[16px] gap-y-[6px] glass-card rounded-full px-[24px] py-[8px] text-left transition hover:bg-white/75 sm:grid-cols-4 lg:grid-cols-7">
      {items.map(([label, value], i) => (
        <span key={label} className={`min-w-0 ${i ? "lg:border-l-[0.833px] lg:border-[rgba(28,37,51,0.08)] lg:pl-[18px]" : ""}`}>
          <span className={`block truncate ${LABEL}`}>{label}</span>
          <span className="block truncate text-[14px] font-semibold tabular-nums tracking-[-0.3px] [&_small]:text-[10px] [&_small]:font-medium [&_small]:tracking-[0.08em] [&_small]:text-[#8a86a0]">{value}</span>
        </span>
      ))}
    </button>
  );
}


function MeChip({ onOpen }: { onOpen: () => void }) {
  const g = useGraph();
  const score = useScores(g.me ? [g.me] : []);
  if (!g.me) return <button type="button" onClick={g.connect} className="min-h-[40px] rounded-full border-[0.833px] border-[#ebe8f1] bg-white px-[16px] text-[14px] font-semibold hover:bg-[#f7f4fe]">Connect wallet</button>;
  return (
    <button type="button" onClick={() => onOpen()} title={`Your profile · wallet ${g.me}`}
      className="flex items-center gap-[8px] rounded-full border-[0.833px] border-[#ebe8f1] bg-white py-[4px] pl-[4px] pr-[12px] hover:border-[#8b3efe]">
      <Avatar name={g.me} seed={g.me} size={32} />
      <span className="hidden text-left sm:block">
        <span className="block text-[13px] font-semibold leading-[16px]">You</span>
        <span className="block text-[11px] leading-[14px] text-[#6b6780]">{g.balance ? `${trustAmount(g.balance.amount)} ${g.balance.symbol}` : "…"}</span>
      </span>
      <ScoreChip score={score(g.me)} />
    </button>
  );
}

