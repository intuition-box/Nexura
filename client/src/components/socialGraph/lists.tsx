"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Layers, LayoutGrid, MessageSquareQuote, Rows3, Search, Users } from "lucide-react";
import { stakeClaim, trustPerson, withdraw } from "@/lib/socialGraph/actions";
import { accountAtomId } from "@/lib/socialGraph/config";
import {
  pageOpinions, pagePeople, pagePositions,
  type OpinionFilter, type OpinionRow, type OpinionSort, type PeopleFilter, type PeopleSort, type PersonRowData, type PositionFilter, type PositionSort, type TripleSort,
} from "@/lib/socialGraph/paged";
import { useGraph } from "./context";
import { PnlChip, useMyPnl, useStake } from "./stake";
import { AddOpinionButton, TrustedBadge, TrustsYouBadge, VouchLine, isWarning, useVouchers } from "./parts";
import {
  Avatar, Chip, Dropdown, ScoreChip, Empty, FilterRail, Stake, TrustChip, useCounts, GhostButton, ListBar, Notice, PageEnd, PrimaryButton, ScoreBar, TILE, Table,
  compactNum, displayName, handle, short, trustAmount, useAction, usePaged, useScores, type Option, type View,
} from "./kit";

export const fmt = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : trustAmount(n));
export function useDebounced(v: string, ms = 300) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}


const OPINION_FILTERS = (me: boolean, subject: boolean): Option<OpinionFilter>[] => [
  { id: "all", label: "All" }, "divider",
  ...(subject ? [] : [{ id: "people" as const, label: "About people" }, { id: "projects" as const, label: "About projects" }, "divider" as const]),
  ...(me ? [{ id: "trusted" as const, label: "From people I trust" }, { id: "mine" as const, label: "Mine" }, ...(subject ? [] : [{ id: "aboutMe" as const, label: "About me" }]), "divider" as const] : []),
  { id: "agreed", label: "No disagreement" }, { id: "disputed", label: "Disputed" },
];
export const TRIPLE_SORTS: Option<TripleSort>[] = [
  { id: "newest", label: "Newest" }, { id: "oldest", label: "Oldest" }, "divider",
  { id: "capHigh", label: "Highest market cap" }, { id: "capLow", label: "Lowest market cap" }, "divider",
  { id: "posMost", label: "Most positions" }, { id: "posFew", label: "Fewest positions" }, "divider",
  { id: "forMost", label: "Most supporters" }, { id: "forFew", label: "Fewest supporters" }, "divider",
  { id: "againstMost", label: "Most opposers" }, { id: "againstFew", label: "Fewest opposers" },
];
const OPINION_SORTS: Option<OpinionSort>[] = [...TRIPLE_SORTS, "divider", { id: "az", label: "A–Z" }, { id: "za", label: "Z–A" }];

export function OpinionTable({ subject, compact }: { subject?: string; compact?: boolean }) {
  const g = useGraph();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<OpinionFilter>("all");
  const [sort, setSort] = useState<OpinionSort>("capHigh");
  const q = useDebounced(search);
  const circleKey = [...g.circle].sort().join(",");
  const page = usePaged((offset) => pageOpinions({ filter, sort, search: q, offset, me: g.me, circle: [...g.circle], subject }), [filter, sort, q, g.me, circleKey, subject]);

  return (
    <div className="space-y-[10px]">
      <ListBar search={search} onSearch={setSearch} placeholder={subject ? "Search these opinions" : "Search opinions by person, project or words"}
        filter={filter} filters={OPINION_FILTERS(!!g.me, !!subject)} onFilter={setFilter} sort={sort} sorts={OPINION_SORTS} onSort={setSort} />
      {page.error ? <Notice tone="warn">{page.error}</Notice>
        : !page.loading && page.rows.length === 0 ? <Empty>{search || filter !== "all" ? "No opinions match." : subject ? (g.me && subject === accountAtomId(g.me) ? "No opinions about you yet." : "No opinions yet. Share the first one.") : "No opinions yet. Open anyone's profile to share the first one."}</Empty>
        : (
          <Table stacked={compact} columns={[{ label: "Opinion", className: "flex-1" }, { label: "Agree / disagree", className: "w-[360px]" }]}
            footer={<PageEnd loading={page.loading} more={page.more} onMore={page.loadMore} count={page.rows.length} total={page.total} noun="opinions" />}>
            {page.rows.map((o) => <OpinionLine key={o.tripleId} o={o} hideAbout={!!subject} compact={compact} onChange={page.reload} />)}
          </Table>
        )}
    </div>
  );
}

