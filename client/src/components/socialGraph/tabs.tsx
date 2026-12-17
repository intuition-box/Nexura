"use client";

import { Share2, ShieldCheck, TrendingUp } from "lucide-react";
import { useMemo, useState } from "react";
import { trustPerson, withdraw } from "@/lib/socialGraph/actions";
import { CHECKER } from "@/lib/socialGraph/config";
import { getActivity, hostOf, peopleLikeYou, type Project, type Suggestion } from "@/lib/socialGraph/graph";
import { pagePeople } from "@/lib/socialGraph/paged";
import { useGraph } from "./context";
import { useStake } from "./stake";
import { Card, Discover, type Tile } from "./discover";
import { HistoryCard, MarketRow } from "./pages";
import { accountAtomId } from "@/lib/socialGraph/config";
import { Feed } from "./feed";
import { MyInvites } from "./campaigns";
import { PeopleList, fmt } from "./lists";
import { AddOpinionButton, PersonRow, ProjectCard, RecommendedBy, TrustsYouBadge } from "./parts";
import PersonPanelBody from "./PersonPanel";
import {
  Avatar, AvatarStack, CheckMark, Empty, FilterRail, TrustChip, useCounts, GhostButton, ListBar, Loading, Notice, PrimaryButton, SectionTitle, TILE, Table,
  displayName, trustAmount, useAction, useLoad, useScores, type View,
} from "./kit";

function ConnectFirst({ what }: { what: string }) {
  const { connect } = useGraph();
  return <Empty action={<PrimaryButton onClick={connect}>Connect wallet</PrimaryButton>}>Connect your wallet to see {what}.</Empty>;
}


type Go = (tab: "people" | "projects" | "activity" | "opportunities" | "profile") => void;

export function OverviewTab({ goTo }: { goTo: Go }) {
  const g = useGraph();
  const top = useLoad(() => pagePeople({ filter: "all", sort: "trustMost", search: "", offset: 0, me: null, circle: [] }), []);
  const moving = useMemo(() => [...(g.projects ?? [])].filter((p) => p.recommenders.length).sort((a, b) => b.recommenders.length - a.recommenders.length || b.staked - a.staked).slice(0, 5), [g.projects]);
  const lead: Tile[] = [
    ...(g.me ? [{ key: "network", node: <YourNetwork top={top.data?.rows ?? []} /> }] : []),
    ...(top.loading || top.data?.rows.length ? [{ key: "trusted", node: <MostTrusted rows={top.data?.rows ?? []} loading={top.loading} onAll={() => goTo("people")} /> }] : []),
  ];
  const tail: Tile[] = moving.length ? [{ key: "moving", node: (
    <Card title="Moving up" icon={TrendingUp} tone="#0fb38a" onAll={() => goTo("projects")}>
      {moving.map((p) => (
        <button key={p.id} type="button" onClick={() => g.openProject(p.id)} className="-mx-[8px] flex w-[calc(100%+16px)] items-center gap-[10px] rounded-full px-[8px] py-[7px] text-left transition hover:bg-[#f7f5fc]">
          <Avatar image={p.image} name={p.name} seed={p.id} size={30} square />
          <div className="min-w-0 flex-1"><p className="flex items-center gap-[4px] truncate text-[13px] font-semibold">{p.name}{p.checked && <CheckMark className="size-[13px]" />}</p><p className="text-[11px] text-[#98a0b4]">{p.recommenders.length} recommend</p></div>
          <TrustChip value={p.staked} />
        </button>
      ))}
    </Card>
  ) }] : [];
  return <Discover goTo={goTo} lead={lead} tail={tail} />;
}

export function HomeSide({ go }: { go: (t: "people" | "projects" | "activity" | "opportunities" | "profile") => void }) {
  const g = useGraph();
  const top = useLoad(() => pagePeople({ filter: "all", sort: "trustMost", search: "", offset: 0, me: null, circle: [] }), []);
  return (
    <>
      {g.me && <YourNetwork top={top.data?.rows ?? []} />}
      {(top.loading || !!top.data?.rows.length) && <MostTrusted rows={top.data?.rows ?? []} loading={top.loading} onAll={() => go("people")} />}
    </>
  );
}

