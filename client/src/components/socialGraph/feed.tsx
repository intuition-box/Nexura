"use client";

import { useMemo, useState } from "react";
import { Flag, Handshake, Info, MessageSquareQuote, Search, Sparkles, ThumbsDown, ThumbsUp } from "lucide-react";
import type { Hex } from "viem";
import { recommendProject, stakeClaim, trustPerson, withdraw } from "@/lib/socialGraph/actions";
import { pageFeed, type FeedFilter, type FeedKind, type FeedPost, type TripleSort, type Who } from "@/lib/socialGraph/paged";
import { useGraph } from "./context";
import { PnlChip, useMyPnl, useStake } from "./stake";
import { Claim } from "./discover";
import { TRIPLE_SORTS, fmt, useDebounced } from "./lists";
import { AddOpinionButton, TrustedBadge, contributionText } from "./parts";
import { Avatar, AvatarStack, Dropdown, Empty, FilterRail, Stake, TrustChip, useCounts, GhostButton, INPUT, Notice, PageEnd, TILE, ago, displayName, useAction, usePaged } from "./kit";

const KIND: Record<FeedKind, { icon: typeof Flag; color: string }> = {
  opinion: { icon: MessageSquareQuote, color: "#8b3efe" },
  trust: { icon: Handshake, color: "#2f8cff" },
  recommend: { icon: ThumbsUp, color: "#0fb38a" },
  listed: { icon: Sparkles, color: "#f59e0b" },
  info: { icon: Info, color: "#69728a" },
  contribution: { icon: Flag, color: "#e4545b" },
};

const TABS = (me: boolean): { id: FeedFilter; label: string }[] => [
  { id: "all", label: "Everything" },
  { id: "opinion", label: "Opinions" },
  { id: "trust", label: "Trust" },
  { id: "projects", label: "Projects" },
  { id: "contribution", label: "Campaigns" },
  ...(me ? [{ id: "trusted" as const, label: "My network" }, { id: "aboutMe" as const, label: "About me" }] : []),
];

const dayOf = (iso: string) => {
  const d = new Date(iso), now = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 864e5);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
};

export function Feed({ home }: { home?: FeedFilter }) {
  const g = useGraph();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FeedFilter>(home ?? "all");
  const [sort, setSort] = useState<TripleSort>("newest");
  const q = useDebounced(search);
  const circleKey = [...g.circle].sort().join(",");
  const page = usePaged((offset) => pageFeed({ filter, sort, search: q, offset, me: g.me, circle: [...g.circle] }), [filter, sort, q, g.me, circleKey]);
  const byDate = sort === "newest" || sort === "oldest";
  const groups = useMemo(() => {
    const out: { day: string; posts: FeedPost[] }[] = [];
    for (const p of page.rows) {
      const day = byDate ? dayOf(p.at) : "";
      if (out.at(-1)?.day === day) out.at(-1)!.posts.push(p);
      else out.push({ day, posts: [p] });
    }
    return out;
  }, [page.rows, byDate]);

  const tabs = TABS(!!g.me);
  const count = useCounts(home ? [] : tabs.map((t) => t.id), async (id) => (await pageFeed({ filter: id, sort: "newest", search: "", offset: 0, me: g.me, circle: [...g.circle] })).total, [g.me, circleKey]);
  return (
    <div className={home ? "" : "grid gap-[16px] lg:grid-cols-[220px_minmax(0,1fr)]"}>
      {!home && <aside className="lg:sticky lg:top-[80px] lg:self-start">
        <FilterRail title="Activity" value={filter} onChange={setFilter} items={[...tabs.slice(0, 5).map((t) => ({ ...t, count: count(t.id) })), ...(tabs.length > 5 ? ["divider" as const, ...tabs.slice(5).map((t) => ({ ...t, count: count(t.id) }))] : [])]} />
      </aside>}
    <div className="min-w-0 max-w-[900px] space-y-[12px]">
      {!home && <div className="flex flex-wrap items-center gap-[10px]">
        <div className="ml-auto flex items-center gap-[8px]">
          <div className="relative w-[190px]">
            <Search className="pointer-events-none absolute left-[12px] top-1/2 size-[14px] -translate-y-1/2 text-[#98a0b4]" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search activity" aria-label="Search activity" className={`${INPUT} !h-[38px] !rounded-[40px] !bg-white !pl-[34px] !text-[13px]`} />
          </div>
          <Dropdown label="Sort" value={sort} options={TRIPLE_SORTS} onChange={setSort} />
        </div>
      </div>}

      {page.error ? <Notice tone="warn">{page.error}</Notice>
        : !page.loading && page.rows.length === 0 ? <Empty>{search || filter !== "all" ? "Nothing matches." : "Nothing yet."}</Empty>
        : (
          <div className={`${TILE} overflow-hidden`}>
            {groups.map((grp, i) => (
              <section key={`${grp.day}-${i}`}>
                {grp.day && <h3 className={`bg-[#faf9fd] px-[18px] py-[7px] text-[11px] font-semibold uppercase tracking-[0.06em] text-[#98a0b4] ${i ? "border-t-[0.833px] border-[rgba(28,37,51,0.07)]" : ""}`}>{grp.day}</h3>}
                <div className="divide-y-[0.833px] divide-[rgba(28,37,51,0.06)]">
                  {grp.posts.map((p) => <Post key={p.id} p={p} onChange={page.reload} />)}
                </div>
              </section>
            ))}
            <div className="border-t-[0.833px] border-[rgba(28,37,51,0.07)] px-[16px] py-[10px]">
              <PageEnd loading={page.loading} more={page.more} onMore={page.loadMore} count={page.rows.length} total={page.total} noun="posts" />
            </div>
          </div>
        )}
    </div>
    </div>
  );
}