function OpinionLine({ o, hideAbout, compact, onChange }: { o: OpinionRow; hideAbout: boolean; compact?: boolean; onChange: () => void }) {
  const g = useGraph();
  const stake = useStake();
  const mine = useMyPnl(o.tripleId, o.counterId);
  const { busy, run } = useAction();
  const act = (key: string, fn: () => Promise<unknown>, done: string) => (g.me ? run(key, fn, done, onChange) : (g.connect(), Promise.resolve(false)));
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <div role="button" tabIndex={0} onClick={() => g.openOpinion(o.tripleId)} onKeyDown={(e) => e.key === "Enter" && g.openOpinion(o.tripleId)}
      className={`flex cursor-pointer flex-col gap-[8px] px-[16px] py-[10px] ${isWarning(o.text) ? "bg-[rgba(228,84,91,0.04)] hover:bg-[rgba(228,84,91,0.08)]" : "hover:bg-[#faf9fe]"} ${compact ? "" : "md:flex-row md:items-center md:gap-[12px]"}`}>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-[5px]">
        <p className={`flex min-w-0 max-w-full items-center gap-[5px] text-[14px] font-semibold ${isWarning(o.text) ? "text-[#c2414a]" : "text-[#1c2533]"}`}>
          {isWarning(o.text) && <AlertTriangle className="size-[13px] shrink-0" />}<span className="truncate">“{o.text}”</span>
        </p>
        {!hideAbout && (
          <button type="button" onClick={(e) => { stop(e); if (o.about.person) g.openPerson(o.about.person); else if (o.about.projectId) g.openProject(o.about.projectId); }}
            className="inline-flex max-w-full items-center gap-[5px] rounded-[40px] bg-white py-[2px] pl-[2px] pr-[8px] text-[12px] font-medium text-[#3d485c] ring-[0.833px] ring-[rgba(28,37,51,0.1)] transition hover:ring-[rgba(28,37,51,0.25)]">
            <Avatar image={o.about.image} name={o.about.name || o.about.person || "?"} seed={o.about.person ?? o.about.projectId ?? ""} size={18} square={!o.about.person} />
            <span className="truncate">{o.about.person ? (o.about.person === g.me ? "You" : displayName(o.about.person, o.about.name)) : o.about.name}</span>
          </button>
        )}
      </div>
      <div className={compact ? "w-full" : "w-full md:w-[360px]"} onClick={stop}>
        <Stake forCount={o.agree} forTrust={o.agreeTrust} againstCount={o.disagree} againstTrust={o.disagreeTrust} mySide={o.mySide} busy={busy}
          onVote={(side) => (g.me ? stake.opinion(o, side, onChange, o.mySide === side ? "sell" : "buy") : g.connect())} />
        {mine.length > 0 && <div className="mt-[6px]"><PnlChip positions={mine} /></div>}
      </div>
    </div>
  );
}


const POSITION_SORTS: Option<PositionSort>[] = [
  { id: "highest", label: "Highest amount" }, { id: "lowest", label: "Lowest amount" }, "divider",
  { id: "newest", label: "Newest" }, { id: "oldest", label: "Oldest" }, "divider", { id: "az", label: "A–Z" }, { id: "za", label: "Z–A" },
];