function MostTrusted({ rows, loading, onAll }: { rows: { address: string; label?: string; image?: string; trustedBy: number }[]; loading: boolean; onAll: () => void }) {
  const g = useGraph();
  const sorted = [...rows].sort((a, b) => b.trustedBy - a.trustedBy).slice(0, 10);
  const score = useScores(sorted.map((p) => p.address));
  return (
    <Card title="Most trusted" icon={ShieldCheck} onAll={onAll}>
      {loading && !rows.length ? <Loading /> : sorted.map((p, i) => (
        <button key={p.address} type="button" onClick={() => g.openPerson(p.address)} className="-mx-[8px] flex w-[calc(100%+16px)] items-center gap-[10px] rounded-full px-[8px] py-[7px] text-left transition hover:bg-[#f7f5fc]">
          <span className="w-[16px] font-['Geist_Mono','ui-monospace',monospace] text-[11px] font-semibold text-[#b3b9c8]">{String(i + 1).padStart(2, "0")}</span>
          <Avatar image={p.image} name={p.label || p.address} seed={p.address} size={30} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-[5px]"><span className="truncate text-[13px] font-semibold">{p.address === g.me ? "You" : displayName(p.address, p.label)}</span><TrustsYouBadge address={p.address} /></span>
            {score(p.address)?.nexuraScore != null && <span className="block text-[11px] text-[#98a0b4]">Nexura score {score(p.address)!.nexuraScore}%</span>}
          </span>
          <span className="shrink-0 text-[11px] text-[#98a0b4]"><b className="text-[13px] font-semibold tabular-nums text-[#1c2533]">{p.trustedBy}</b> trust</span>
        </button>
      ))}
    </Card>
  );
}

function YourNetwork({ top }: { top: { address: string; label?: string; image?: string }[] }) {
  const g = useGraph();
  const stake = useStake();
  const { busy, run } = useAction();
  const circleKey = [...g.circle].sort().join(",");
  const s = useLoad(async () => (g.me ? peopleLikeYou(g.me, [...g.circle]) : []), [g.me, circleKey]);
  const trusts = g.myTrust?.trusts ?? [], trustedBy = g.myTrust?.trustedBy ?? [];
  const known = new Map([...trusts, ...trustedBy].map((p) => [p.address, p]));
  const next: { address: string; label?: string; image?: string; via?: string }[] = s.data?.length
    ? s.data.slice(0, 6).map((p) => ({ ...p, via: p.via[0] }))
    : top.filter((p) => p.address !== g.me && !g.circle.has(p.address)).slice(0, 6);
  const stat = (n: number, label: string, people: { address: string; label?: string; image?: string }[]) => (
    <div className="flex flex-col items-start gap-[8px] rounded-[24px] bg-[#f7f5fc] px-[14px] py-[12px]">
      <div><p className="text-[20px] font-semibold leading-[24px] tracking-[-0.5px] tabular-nums">{n}</p><p className="text-[11px] text-[#69728a]">{label}</p></div>
      {people.length > 0 && <AvatarStack people={people.map((p) => ({ account: p.address, label: p.label, image: p.image }))} max={5} size={20} />}
    </div>
  );
  return (
    <Card title="Your network" icon={Share2} tone="#2f8cff">
      {!g.myTrust ? <Loading /> : (
        <>
          <div className="grid grid-cols-2 gap-[8px]">{stat(trusts.length, "You trust", trusts)}{stat(trustedBy.length, "Trust you", trustedBy)}</div>
          {next.map((p) => {
            const via = p.via ? known.get(p.via) : undefined;
            return (
              <div key={p.address} className="-mx-[8px] mt-[2px] flex items-center gap-[10px] rounded-full px-[8px] py-[6px] transition first-of-type:mt-[8px] hover:bg-[#f7f5fc]">
                <button type="button" onClick={() => g.openPerson(p.address)} className="flex min-w-0 flex-1 items-center gap-[10px] text-left">
                  <Avatar image={p.image} name={p.label || p.address} seed={p.address} size={30} />
                  <span className="min-w-0">
                    <span className="flex items-center gap-[5px]"><span className="truncate text-[13px] font-semibold">{displayName(p.address, p.label)}</span><TrustsYouBadge address={p.address} /></span>
                    {p.via && <span className="block truncate text-[11px] text-[#98a0b4]">trusted by <span className="font-medium text-[#3d485c]">{displayName(p.via, via?.label)}</span></span>}
                  </span>
                </button>
                <GhostButton small onClick={() => stake.trust(p.address, p.label)}>Trust</GhostButton>
              </div>
            );
          })}
        </>
      )}
    </Card>
  );
}