function Subject({ who }: { who: Who }) {
  const g = useGraph();
  const open = (e: React.MouseEvent) => { e.stopPropagation(); if (who.address) g.openPerson(who.address); else if (who.projectId) g.openProject(who.projectId); };
  return (
    <button type="button" onClick={open} className="inline-flex max-w-full items-center gap-[5px] align-bottom font-semibold text-[#1c2533] hover:underline">
      <Avatar image={who.image} name={who.name || who.address || "?"} seed={who.address ?? who.projectId ?? ""} size={18} square={!who.address} />
      <span className="truncate">{who.address ? (who.address === g.me ? "you" : displayName(who.address, who.name)) : who.name}</span>
    </button>
  );
}

function Post({ p, onChange }: { p: FeedPost; onChange: () => void }) {
  const g = useGraph();
  const { busy } = useAction();
  const stake = useStake();
  const mine = useMyPnl(p.kind === "opinion" ? p.id : undefined, p.kind === "opinion" ? p.counterId : undefined);
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  const k = KIND[p.kind];
  const open = () => {
    if (p.kind === "opinion") g.openOpinion(p.id);
    else if (p.kind === "contribution" && p.contribution) g.openCampaign(p.contribution.campaignId);
    else if (p.about.projectId) g.openProject(p.about.projectId);
    else g.openPerson(p.about.address ?? p.actor);
  };
  const others = Math.max(0, p.forCount - 1);
  const verb = {
    opinion: <>shared an opinion about <Subject who={p.about} /></>,
    trust: <>trusted <Subject who={p.about} /></>,
    recommend: <>recommended <Subject who={p.about} />{others > 0 && <> with {others} other{others === 1 ? "" : "s"}</>}</>,
    listed: <>listed <Subject who={p.about} /></>,
    info: <>added {p.field ?? "info"} to <Subject who={p.about} /></>,
    contribution: <>{p.contribution ? contributionText(p.contribution, g.campaigns).replace(/^./, (c) => c.toLowerCase()) : "took part in a campaign"}</>,
  }[p.kind];

  const vote = (side: "for" | "against") => {
    if (!g.me) return g.connect();
    stake.opinion({ tripleId: p.id, counterId: p.counterId, text: p.text ?? "", about: { person: p.about.address, projectId: p.about.projectId, name: p.about.name, image: p.about.image } }, side, onChange, p.mySide === side ? "sell" : "buy");
  };
  const pill = (side: "for" | "against") => {
    const on = p.mySide === side, up = side === "for";
    const Icon = up ? ThumbsUp : ThumbsDown;
    return (
      <button type="button" onClick={(e) => { stop(e); vote(side); }} disabled={!!busy || (!!p.mySide && !on)} title={on ? "Undo" : up ? "Agree" : "Disagree"}
        className={`inline-flex h-[26px] items-center gap-[4px] rounded-[40px] px-[9px] text-[11px] font-semibold tabular-nums ring-[0.833px] transition disabled:cursor-default ${on ? (up ? "bg-[rgba(15,179,138,0.12)] text-[#0b8a6a] ring-transparent" : "bg-[rgba(228,84,91,0.12)] text-[#c2414a] ring-transparent") : `text-[#69728a] ring-[rgba(28,37,51,0.1)] ${p.mySide ? "opacity-50" : up ? "hover:bg-[rgba(15,179,138,0.08)] hover:text-[#0b8a6a]" : "hover:bg-[rgba(228,84,91,0.08)] hover:text-[#c2414a]"}`}`}>
        <Icon className={`size-[12px] ${busy === side ? "animate-pulse" : ""}`} />{up ? p.forCount : p.againstCount}
      </button>
    );
  };

  const action = (() => {
    if ((p.kind === "trust" || p.kind === "contribution") && p.about.address && p.about.address !== g.me)
      return <>
        <AddOpinionButton person={p.about.address} label={p.about.name} onDone={onChange} primary={false} />
        {!g.circle.has(p.about.address) && <GhostButton small busy={busy === "t"} onClick={(e) => { stop(e); stake.trust(p.about.address!, p.about.name, onChange); }}>{p.kind === "trust" ? "Trust too" : "Trust"}</GhostButton>}
      </>;
    if (p.kind === "recommend" && p.about.projectId && !p.mySide)
      return <GhostButton small busy={busy === "r"} onClick={(e) => { stop(e); stake.recommend({ id: p.about.projectId!, name: p.about.name, image: p.about.image }, onChange); }}>Recommend too</GhostButton>;
    return null;
  })();

  return (
    <article role="button" tabIndex={0} onClick={open} onKeyDown={(e) => e.key === "Enter" && open()}
      className="group flex cursor-pointer gap-[12px] px-[18px] py-[13px] transition hover:bg-[#faf9fd]">
      <button type="button" onClick={(e) => { stop(e); g.openPerson(p.actor); }} className="relative shrink-0 self-start">
        <Avatar image={p.actorImage} name={p.actorLabel || p.actor} seed={p.actor} size={34} />
        <span className="absolute -bottom-[3px] -right-[3px] flex size-[17px] items-center justify-center rounded-full ring-[2px] ring-white" style={{ background: k.color }}>
          <k.icon className="size-[9px] text-white" />
        </span>
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-[10px]">
          <p className="min-w-0 flex-1 text-[13.5px] leading-[20px] text-[#69728a]">
            <button type="button" onClick={(e) => { stop(e); g.openPerson(p.actor); }} className="font-semibold text-[#1c2533] hover:underline">{p.actor === g.me ? "You" : displayName(p.actor, p.actorLabel)}</button>
            {p.actor !== g.me && g.circle.has(p.actor) && <span className="ml-[5px] align-[1px]"><TrustedBadge /></span>}{" "}
            {verb}
          </p>
          <span className="shrink-0 pt-[2px] text-[11px] tabular-nums text-[#98a0b4]">{ago(p.at)}</span>
        </div>

        {p.kind === "opinion" && <div className="mt-[6px] border-l-[2px] border-[rgba(28,37,51,0.12)] pl-[10px]"><Claim text={p.text ?? ""} size={15} /></div>}
        {p.kind === "opinion" && <div className="mt-[10px] max-w-[420px]" onClick={stop}><Stake forCount={p.forCount} forTrust={p.forTrust} againstCount={p.againstCount} againstTrust={p.againstTrust} mySide={p.mySide} busy={busy} onVote={vote} />{mine.length > 0 && <div className="mt-[8px]"><PnlChip positions={mine} /></div>}</div>}
        {p.kind === "info" && p.text && <p className="mt-[4px] truncate text-[12px] text-[#3d485c]">{p.text}</p>}

        {(p.backers.length > 0 || (p.cap > 0 && p.kind !== "opinion") || action) && (
          <div className="mt-[8px] flex flex-wrap items-center gap-[8px]">
            {p.backers.length > 0 && <AvatarStack people={p.backers} size={18} />}
            {p.cap > 0 && p.kind !== "opinion" && <TrustChip value={p.cap} />}
            {action && <div className="ml-auto flex gap-[6px] transition md:opacity-0 md:group-hover:opacity-100" onClick={stop}>{action}</div>}
          </div>
        )}
      </div>
    </article>
  );
}