export function PositionsTable({ tripleId, counterId, noun = "positions" }: { tripleId: string; counterId?: string; noun?: string }) {
  const g = useGraph();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<PositionFilter>("all");
  const [sort, setSort] = useState<PositionSort>("highest");
  const q = useDebounced(search);
  const circleKey = [...g.circle].sort().join(",");
  const page = usePaged((offset) => pagePositions({ tripleId, counterId, filter, sort, search: q, offset, circle: [...g.circle] }), [tripleId, counterId, filter, sort, q, circleKey]);
  const score = useScores(page.rows.map((r) => r.account));
  const filters: Option<PositionFilter>[] = [
    { id: "all", label: "All" },
    ...(counterId ? ["divider" as const, { id: "for" as const, label: "Agree" }, { id: "against" as const, label: "Disagree" }] : []),
    ...(g.me ? ["divider" as const, { id: "trusted" as const, label: "People I trust" }] : []),
  ];

  return (
    <div className="space-y-[10px]">
      <ListBar search={search} onSearch={setSearch} placeholder="Search by name or wallet" filter={filter} filters={filters} onFilter={setFilter} sort={sort} sorts={POSITION_SORTS} onSort={setSort} />
      {page.error ? <Notice tone="warn">{page.error}</Notice>
        : !page.loading && page.rows.length === 0 ? <Empty>Nobody here{search || filter !== "all" ? " matches" : " yet"}.</Empty>
        : (
          <Table columns={[{ label: "#", className: "w-[28px]" }, { label: "Account", className: "flex-1" }, { label: "Nexura score", className: "w-[130px]" }, ...(counterId ? [{ label: "Side", className: "w-[90px]" }] : []), { label: "Amount", className: "w-[110px] text-right" }]}
            footer={<PageEnd loading={page.loading} more={page.more} onMore={page.loadMore} count={page.rows.length} total={page.total} noun={noun} />}>
            {page.rows.map((r, i) => (
              <div key={r.id} role="button" tabIndex={0} onClick={() => g.openPerson(r.account)} className="flex cursor-pointer items-center gap-[12px] px-[16px] py-[9px] hover:bg-[#faf9fe]">
                <span className="w-[28px] text-[12px] text-[#98a0b4]">{i + 1}</span>
                <div className="flex min-w-0 flex-1 items-center gap-[10px]">
                  <Avatar image={r.image} name={r.label || r.account} seed={r.account} size={30} />
                  <span className="truncate text-[14px] font-semibold">{r.account === g.me ? "You" : displayName(r.account, r.label)}</span>
                  {g.circle.has(r.account) && <TrustedBadge />}
                </div>
                <div className="hidden w-[130px] md:block"><ScoreBar score={score(r.account)} /></div>
                {counterId && <div className="w-[90px]"><Chip tone={r.side === "for" ? "good" : "bad"}>{r.side === "for" ? "Agree" : "Disagree"}</Chip></div>}
                <span className="w-[110px] text-right text-[13px] font-semibold">{trustAmount(r.amount)} TRUST</span>
              </div>
            ))}
          </Table>
        )}
    </div>
  );
}


const PCARD = "rounded-[16px] border-[0.833px] border-[#ebe8f1] bg-white";
const PEOPLE_SORTS: Option<PeopleSort>[] = [
  { id: "trustMost", label: "Most trusted" }, { id: "capHigh", label: "Highest market cap" }, { id: "opinionsMost", label: "Most opinions" },
  { id: "posMost", label: "Most positions" }, { id: "newest", label: "Newest" }, { id: "az", label: "A to Z" },
];
export const PCHIP = "inline-flex min-w-0 max-w-full items-center gap-[8px] rounded-[10px] bg-[#f4f2f9] px-[10px] py-[6px] text-[14px] font-semibold text-[#1c2533]";
export const CLAIM_CHIP = (good: boolean) => `max-w-full truncate rounded-[10px] px-[10px] py-[5px] text-[13px] font-medium ${good ? "bg-[#f4f2f9] text-[#1c2533]" : "bg-[#fdecee] text-[#b42335]"}`;