function Suggested() {
  const g = useGraph();
  const stake = useStake();
  const { busy, run } = useAction();
  const circleKey = [...g.circle].sort().join(",");
  const s = useLoad(async () => (g.me ? peopleLikeYou(g.me, [...g.circle]) : []), [g.me, circleKey]);
  const score = useScores((s.data ?? []).map((p) => p.address));
  const why = (p: Suggestion) => [p.via.length ? `Trusted by ${p.via.length} you trust` : "", p.shared ? `In ${p.shared} of your opportunities` : ""].filter(Boolean).join(" · ");
  return (
    <div className={`${TILE} p-[14px]`}>
      <SectionTitle>People like you</SectionTitle>
      {s.loading && !s.data ? <Loading />
        : !s.data?.length ? <p className="text-[13px] text-[#69728a]">Trust people or join an opportunity, and people like you show up here.</p>
        : s.data.slice(0, 5).map((p) => (
          <PersonRow key={p.address} address={p.address} label={p.label} image={p.image} score={score(p.address)} sub={why(p)}
            right={<div className="flex gap-[6px]"><GhostButton small onClick={() => stake.trust(p.address, p.label)}>Trust</GhostButton></div>} />
        ))}
    </div>
  );
}


export const PeopleTab = () => <PeopleList />;
export const ActivityTab = () => <Feed />;


type ProjectFilter = "all" | "checked" | "community" | "trusted" | "campaign" | "unrecommended";
type ProjectSort = "recMost" | "recFew" | "stakedHigh" | "stakedLow" | "newest" | "oldest" | "az" | "za";
const score = (p: Project, circle: Set<string>) => p.recommenders.filter((r) => circle.has(r.account)).length * 3 + p.recommenders.length;

export function ProjectsTab() {
  const g = useGraph();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ProjectFilter>("all");
  const [sort, setSort] = useState<ProjectSort>("recMost");
  const [view, setView] = useState<View>("grid");
  const matches = (f: ProjectFilter, p: Project) =>
    f === "checked" ? p.checked : f === "community" ? !p.checked
    : f === "trusted" ? g.circle.has(p.curator) || p.recommenders.some((r) => g.circle.has(r.account))
    : f === "unrecommended" ? !p.recommenders.length
    : f === "campaign" ? p.campaignIds.some((id) => g.campaigns.get(id)?.status !== "Ended" && g.campaigns.has(id)) : true;
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (g.projects ?? []).filter((p) => (!q || p.name.toLowerCase().includes(q) || p.url.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)) && matches(filter, p));
    const by: Record<ProjectSort, (a: Project, b: Project) => number> = {
      recMost: (a, b) => score(b, g.circle) - score(a, g.circle), recFew: (a, b) => score(a, g.circle) - score(b, g.circle),
      stakedHigh: (a, b) => b.staked - a.staked, stakedLow: (a, b) => a.staked - b.staked,
      newest: (a, b) => b.listedAt.localeCompare(a.listedAt), oldest: (a, b) => a.listedAt.localeCompare(b.listedAt),
      az: (a, b) => a.name.localeCompare(b.name), za: (a, b) => b.name.localeCompare(a.name),
    };
    return [...list].sort(by[sort]);
  }, [g.projects, g.circle, g.campaigns, search, filter, sort]);
  const n = (f: ProjectFilter) => (g.projects ? g.projects.filter((p) => matches(f, p)).length : null);

  return (
    <div className="grid gap-[16px] lg:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="lg:sticky lg:top-[80px] lg:self-start">
        <FilterRail title="Projects" value={filter} onChange={setFilter} items={[
          { id: "all", label: "All", count: n("all") }, "divider",
          { id: "checked", label: "Checked by Nexura", count: n("checked") }, { id: "community", label: "Listed by the community", count: n("community") },
          { id: "campaign", label: "Running a campaign", count: n("campaign") }, { id: "unrecommended", label: "Not recommended yet", count: n("unrecommended") },
          ...(g.me ? ["divider" as const, { id: "trusted" as const, label: "Recommended by people I trust", count: n("trusted") }] : []),
        ]} />
      </aside>
    <div className="min-w-0 space-y-[10px]">
      <ListBar search={search} onSearch={setSearch} placeholder="Search projects by name, website or description" view={view} onView={setView}
        sort={sort} onSort={setSort} sorts={[{ id: "recMost", label: "Most recommended" }, { id: "recFew", label: "Fewest recommendations" }, "divider", { id: "stakedHigh", label: "Highest market cap" }, { id: "stakedLow", label: "Lowest market cap" }, "divider", { id: "newest", label: "Newest" }, { id: "oldest", label: "Oldest" }, "divider", { id: "az", label: "A–Z" }, { id: "za", label: "Z–A" }]} />
      {(filter === "checked" || filter === "community") && (
        <Notice tone={filter === "checked" ? "info" : "warn"}>
          {filter === "checked" ? "Nexura researched these projects and reached out to them. We don't control them, and a check isn't an endorsement." : "Anyone can list a project. Do your own research and trust your intuition."}
        </Notice>
      )}
      {filter === "checked" && !CHECKER && <Notice tone="warn">NEXT_PUBLIC_GRAPH_CHECKER isn&apos;t set on this app, so no project can show as checked.</Notice>}
      {g.projectsLoading && !g.projects ? <Loading />
        : g.projectsError ? <Notice tone="warn">{g.projectsError}</Notice>
        : shown.length === 0 ? <Empty>{search || filter !== "all" ? "No projects match." : "No projects yet. Listing is free for everyone."}</Empty>
        : view === "grid" ? <div className="grid grid-cols-1 gap-[16px] sm:grid-cols-2 xl:grid-cols-3">{shown.map((p) => <ProjectCard key={p.id} project={p} />)}</div>
        : (
          <Table columns={[{ label: "Project", className: "flex-1" }, { label: "Recommended by", className: "w-[240px]" }, { label: "TRUST", className: "w-[90px] text-right" }]}>
            {shown.map((p) => (
              <div key={p.id} role="button" tabIndex={0} onClick={() => g.openProject(p.id)} className="flex cursor-pointer flex-col gap-[8px] px-[16px] py-[10px] hover:bg-[#faf9fe] md:flex-row md:items-center md:gap-[12px]">
                <div className="flex min-w-0 flex-1 items-center gap-[10px]">
                  <Avatar image={p.image} name={p.name} seed={p.id} size={32} square />
                  <div className="min-w-0"><p className="flex items-center gap-[4px] truncate text-[14px] font-semibold">{p.name}{p.checked && <CheckMark className="size-[14px]" />}</p><p className="truncate text-[12px] text-[#98a0b4]">{hostOf(p.url)}</p></div>
                </div>
                <div className="md:w-[240px]"><RecommendedBy project={p} /></div>
                <span className="md:w-[90px] md:text-right"><TrustChip value={p.staked} /></span>
              </div>
            ))}
          </Table>
        )}
    </div>
    </div>
  );
}


