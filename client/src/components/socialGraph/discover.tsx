"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, ChevronLeft, ChevronRight, Gem, Rocket, Scale, Sparkles, ThumbsUp } from "lucide-react";
import { PnlChip, useMyPnl, useStake } from "./stake";
import { networkStats, trustNeighborhood } from "@/lib/socialGraph/graph";
import { pageOpinions, pagePeople, type OpinionRow } from "@/lib/socialGraph/paged";
import { useGraph } from "./context";
import { CampaignCard, Cover, amount, hosts, logo, pool, statusOf, token, useMyScore } from "./campaigns";
import { fmt } from "./lists";
import { TrustsYouBadge, VouchLine, isWarning, useVouchers } from "./parts";
import { Avatar, CheckMark, Figure, IconTile, LABEL, Stake, TILE, TrustChip, compactNum, displayName, useAction, useLoad, type CampaignSummary } from "./kit";

type Go = (tab: "people" | "projects" | "activity" | "opportunities" | "profile") => void;
type Row = { key: string; image?: string; name: string; seed: string; square?: boolean; sub: ReactNode; open: () => void; badge?: ReactNode; right?: ReactNode };

const viewAll = (on: () => void) => (
  <button type="button" onClick={on} className="inline-flex items-center gap-[2px] text-[11px] font-semibold text-[#98a0b4] transition hover:text-[#1c2533]">View all<ChevronRight className="size-[12px]" /></button>
);

export function Card({ title, icon, tone, onAll, children }: { title: string; icon?: typeof Sparkles; tone?: string; onAll?: () => void; children: ReactNode }) {
  return (
    <div className={`${TILE} flex h-full min-w-0 flex-col px-[22px] pb-[20px] pt-[20px] transition duration-200 animate-in fade-in slide-in-from-bottom-1 hover:-translate-y-[2px] hover:shadow-[0_2px_4px_rgba(28,37,51,0.04),0_18px_40px_-16px_rgba(28,37,51,0.2)]`}>
      <div className="mb-[12px] flex items-center gap-[8px]">
        {icon && <IconTile icon={icon} tone={tone} />}
        <h3 className={`${LABEL} !text-[11px] !text-[#3d485c]`}>{title}</h3>
        <span className="ml-auto">{onAll && viewAll(onAll)}</span>
      </div>
      {children}
    </div>
  );
}

const Skeleton = () => <div className="space-y-[8px] py-[4px]">{[0, 1, 2].map((i) => <div key={i} className="h-[30px] animate-pulse rounded-[10px] bg-[#f4f1fc]" />)}</div>;

export function Rank({ n }: { n: number }) {
  return <span className={`absolute -left-[5px] -top-[5px] flex size-[16px] items-center justify-center rounded-full font-['Geist_Mono','ui-monospace',monospace] text-[9px] font-semibold ring-2 ring-white ${n <= 3 ? "bg-[#8b3efe] text-white" : "bg-[#eef0f5] text-[#69728a]"}`}>{n}</span>;
}