export const countNum = (n: number) => (n < 1000 ? Math.round(n).toLocaleString() : compactNum(n));

export function Stat({ icon: Icon, value, label, tone = "text-[#6b6780]", suffix }: { icon: typeof Users; value: number; label: string; tone?: string; suffix?: string }) {
  return <span title={`${value.toLocaleString()} ${label}`} className={`inline-flex shrink-0 items-center gap-[5px] text-[13px] font-semibold tabular-nums ${tone}`}><Icon className="size-[15px]" />{countNum(value)}{suffix}</span>;
}

export const actionCls = (on: boolean) => `h-[34px] shrink-0 rounded-full px-[16px] text-[13px] font-semibold transition ${on ? "border-[0.833px] border-[#8b3efe] text-[#8b3efe] hover:bg-[#f1ebff]" : "bg-[#8b3efe] text-white hover:bg-[#7c2ff0]"}`;

export function TrustAction({ p, onChange }: { p: { address: string; label?: string }; onChange?: () => void }) {
  const g = useGraph();
  const stake = useStake();
  if (p.address === g.me) return null;
  const on = g.circle.has(p.address);
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); if (!g.me) g.connect(); else stake.trust(p.address, p.label, onChange, on ? "sell" : "buy"); }} className={actionCls(on)}>
      {on ? "Trusted" : "Trust"}
    </button>
  );
}

export function RecommendAction({ p, onChange }: { p: { id: string; name: string; image?: string; recommenders: { account: string }[] }; onChange?: () => void }) {
  const g = useGraph();
  const stake = useStake();
  const on = !!g.me && p.recommenders.some((r) => r.account === g.me);
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); if (!g.me) g.connect(); else stake.recommend({ id: p.id, name: p.name, image: p.image }, onChange, on ? "sell" : "buy"); }} className={actionCls(on)}>
      {on ? "Recommended" : "Recommend"}
    </button>
  );
}

export function Chips({ items, more = 0, empty }: { items: { text: string; positive?: boolean }[]; more?: number; empty?: string }) {
  if (!items.length) return empty ? <span className="text-[13px] text-[#a6a2b8]">{empty}</span> : null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-[6px]">
      {items.map((t) => <span key={t.text} className={CLAIM_CHIP(t.positive !== false && !isWarning(t.text))}>{t.text}</span>)}
      {more > 0 && <span className="rounded-[10px] bg-[#f4f2f9] px-[10px] py-[5px] text-[13px] font-semibold text-[#6b6780]">+{countNum(more)}</span>}
    </div>
  );
}

function ClaimChips({ p, max }: { p: PersonRowData; max: number }) {
  return <Chips items={p.tags.slice(0, max)} more={p.opinions - Math.min(max, p.tags.length)} empty="No opinions yet" />;
}