export function MyProfileTab() {
  const g = useGraph();
  if (!g.me) return <ConnectFirst what="your profile: your Nexura score, contributions, opinions about you and your network" />;
  return (
    <PersonPanelBody key={g.me} address={g.me} page market={<MarketRow term={accountAtomId(g.me)} req={null} />} aside={<><HistoryCard person={g.me} /><MyActions /><MyInvites /><Suggested /></>} />
  );
}

function MyActions() {
  const g = useGraph();
  const stake = useStake();
  const { busy, run } = useAction();
  const act = useLoad(async () => (g.me ? getActivity(g.me) : null), [g.me]);
  if (!act.data || (!act.data.listed.length && !act.data.recommended.length)) return null;
  const a = act.data;
  return (
    <div className={`${TILE} p-[14px]`}>
      <SectionTitle>Your projects</SectionTitle>
      {a.listed.length === 0 && a.recommended.length === 0 ? <p className="text-[13px] text-[#69728a]">You haven&apos;t listed or recommended a project yet.</p> : (
        <div className="max-h-[320px] space-y-[6px] overflow-y-auto">
          {a.listed.map((x) => (
            <button key={`l${x.id}`} type="button" onClick={() => g.openProject(x.id)} className="flex w-full items-center gap-[8px] rounded-[12px] px-[4px] py-[3px] text-left hover:bg-[#faf9fe]">
              <Avatar image={x.image} name={x.name} seed={x.id} size={24} square /><span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{x.name}</span><span className="text-[11px] text-[#98a0b4]">Listed</span>
            </button>
          ))}
          {a.recommended.map((x) => (
            <div key={`r${x.tripleId}`} className="flex items-center gap-[8px] px-[4px] py-[3px]">
              <button type="button" onClick={() => g.openProject(x.id)} className="min-w-0 flex-1 truncate text-left text-[13px] font-semibold hover:text-[#1c2533]">{x.name}</button>
              <span className="text-[11px] text-[#98a0b4]">{trustAmount(x.staked)} TRUST</span>
              <GhostButton small onClick={() => stake.recommend({ id: x.id, name: x.name, image: x.image }, () => void act.reload(), "sell")}>Sell</GhostButton>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