function TopList({ title, icon, tone, rows, onAll, loading, wide }: { title: string; icon?: typeof Sparkles; tone?: string; rows: Row[]; onAll: () => void; loading?: boolean; wide?: boolean }) {
  if (!loading && !rows.length) return null;
  return (
    <Card title={title} icon={icon} tone={tone} onAll={onAll}>
      {loading && !rows.length ? <Skeleton /> : (
        <ol className={wide ? "grid gap-x-[20px] md:grid-cols-2" : ""}>
          {rows.slice(0, wide ? 16 : 9).map((r, i) => (
            <li key={r.key}>
              <button type="button" onClick={r.open} className="-mx-[8px] flex w-[calc(100%+16px)] items-center gap-[10px] rounded-full px-[8px] py-[7px] text-left transition hover:bg-[#f7f5fc]">
                <span className="relative shrink-0"><Avatar image={r.image} name={r.name} seed={r.seed} size={30} square={r.square} /><Rank n={i + 1} /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-[5px]"><span className="truncate text-[13px] font-semibold">{r.name}</span>{r.badge}</span>
                  <span className="block truncate text-[11px] text-[#98a0b4]">{r.sub}</span>
                </span>
                {r.right}
              </button>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

export function Claim({ text, size = 15 }: { text: string; size?: number }) {
  const warn = isWarning(text);
  return (
    <span className={`inline-flex min-w-0 items-center gap-[5px] font-semibold leading-[1.3] ${warn ? "text-[#c2414a]" : "text-[#1c2533]"}`} style={{ fontSize: size }}>
      {warn && <AlertTriangle className="shrink-0" style={{ width: size - 2, height: size - 2 }} />}
      <span className="truncate">“{text}”</span>
    </span>
  );
}

export function useVote(o: { tripleId: `0x${string}`; counterId: `0x${string}`; mySide: "for" | "against" | null; text: string; about: { person?: string; projectId?: string; name: string; image?: string } }, onChange: () => void) {
  const stake = useStake();
  const vote = (side: "for" | "against") => stake.opinion(o, side, onChange, o.mySide === side ? "sell" : "buy");
  return { busy: null as string | null, vote };
}

function OpinionCard({ o, onChange }: { o: OpinionRow; onChange: () => void }) {
  const g = useGraph();
  const { busy, vote } = useVote(o, onChange);
  const mine = useMyPnl(o.tripleId, o.counterId);
  const warn = isWarning(o.text);
  const who = o.about.person ? (o.about.person === g.me ? "You" : displayName(o.about.person, o.about.name)) : o.about.name;
  return (
    <li className={`rounded-[24px] p-[14px] ring-[0.833px] transition ${warn ? "bg-[rgba(255,240,241,0.55)] ring-[rgba(228,84,91,0.2)]" : "bg-white/45 ring-white/80"}`}>
      <button type="button" onClick={() => g.openOpinion(o.tripleId)} className="block w-full min-w-0 text-left"><Claim text={o.text} size={14} /></button>
      <div className="mb-[9px] mt-[6px] flex items-center gap-[6px]">
        <button type="button" onClick={() => (o.about.person ? g.openPerson(o.about.person) : o.about.projectId && g.openProject(o.about.projectId))}
          className="inline-flex min-w-0 items-center gap-[5px] rounded-[40px] bg-white py-[2px] pl-[2px] pr-[8px] text-[11px] font-medium text-[#3d485c] ring-[0.833px] ring-[rgba(28,37,51,0.1)] transition hover:ring-[rgba(28,37,51,0.25)]">
          <Avatar image={o.about.image} name={who} seed={o.about.person ?? o.about.projectId ?? ""} size={16} square={!o.about.person} />
          <span className="truncate">{who}</span>
        </button>
      </div>
      <Stake forCount={o.agree} forTrust={o.agreeTrust} againstCount={o.disagree} againstTrust={o.disagreeTrust} mySide={o.mySide} busy={busy} onVote={vote} />
      {mine.length > 0 && <div className="mt-[8px]"><PnlChip positions={mine} /></div>}
    </li>
  );
}

function OpinionList({ title, icon, tone, rows, loading, onAll, onChange, wide }: { title: string; icon?: typeof Sparkles; tone?: string; rows: OpinionRow[]; loading: boolean; onAll: () => void; onChange: () => void; wide?: boolean }) {
  if (!loading && !rows.length) return null;
  return (
    <Card title={title} icon={icon} tone={tone} onAll={onAll}>
      {loading && !rows.length ? <Skeleton /> : <ul className={wide ? "grid gap-[8px] md:grid-cols-2" : "space-y-[8px]"}>{rows.slice(0, wide ? 6 : 4).map((o) => <OpinionCard key={o.tripleId} o={o} onChange={onChange} />)}</ul>}
    </Card>
  );
}

function Constellation({ root }: { root: string | null }) {
  const net = useLoad(async () => (root ? trustNeighborhood([root], 40) : null), [root]);
  const W = 640, H = 260;
  const spot = (a: string) => {
    let h = 7;
    for (const c of a) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return [40 + (h % 1000) / 1000 * (W - 80), 24 + ((h >>> 10) % 1000) / 1000 * (H - 48)] as const;
  };
  const nodes = net.data?.nodes ?? [];
  const pos = new Map(nodes.map((n) => [n.address, spot(n.address)]));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-y-0 right-0 h-full w-[70%] opacity-90 [mask-image:linear-gradient(90deg,transparent,black_35%)]" aria-hidden>
      {(net.data?.edges ?? []).map((e) => {
        const a = pos.get(e.from), b = pos.get(e.to);
        return a && b ? <line key={`${e.from}${e.to}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#a78bfa" strokeOpacity={0.18} strokeWidth={0.8} /> : null;
      })}
      {nodes.map((n, i) => {
        const [x, y] = pos.get(n.address)!;
        return (
          <circle key={n.address} cx={x} cy={y} r={n.address === root ? 4 : 2.2} fill={n.address === root ? "#c4b5fd" : "#a78bfa"} fillOpacity={0.85}>
            {i % 5 === 0 && <animate attributeName="fill-opacity" values="0.85;0.25;0.85" dur={`${3 + (i % 4)}s`} repeatCount="indefinite" />}
          </circle>
        );
      })}
    </svg>
  );
}

function NetworkBand({ people }: { people: number | null }) {
  const g = useGraph();
  const stats = useLoad(async () => (people == null ? null : networkStats(people)), [people]);
  const s = stats.data;
  const n = (v?: number) => (v == null ? <span className="inline-block h-[30px] w-[80px] animate-pulse rounded-full bg-white/10" /> : compactNum(v).replace(/\.0(?=[KM]?$)/, ""));
  return (
    <section className="relative overflow-hidden rounded-[40px] bg-[#100b1c]/90 px-[28px] py-[16px] text-white backdrop-blur md:px-[32px] shadow-[0_1px_2px_rgba(28,37,51,0.04),0_12px_32px_-14px_rgba(28,37,51,0.14)]">
      <div className="pointer-events-none absolute -left-[120px] -top-[160px] size-[420px] rounded-full bg-[radial-gradient(circle,rgba(139,62,254,0.35),transparent_65%)]" />
      <Constellation root={g.me} />
      <p className={`relative flex items-center gap-[8px] ${LABEL} !text-white/55`}>
        <span className="relative flex size-[7px]"><span className="absolute inline-flex size-full animate-ping rounded-full bg-[#0fb38a] opacity-70" /><span className="relative inline-flex size-[7px] rounded-full bg-[#0fb38a]" /></span>
        Live · Nexura social graph
      </p>
      <div className="relative mt-[10px] grid grid-cols-2 gap-x-[24px] gap-y-[10px] md:grid-cols-4 [&_p:first-child]:!text-[26px] [&_p:first-child]:!leading-[30px]">
        <Figure dark value={n(s?.people)} unit="ACC" label="People" />
        <Figure dark value={n(s?.trustLinks)} unit="LINKS" label="Trust links" />
        <Figure dark value={n(s?.opinions)} unit="CLAIMS" label="Opinions" />
        <Figure dark value={n(s?.staked)} unit="TRUST" label="Staked" />
      </div>
    </section>
  );
}

function AboutYou({ goTo }: { goTo: Go }) {
  const g = useGraph();
  const list = useLoad(async () => (g.me ? pageOpinions({ filter: "aboutMe", sort: "newest", search: "", offset: 0, me: g.me, circle: [...g.circle] }) : null), [g.me]);
  const rows = list.data?.rows ?? [];
  if (!g.me || !rows.length) return null;
  const warnings = rows.filter((o) => isWarning(o.text)).length;
  return (
    <div className={`${TILE} flex flex-wrap items-center gap-x-[14px] gap-y-[10px] bg-[linear-gradient(100deg,#ffffff_40%,#f4eeff)] px-[28px] py-[16px]`}>
      <Avatar name={g.me} seed={g.me} size={38} />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold">{list.data!.total} {list.data!.total === 1 ? "opinion" : "opinions"} about you{warnings ? <span className="ml-[8px] rounded-[40px] bg-[rgba(228,84,91,0.12)] px-[7px] py-[1px] text-[11px] text-[#c2414a]">{warnings} {warnings === 1 ? "warning" : "warnings"}</span> : null}</p>
        <div className="mt-[6px] flex flex-wrap gap-[6px]">
          {rows.slice(0, 4).map((o) => (
            <button key={o.tripleId} type="button" onClick={() => g.openOpinion(o.tripleId)}
              className={`max-w-[260px] truncate rounded-[40px] px-[10px] py-[3px] text-[12px] font-semibold ring-[0.833px] transition ${isWarning(o.text) ? "bg-[rgba(228,84,91,0.08)] text-[#c2414a] ring-[rgba(228,84,91,0.25)]" : "bg-white text-[#1c2533] ring-[rgba(28,37,51,0.1)] hover:ring-[rgba(28,37,51,0.25)]"}`}>
              “{o.text}”<span className="ml-[6px] font-normal text-[#98a0b4]">{o.agree}</span>
            </button>
          ))}
        </div>
      </div>
      {viewAll(() => goTo("profile"))}
    </div>
  );
}

function Spotlight({ items, goTo }: { items: CampaignSummary[]; goTo: Go }) {
  const g = useGraph();
  const lead = items[0];
  if (!lead) return null;
  return (
    <div className={`${TILE} grid gap-[18px] p-[24px] md:grid-cols-[1fr_200px_1fr] md:items-center`}>
      <div>
        <p className={LABEL}>Opportunities</p>
        <h2 className="mt-[4px] text-[24px] font-semibold leading-[28px] tracking-[-0.6px]">What&apos;s moving up.</h2>
        <button type="button" onClick={() => goTo("opportunities")} className="mt-[14px] inline-flex items-center gap-[6px] rounded-[40px] bg-[#8b3efe] px-[14px] py-[7px] text-[12px] font-semibold text-white hover:bg-[#7c2ff0]">Explore<ArrowRight className="size-[13px]" /></button>
      </div>
      <button type="button" onClick={() => g.openCampaign(lead._id)} className="group text-left">
        <Cover c={lead} className="aspect-[4/3] w-full rounded-[16px] transition group-hover:brightness-105" />
        <p className="mt-[6px] truncate text-[13px] font-semibold">{lead.title}</p>
        <p className="truncate text-[11px] text-[#98a0b4]">{hosts(lead)}</p>
      </button>
      <ol className="space-y-[6px]">
        {items.slice(0, 3).map((c, i) => (
          <li key={c._id}>
            <button type="button" onClick={() => g.openCampaign(c._id)}
              className={`flex w-full items-center gap-[10px] rounded-[14px] border-[0.833px] px-[10px] py-[8px] text-left transition ${i === 0 ? "border-[rgba(28,37,51,0.12)] bg-[#faf9fe]" : "border-transparent hover:bg-[#faf9fe]"}`}>
              <span className="text-[11px] font-semibold text-[#98a0b4]">{String(i + 1).padStart(2, "0")}</span>
              <Avatar image={logo(c)} name={c.title} seed={c._id} size={28} square />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{c.title}</span>
                <span className="block truncate text-[11px] text-[#98a0b4]">{[(c.participants ?? 0).toLocaleString() + " joined", pool(c) ? `${amount(pool(c))} ${token(c)}` : ""].filter(Boolean).join(" · ")}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

const has = (l: { loading: boolean; data: { rows: unknown[] } | null | undefined }) => l.loading || !!l.data?.rows.length;

function Featured({ items, mine, onAll }: { items: CampaignSummary[]; mine: number | null; onAll: () => void }) {
  const track = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  const measure = () => {
    const el = track.current;
    if (el) setEdge({ start: el.scrollLeft < 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  };
  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [items.length]);
  const slide = (dir: 1 | -1) => track.current?.scrollBy({ left: dir * (track.current.clientWidth + 16), behavior: "smooth" });
  const arrow = (dir: 1 | -1, off: boolean) => (
    <button type="button" onClick={() => slide(dir)} disabled={off} aria-label={dir === 1 ? "Next" : "Previous"}
      className="flex size-[30px] items-center justify-center rounded-full border-[0.833px] border-[rgba(28,37,51,0.12)] bg-white text-[#3d485c] transition hover:border-[rgba(28,37,51,0.3)] disabled:opacity-35">
      {dir === 1 ? <ChevronRight className="size-[15px]" /> : <ChevronLeft className="size-[15px]" />}
    </button>
  );
  return (
    <section>
      <div className="mb-[10px] flex items-center gap-[8px]">
        <h2 className="text-[14px] font-semibold">Featured opportunities</h2>
        <div className="ml-auto flex items-center gap-[10px]">{viewAll(onAll)}{!(edge.start && edge.end) && <span className="flex gap-[6px]">{arrow(-1, edge.start)}{arrow(1, edge.end)}</span>}</div>
      </div>
      <div ref={track} onScroll={measure} className="flex snap-x snap-mandatory gap-[16px] overflow-x-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((c) => <div key={c._id} className="flex w-[85%] shrink-0 snap-start sm:w-[calc((100%-16px)/2)] lg:w-[calc((100%-32px)/3)] xl:w-[calc((100%-48px)/4)] [&>*]:w-full"><CampaignCard c={c} mine={mine} /></div>)}
      </div>
    </section>
  );
}

export type Tile = { key: string; node: ReactNode; wide?: (wide: boolean) => ReactNode };

export function Discover({ goTo, lead = [], tail = [] }: { goTo: Go; lead?: Tile[]; tail?: Tile[] }) {
  const g = useGraph();
  const mine = useMyScore();
  const live = useMemo(() => [...g.campaigns.values()].filter((c) => statusOf(c) !== "ended")
    .sort((a, b) => (b.participants ?? 0) - (a.participants ?? 0)), [g.campaigns]);
  const opinions = useLoad(() => pageOpinions({ filter: "all", sort: "forMost", search: "", offset: 0, me: g.me, circle: [] }), [g.me]);
  const disputed = useLoad(() => pageOpinions({ filter: "disputed", sort: "againstMost", search: "", offset: 0, me: g.me, circle: [] }), [g.me]);
  const newcomers = useLoad(() => pagePeople({ filter: "all", sort: "newest", search: "", offset: 0, me: null, circle: [] }), []);
  const valued = useLoad(() => pagePeople({ filter: "all", sort: "capHigh", search: "", offset: 0, me: null, circle: [] }), []);
  const projects = g.projects ?? [];
  const newest = useMemo(() => [...projects].sort((a, b) => b.listedAt.localeCompare(a.listedAt)), [projects]);
  const vouch = useVouchers([...(newcomers.data?.rows ?? []), ...(valued.data?.rows ?? [])].slice(0, 20).map((p) => p.address));

  const person = (p: { address: string; label?: string; image?: string }, fallback: ReactNode): Row => ({
    key: p.address, image: p.image, name: p.address === g.me ? "You" : displayName(p.address, p.label), seed: p.address,
    badge: <TrustsYouBadge address={p.address} />, sub: <VouchLine vouchers={vouch(p.address)} fallback={fallback} />, open: () => g.openPerson(p.address),
  });

  const opinionTile = (key: string, title: string, l: typeof opinions): Tile => ({
    key, node: null,
    wide: (wide) => <OpinionList wide={wide} title={title} icon={key === "agreed" ? ThumbsUp : Scale} tone={key === "agreed" ? "#0fb38a" : "#e4545b"} onAll={() => goTo("activity")} loading={l.loading} rows={l.data?.rows ?? []} onChange={() => void l.reload()} />,
  });
  const listTile = (key: string, title: string, rows: Row[], loading: boolean, onAll: () => void): Tile => ({
    key, node: null, wide: (wide) => <TopList wide={wide} title={title} icon={key === "new" ? Sparkles : key === "cap" ? Gem : Rocket} tone={key === "new" ? "#f59e0b" : key === "cap" ? "#2f8cff" : "#d946ef"} onAll={onAll} loading={loading} rows={rows} />,
  });

  const tiles: Tile[] = [
    ...lead,
    ...(has(opinions) ? [opinionTile("agreed", "Most agreed opinions", opinions)] : []),
    ...(has(disputed) ? [opinionTile("disputed", "Disputed", disputed)] : []),
    ...(has(newcomers) ? [listTile("new", "New on the graph", (newcomers.data?.rows ?? []).map((p) => person(p, `${p.trustedBy} trust`)), newcomers.loading, () => goTo("people"))] : []),
    ...(has(valued) ? [listTile("cap", "Highest market cap", (valued.data?.rows ?? []).map((p) => ({ ...person(p, ""), sub: <VouchLine vouchers={vouch(p.address)} fallback={`${p.positions} positions`} />, right: <TrustChip value={p.cap} /> })), valued.loading, () => goTo("people"))] : []),
    ...(g.projectsLoading || newest.length ? [listTile("projects", "Newly listed projects", newest.map((p) => ({ key: p.id, image: p.image, name: p.name, seed: p.id, square: true, badge: p.checked ? <CheckMark className="size-[12px]" /> : undefined, sub: `${p.recommenders.length} recommend`, right: <TrustChip value={p.staked} />, open: () => g.openProject(p.id) })), g.projectsLoading, () => goTo("projects"))] : []),
    ...tail,
  ];
  const right = tiles.findIndex((t) => t.key === "network");
  if (right >= 0) tiles.splice(Math.min(2, tiles.length - 1), 0, ...tiles.splice(right, 1));
  let spare = (3 - (tiles.length % 3)) % 3;
  const placed = tiles.map((t, i) => {
    const wide = spare > 0 && !!t.wide && i >= 3;
    if (wide) spare--;
    return { ...t, span: wide };
  });

  return (
    <div className="min-w-0 space-y-[28px]">
      <NetworkBand people={newcomers.data?.total ?? null} />
      <AboutYou goTo={goTo} />
      <Spotlight items={live} goTo={goTo} />
      <div className="grid grid-flow-row-dense gap-[28px] md:grid-cols-2 xl:grid-cols-3">
        {placed.map((t) => <div key={t.key} className={`flex min-w-0 [&>*]:flex-1 ${t.span ? "md:col-span-2" : ""}`}>{t.wide ? t.wide(t.span) : t.node}</div>)}
      </div>
      {live.length > 3 && <Featured items={live.slice(3, 13)} mine={mine} onAll={() => goTo("opportunities")} />}
    </div>
  );
}