export function PeopleList() {
  const g = useGraph();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<PeopleFilter>("all");
  const [sort, setSort] = useState<PeopleSort>("trustMost");
  const [view, setView] = useState<"cards" | "list">("cards");
  const q = useDebounced(search);
  const circleKey = [...g.circle].sort().join(",");
  const page = usePaged((offset) => pagePeople({ filter, sort, search: q, offset, me: g.me, circle: [...g.circle] }), [filter, sort, q, g.me, circleKey]);
  const score = useScores(page.rows.map((r) => r.address));
  const vouch = useVouchers(page.rows.map((r) => r.address));
  const filters: Option<PeopleFilter>[] = [
    { id: "all", label: "Everyone" }, { id: "members", label: "Nexura members" },
    ...(g.me ? ["divider" as const, { id: "trusted" as const, label: "You trust" }, { id: "trustMe" as const, label: "Trust you" }] : []),
    "divider", { id: "opinions", label: "Has opinions" }, { id: "disputed", label: "Disputed" },
  ];
  const wallet = /^0x[0-9a-fA-F]{40}$/.test(search.trim());

  return (
    <div className="space-y-[16px] pb-[40px]">
      <div className="flex flex-col gap-[10px] lg:flex-row lg:items-center">
        <label className={`flex h-[48px] flex-1 items-center gap-[10px] px-[18px] focus-within:border-[#8b3efe] ${PCARD} !rounded-full`}>
          <Search className="size-[18px] text-[#8a86a0]" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a name or paste a wallet" aria-label="Search people"
            className="min-w-0 flex-1 border-0 bg-transparent text-[15px] text-[#1c2533] outline-none placeholder:text-[#8a86a0]" />
        </label>
        <div className="flex flex-nowrap items-center gap-[8px]">
          <div className="min-w-0 flex-1 sm:flex-none"><Dropdown label="Filter" value={filter} options={filters} onChange={setFilter} align="left" /></div>
          <div className="flex h-[48px] shrink-0 items-center rounded-full border-[0.833px] border-[#ebe8f1] bg-white p-[4px]">
            {([["cards", LayoutGrid, "Cards"], ["list", Rows3, "List"]] as const).map(([id, Icon, label]) => (
              <button key={id} type="button" onClick={() => setView(id)} aria-label={label} title={label}
                className={`flex size-[38px] items-center justify-center rounded-full transition ${view === id ? "bg-[#8b3efe] text-white" : "text-[#6b6780] hover:text-[#1c2533]"}`}><Icon className="size-[17px]" /></button>
            ))}
          </div>
          <div className="min-w-0 flex-1 sm:flex-none"><Dropdown label="Sort" value={sort} options={PEOPLE_SORTS} onChange={setSort} /></div>
        </div>
      </div>

      {page.error ? (
        <div className={`${PCARD} p-[24px] text-[14px] text-[#b42335]`}>{page.error}</div>
      ) : page.loading && !page.rows.length ? (
        view === "cards"
          ? <div className="grid gap-[16px] md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className={`${PCARD} h-[220px] animate-pulse`} />)}</div>
          : <div className={`${PCARD} h-[420px] animate-pulse`} />
      ) : !page.rows.length ? (
        <div className={`${PCARD} flex flex-col items-center gap-[12px] p-[32px] text-center text-[15px] text-[#6b6780]`}>
          {wallet ? "Nobody has trusted this wallet yet." : search || filter !== "all" ? "Nobody matches." : "Nobody here yet."}
          {wallet && <button type="button" onClick={() => g.openPerson(search.trim())} className="rounded-full bg-[#8b3efe] px-[18px] py-[9px] text-[14px] font-semibold text-white hover:bg-[#7c2ff0]">Open this wallet</button>}
        </div>
      ) : view === "cards" ? (
        <>
          <div className="grid gap-[16px] md:grid-cols-2 xl:grid-cols-3">
            {page.rows.map((p) => <PersonCard key={p.address} p={p} score={score(p.address)} vouchers={vouch(p.address)} onChange={page.reload} />)}
          </div>
          <PageEnd loading={page.loading} more={page.more} onMore={page.loadMore} count={page.rows.length} total={page.total} noun="people" />
        </>
      ) : (
        <div className={`${PCARD} overflow-hidden`}>
          <div className="hidden grid-cols-[minmax(0,1.1fr)_minmax(0,2fr)_150px_140px_110px] items-center gap-[16px] border-b-[0.833px] border-[#efecf4] bg-[#faf9fc] px-[20px] py-[12px] text-[13px] font-semibold text-[#4b4760] md:grid">
            <span>Person</span><span>Known for</span><span>Trusted by</span><span>Market cap</span><span />
          </div>
          <div className="divide-y-[0.833px] divide-[#efecf4]">
            {page.rows.map((p) => <PersonRow key={p.address} p={p} onChange={page.reload} />)}
          </div>
          <PageEnd loading={page.loading} more={page.more} onMore={page.loadMore} count={page.rows.length} total={page.total} noun="people" />
        </div>
      )}
    </div>
  );
}

const capCell = (cap: number) => (cap > 0 ? <TrustChip value={cap} size="md" /> : <span className="text-[13px] text-[#a6a2b8]">No stake yet</span>);

function PersonRow({ p, onChange }: { p: PersonRowData; onChange: () => void }) {
  const g = useGraph();
  const me = p.address === g.me;
  return (
    <div role="button" tabIndex={0} onClick={() => g.openPerson(p.address)} onKeyDown={(e) => e.key === "Enter" && g.openPerson(p.address)}
      className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[16px] gap-y-[10px] px-[20px] py-[12px] transition hover:bg-[#faf9fc] md:grid-cols-[minmax(0,1.1fr)_minmax(0,2fr)_150px_140px_110px]">
      <span className={PCHIP}>
        <Avatar image={p.image} name={p.label || p.address} seed={p.address} size={24} />
        <span className="truncate">{me ? "You" : displayName(p.address, p.label)}</span>
      </span>
      <div className="col-span-2 row-start-2 min-w-0 md:col-span-1 md:row-start-auto"><ClaimChips p={p} max={2} /></div>
      <span className="hidden md:inline-flex"><Stat icon={Users} value={p.trustedBy} label="people trust them" tone="text-[#8b3efe]" /></span>
      <span className="hidden md:block">{capCell(p.cap)}</span>
      <div className="col-span-2 row-start-3 flex items-center gap-[14px] md:hidden"><Stat icon={Users} value={p.trustedBy} label="people trust them" tone="text-[#8b3efe]" />{capCell(p.cap)}</div>
      <span className="flex justify-end"><TrustAction p={p} onChange={onChange} /></span>
    </div>
  );
}

function PersonCard({ p, score, vouchers, onChange }: { p: PersonRowData; score: ReturnType<ReturnType<typeof useScores>>; vouchers: ReturnType<ReturnType<typeof useVouchers>>; onChange: () => void }) {
  const g = useGraph();
  const me = p.address === g.me;
  const realScore = score && !score.unavailable && score.nexuraScore != null ? score : null;
  return (
    <article role="button" tabIndex={0} onClick={() => g.openPerson(p.address)} onKeyDown={(e) => e.key === "Enter" && g.openPerson(p.address)}
      className={`flex cursor-pointer flex-col p-[18px] transition hover:border-[#dcd5ef] ${PCARD}`}>
      <div className="flex items-center gap-[12px]">
        <span className="shrink-0"><Avatar image={p.image} name={p.label || p.address} seed={p.address} size={48} /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px] font-bold text-[#1c2533]">{me ? "You" : displayName(p.address, p.label)}</p>
          {p.label && <p className="truncate text-[13px] text-[#8a86a0]">{handle(p.address, p.label)}</p>}
        </div>
        {realScore && <ScoreChip score={realScore} />}
      </div>

      <div className="mb-[14px] mt-[14px] min-h-[30px]"><ClaimChips p={p} max={3} /></div>

      <div className="mt-auto space-y-[12px] border-t-[0.833px] border-[#efecf4] pt-[12px]">
        {(
          <div className="flex items-center gap-[14px]">
            <Stat icon={Users} value={p.trustedBy} label="people trust them" tone="text-[#8b3efe]" />
            <Stat icon={MessageSquareQuote} value={p.opinions} label="opinions" />
            <Stat icon={Layers} value={p.positions} label="positions" />
            <span className="ml-auto">{capCell(p.cap)}</span>
          </div>
        )}
        <div className="flex items-center gap-[10px]">
          <p className="min-w-0 flex-1 truncate text-[13px] text-[#6b6780]"><VouchLine vouchers={vouchers} count={p.trustedBy || undefined} fallback={p.trustedBy ? `Trusted by ${countNum(p.trustedBy)} ${p.trustedBy === 1 ? "person" : "people"}` : "Not trusted yet"} /></p>
          <TrustAction p={p} onChange={onChange} />
        </div>
      </div>
    </article>
  );
}

