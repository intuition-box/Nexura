"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ExternalLink, Link2, MoreHorizontal, ThumbsDown, ThumbsUp, Users, X } from "lucide-react";
import { isAddress, type Hex } from "viem";
import { accountAtomId } from "@/lib/socialGraph/config";
import { getClaims, getInvites, hostOf, peopleLikeYou, searchPeople, topClaimsFor } from "@/lib/socialGraph/graph";
import { pageFeed, pageOpinions, pagePeople, type FeedFilter, type FeedPost, type Who } from "@/lib/socialGraph/paged";
import { useGraph } from "./context";
import { PnlChip, useMyPnl, useStake } from "./stake";
import { ShareOpinion, contributionText, isWarning, useVouchers } from "./parts";
import { CLAIM_CHIP, Chips, PCHIP, RecommendAction, Stat, TrustAction, actionCls, countNum } from "./lists";
import { Avatar, AvatarStack, PageEnd, TrustChip, handle, ago, displayName, short, useLoad, usePaged } from "./kit";

type Go = (tab: "people" | "projects" | "opinions" | "opportunities" | "profile") => void;
const CARD = "rounded-[16px] border-[0.833px] border-[#ebe8f1] bg-white";
const INNER = "rounded-[16px] border-[0.833px] border-[#ebe8f1] bg-[#faf9fc] transition hover:border-[#c9b3ff]";
const MENU = "rounded-[16px] border-[0.833px] border-[#ebe8f1] bg-white shadow-[0_18px_40px_-12px_rgba(28,37,51,0.25)]";
const ITEM = "flex w-full items-center gap-[10px] rounded-[10px] px-[10px] py-[8px] text-left hover:bg-[#f6f4fb]";
const LINK = "text-[13px] font-semibold text-[#8b3efe] hover:text-[#6e2bd8]";

const tabCls = (on: boolean) => `-mb-[0.833px] border-b-[2px] px-[14px] pb-[10px] pt-[4px] text-[14px] font-semibold transition ${on ? "border-[#8b3efe] text-[#8b3efe]" : "border-transparent text-[#6b6780] hover:text-[#1c2533]"}`;

export function HomeView({ goTo }: { goTo: Go }) {
  const [feed, setFeed] = useState<FeedFilter>("all");
  const composer = useRef<HTMLInputElement>(null);
  const focusComposer = () => { composer.current?.scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => composer.current?.focus(), 300); };
  const g = useGraph();
  return (
    <div className="grid gap-[20px] pb-[40px] lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[280px_minmax(0,1fr)_320px]">
      <aside className="hidden space-y-[16px] xl:block xl:sticky xl:top-[84px] xl:max-h-[calc(100vh-100px)] xl:self-start xl:overflow-y-auto xl:[scrollbar-width:none]">
        {g.me && <Invites goTo={goTo} />}
        <PeopleToTrust goTo={goTo} />
      </aside>

      <div className="min-w-0 space-y-[16px]">
        <div className="lg:hidden"><NextStep goTo={goTo} share={focusComposer} /></div>
        <Composer inputRef={composer} />
        <div className="flex border-b-[0.833px] border-[#ebe8f1]">
          {([["all", "Everyone"], ["trusted", "Your network"], ["aboutMe", "About you"]] as const).filter(([id]) => g.me || id === "all").map(([id, label]) => (
            <button key={id} type="button" onClick={() => setFeed(id)} className={tabCls(feed === id)}>{label}</button>
          ))}
        </div>
        <Posts key={feed} filter={feed} />
      </div>

      <aside className="hidden space-y-[16px] lg:block lg:sticky lg:top-[84px] lg:max-h-[calc(100vh-100px)] lg:self-start lg:overflow-y-auto lg:[scrollbar-width:none]">
        <Trending goTo={goTo} />
        <NextStep goTo={goTo} share={focusComposer} />
        <div className="xl:hidden"><PeopleToTrust goTo={goTo} /></div>
      </aside>
    </div>
  );
}

function Composer({ inputRef }: { inputRef: React.RefObject<HTMLInputElement | null> }) {
  const g = useGraph();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [about, setAbout] = useState<{ person?: string; project?: string; name: string; image?: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const term = q.trim();
  const people = useLoad(async () => (term.length >= 2 ? searchPeople(term) : []), [term]);
  const projects = useMemo(() => (term.length < 2 ? [] : (g.projects ?? []).filter((p) => p.name.toLowerCase().includes(term.toLowerCase()) || hostOf(p.url).includes(term.toLowerCase())).slice(0, 4)), [term, g.projects]);
  const claims = useLoad(async () => (about ? getClaims(about.person ? accountAtomId(about.person) : about.project!) : []), [about?.person, about?.project]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const pick = (a: NonNullable<typeof about>) => { setAbout(a); setQ(""); setOpen(false); };

  return (
    <div className={`${CARD} p-[20px]`}>
      <div className="flex items-center gap-[14px]">
        {g.me ? <Avatar name={g.me} seed={g.me} size={44} /> : <div className="size-[44px] rounded-full bg-[#f1eef8]" />}
        {about ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-[10px]">
            <span className="text-[15px] text-[#6b6780]">Your opinion about</span>
            <span className={PCHIP}>
              <Avatar image={about.image} name={about.name || about.person || ""} seed={about.person ?? about.project ?? ""} size={22} square={!about.person} />
              <span className="truncate">{about.name || (about.person ? short(about.person) : "")}</span>
              <button type="button" aria-label="Change" onClick={() => setAbout(null)} className="text-[#8b3efe] hover:text-[#6e2bd8]"><X className="size-[14px]" /></button>
            </span>
          </div>
        ) : (
          <div ref={box} className="relative min-w-0 flex-1">
            <input ref={inputRef} id="sg-composer" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
              placeholder="Share an opinion" aria-label="Who is your opinion about"
              className="h-[44px] w-full border-0 bg-transparent text-[17px] text-[#1c2533] outline-none placeholder:text-[#8a86a0]" />
            {open && term.length >= 2 && (
              <div className={`absolute left-0 right-0 top-[50px] z-30 max-h-[360px] overflow-y-auto p-[8px] ${MENU}`}>
                {isAddress(term) && <button type="button" onClick={() => pick({ person: term, name: "" })} className={ITEM}><Avatar name={term} seed={term} size={30} /><span className="text-[14px] font-bold">{short(term)}</span></button>}
                {projects.map((p) => (
                  <button key={p.id} type="button" onClick={() => pick({ project: p.id, name: p.name, image: p.image })} className={ITEM}>
                    <Avatar image={p.image} name={p.name} seed={p.id} size={30} square /><span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-bold">{p.name}</span><span className="block truncate text-[12px] text-[#6b6780]">{hostOf(p.url)}</span></span>
                  </button>
                ))}
                {(people.data ?? []).map((p) => (
                  <button key={p.address} type="button" onClick={() => pick({ person: p.address, name: p.label, image: p.image })} className={ITEM}>
                    <Avatar image={p.image} name={p.label || p.address} seed={p.address} size={30} /><span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-bold">{displayName(p.address, p.label)}</span>{p.label && <span className="block truncate text-[12px] text-[#6b6780]">{handle(p.address, p.label)}</span>}</span>
                  </button>
                ))}
                {!people.loading && !projects.length && !people.data?.length && !isAddress(term) && <p className="px-[10px] py-[8px] text-[13px] text-[#6b6780]">No people or projects found</p>}
              </div>
            )}
          </div>
        )}
      </div>
      {about ? (
        <div className="mt-[14px] border-t-[0.833px] border-[#efecf4] pt-[14px]">
          {g.me ? <ShareOpinion kind={about.person ? "person" : "project"} subject={about.person ? { person: about.person } : { project: about.project as Hex }} name={about.name || (about.person ? short(about.person) : "")} existing={claims.data ?? []} onDone={() => { setAbout(null); g.refresh(); }} />
            : <button type="button" onClick={g.connect} className="rounded-full bg-[#8b3efe] px-[18px] py-[9px] text-[14px] font-bold text-white">Connect wallet</button>}
        </div>
      ) : null}
    </div>
  );
}

function Posts({ filter }: { filter: FeedFilter }) {
  const g = useGraph();
  const circleKey = [...g.circle].sort().join(",");
  const page = usePaged((offset) => pageFeed({ filter, sort: "newest", search: "", offset, me: g.me, circle: [...g.circle] }), [filter, g.me, circleKey]);
  const people = [...new Set(page.rows.map((p) => p.about.address).filter((a): a is string => !!a))];
  const vouch = useVouchers(people);
  const tops = useLoad(() => topClaimsFor(people), [people.join(",")]);
  if (page.loading && !page.rows.length) return <div className="space-y-[16px]">{[0, 1, 2].map((i) => <div key={i} className={`${CARD} h-[180px] animate-pulse`} />)}</div>;
  if (!page.rows.length) return <div className={`${CARD} p-[32px] text-center text-[15px] text-[#6b6780]`}>{filter === "trusted" ? "Nobody you trust has shared anything yet." : filter === "aboutMe" ? "No opinions about you yet." : "No opinions or activity yet."}</div>;
  return (
    <div className="space-y-[16px]">
      {page.rows.map((p) => <Post key={p.id} p={p} trustedBy={p.about.address ? vouch(p.about.address)?.length ?? 0 : 0} top={p.about.address ? tops.data?.get(p.about.address) ?? [] : []} onChange={page.reload} />)}
      <PageEnd loading={page.loading} more={page.more} onMore={page.loadMore} count={page.rows.length} total={page.total} noun="posts" />
    </div>
  );
}

const VERB: Record<FeedPost["kind"], string> = { opinion: "shared an opinion", trust: "trusted someone", recommend: "recommended a project", listed: "listed a project", info: "added project info", contribution: "took part in a campaign" };

function SubjectChip({ who, size = 22, className = "" }: { who: { person?: string; projectId?: string; name: string; image?: string }; size?: number; className?: string }) {
  const g = useGraph();
  const name = who.person ? (who.person === g.me ? "You" : displayName(who.person, who.name)) : who.name;
  return (
    <span className={`${PCHIP} ${className}`}>
      <Avatar image={who.image} name={who.name || who.person || "?"} seed={who.person ?? who.projectId ?? ""} size={size} square={!who.person} />
      <span className="truncate">{name}</span>
    </span>
  );
}

function Post({ p, trustedBy, top, onChange }: { p: FeedPost; trustedBy: number; top: string[]; onChange: () => void }) {
  const g = useGraph();
  const stake = useStake();
  const [menu, setMenu] = useState(false);
  const mine = useMyPnl(p.kind === "opinion" ? p.id : undefined, p.kind === "opinion" ? p.counterId : undefined);
  const project = p.about.projectId ? (g.projects ?? []).find((x) => x.id === p.about.projectId) : undefined;
  const vote = (side: "for" | "against") => (g.me ? stake.opinion({ tripleId: p.id, counterId: p.counterId, text: p.text ?? "", about: { person: p.about.address, projectId: p.about.projectId, name: p.about.name, image: p.about.image } }, side, onChange, p.mySide === side ? "sell" : "buy") : g.connect());
  const link = () => { void navigator.clipboard?.writeText(`${window.location.origin}/social-graph?${p.kind === "opinion" ? `opinion=${p.id}` : p.about.projectId ? `project=${p.about.projectId}` : `person=${p.about.address ?? p.actor}`}`); setMenu(false); };
  const open = () => (p.kind === "opinion" ? g.openOpinion(p.id) : p.about.projectId ? g.openProject(p.about.projectId) : g.openPerson(p.about.address ?? p.actor));

  return (
    <article className={`${CARD} p-[20px]`}>
      <div className="flex items-start gap-[12px]">
        <button type="button" onClick={() => g.openPerson(p.actor)} className="shrink-0"><Avatar image={p.actorImage} name={p.actorLabel || p.actor} seed={p.actor} size={44} /></button>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-[6px] text-[15px]">
            <button type="button" onClick={() => g.openPerson(p.actor)} className="font-bold text-[#1c2533] hover:underline">{p.actor === g.me ? "You" : displayName(p.actor, p.actorLabel)}</button>
            {p.actorLabel && <span className="text-[14px] text-[#8a86a0]">{handle(p.actor, p.actorLabel)}</span>}
          </p>
          <p className="text-[13px] text-[#6b6780]">{p.kind === "contribution" && p.contribution ? contributionText(p.contribution, g.campaigns) : VERB[p.kind]} · {ago(p.at)}</p>
        </div>
        <div className="relative">
          <button type="button" aria-label="More" onClick={() => setMenu((m) => !m)} className="flex size-[34px] items-center justify-center rounded-full text-[#6b6780] hover:bg-[#f6f4fb]"><MoreHorizontal className="size-[18px]" /></button>
          {menu && (
            <div className={`absolute right-0 top-[38px] z-20 w-[170px] p-[6px] ${MENU}`}>
              <button type="button" onClick={() => { setMenu(false); open(); }} className={`${ITEM} text-[14px]`}><ExternalLink className="size-[14px]" />Open</button>
              <button type="button" onClick={link} className={`${ITEM} text-[14px]`}><Link2 className="size-[14px]" />Copy link</button>
            </div>
          )}
        </div>
      </div>

      {p.kind === "opinion" && (
        <button type="button" onClick={open} className="mt-[14px] flex max-w-full flex-wrap items-center gap-[8px] text-left">
          <SubjectChip who={{ person: p.about.address, projectId: p.about.projectId, name: p.about.name, image: p.about.image }} className="min-h-[34px]" />
          <span className="text-[14px] text-[#6b6780]">is</span>
          <span className={`${CLAIM_CHIP(!isWarning(p.text ?? ""))} inline-flex min-h-[34px] items-center !whitespace-normal break-words !text-[14px] !font-semibold`}>{p.text}</span>
        </button>
      )}
      {p.kind === "info" && p.text && <div className="mt-[12px] flex flex-wrap items-center gap-[8px]"><span className="text-[14px] text-[#6b6780]">{p.field}</span><Chips items={[{ text: p.text }]} /></div>}

      {p.about.address && p.kind !== "contribution" && p.kind !== "opinion" && <PersonEmbed who={p.about} trustedBy={trustedBy} top={top} onChange={onChange} />}
      {project && p.kind !== "opinion" && <ProjectEmbed id={project.id} onChange={onChange} />}

      {p.kind === "opinion" && (
        <div className="mt-[14px] flex flex-wrap items-center gap-[10px]">
          <button type="button" onClick={() => vote("for")} className={actionCls(p.mySide === "for")}>{p.mySide === "for" ? "Agreed" : "Agree"}</button>
          <Stat icon={ThumbsUp} value={p.forCount} label="agree" tone="text-[#0b8a6a]" />
          <button type="button" onClick={() => vote("against")} className={`h-[34px] shrink-0 rounded-full border-[0.833px] px-[16px] text-[13px] font-semibold transition ${p.mySide === "against" ? "border-[#b42335] text-[#b42335]" : "border-[#ebe8f1] text-[#4b4760] hover:border-[#b42335] hover:text-[#b42335]"}`}>{p.mySide === "against" ? "Disagreed" : "Disagree"}</button>
          <Stat icon={ThumbsDown} value={p.againstCount} label="disagree" tone="text-[#b42335]" />
          {mine.length > 0 && <PnlChip positions={mine} />}
          {p.cap > 0 && <span className="ml-auto" title="Total TRUST staked on this opinion"><TrustChip value={p.cap} size="md" /></span>}
        </div>
      )}
    </article>
  );
}

function PersonEmbed({ who, trustedBy, top, onChange }: { who: Who; trustedBy: number; top: string[]; onChange: () => void }) {
  const g = useGraph();
  const a = who.address!;
  return (
    <div role="button" tabIndex={0} onClick={() => g.openPerson(a)} onKeyDown={(e) => e.key === "Enter" && g.openPerson(a)} className={`mt-[12px] flex cursor-pointer flex-wrap items-start gap-[14px] p-[14px] ${INNER}`}>
      <Avatar image={who.image} name={who.name || a} seed={a} size={48} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-bold text-[#1c2533]">{a === g.me ? "You" : displayName(a, who.name)}</p>
        <div className="mt-[2px] flex items-center gap-[10px] text-[13px] text-[#6b6780]">
          {who.name && <span className="truncate">{handle(a, who.name)}</span>}
          {trustedBy ? <Stat icon={Users} value={trustedBy} label="people trust them" tone="text-[#8b3efe]" /> : <span>Not trusted yet</span>}
        </div>
        {top.length > 0 && <div className="mt-[10px]"><Chips items={top.map((text) => ({ text }))} /></div>}
      </div>
      <div className="w-full pl-[62px] sm:w-auto sm:pl-0"><TrustAction p={{ address: a, label: who.name }} onChange={onChange} /></div>
    </div>
  );
}

function ProjectEmbed({ id, onChange }: { id: string; onChange: () => void }) {
  const g = useGraph();
  const p = (g.projects ?? []).find((x) => x.id === id);
  if (!p) return null;
  return (
    <div role="button" tabIndex={0} onClick={() => g.openProject(id)} onKeyDown={(e) => e.key === "Enter" && g.openProject(id)} className={`mt-[12px] flex cursor-pointer flex-wrap items-start gap-[14px] p-[14px] ${INNER}`}>
      <Avatar image={p.image} name={p.name} seed={p.id} size={48} square />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-[5px] text-[14px] font-bold text-[#1c2533]"><span className="truncate">{p.name}</span></p>
        <div className="mt-[2px] flex flex-wrap items-center gap-[10px] text-[13px] text-[#6b6780]">
          <span className="truncate">{hostOf(p.url)}</span>
          <Stat icon={ThumbsUp} value={p.recommenders.length} label="recommendations" tone="text-[#8b3efe]" />
          {p.staked > 0 && <TrustChip value={p.staked} />}
        </div>
        {p.description && <p className="mt-[8px] line-clamp-2 text-[13px] leading-[18px] text-[#4b4760]">{p.description}</p>}
      </div>
      <div className="w-full pl-[62px] sm:w-auto sm:pl-0"><RecommendAction p={p} onChange={onChange} /></div>
    </div>
  );
}

function Side({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className={`${CARD} p-[20px]`}>
      <div className="mb-[12px] flex items-center justify-between"><h2 className="text-[17px] font-bold tracking-[-0.2px] text-[#1c2533]">{title}</h2>{right}</div>
      {children}
    </section>
  );
}

function Invites({ goTo }: { goTo: Go }) {
  const g = useGraph();
  const inv = useLoad(async () => (g.me ? (await getInvites({ address: g.me }).catch(() => [])).filter((i) => i.inviter === g.me) : []), [g.me]);
  const list = inv.data ?? [];
  const joined = list.filter((i) => i.status === "paid").length;
  return (
    <Side title="Your invites" right={<button type="button" onClick={() => goTo("opportunities")} className={LINK}>Invite</button>}>
      {list.length ? (
        <>
          <div className="flex items-center justify-between">
            <Stat icon={Users} value={joined} label="joined" tone="text-[#8b3efe]" suffix={` of ${countNum(list.length)} joined`} />
          </div>
          <div className="mt-[10px] h-[6px] overflow-hidden rounded-full bg-[#efecf4]"><div className="h-full rounded-full bg-[#8b3efe]" style={{ width: `${(joined / list.length) * 100}%` }} /></div>
        </>
      ) : <p className="text-[14px] text-[#6b6780]">No invites sent yet</p>}
    </Side>
  );
}

function PeopleToTrust({ goTo, limit = 8 }: { goTo: Go; limit?: number }) {
  const g = useGraph();
  const circleKey = [...g.circle].sort().join(",");
  const sug = useLoad(async () => (g.me ? peopleLikeYou(g.me, [...g.circle]) : []), [g.me, circleKey]);
  const top = useLoad(() => pagePeople({ filter: "all", sort: "trustMost", search: "", offset: 0, me: null, circle: [] }), []);
  const known = new Map((g.myTrust?.trusts ?? []).map((t) => [t.address, t]));
  const rows: { address: string; label?: string; image?: string; n: number; via: string[] }[] = sug.data?.length
    ? sug.data.slice(0, limit).map((p) => ({ address: p.address, label: p.label, image: p.image, n: p.via.length, via: p.via }))
    : (top.data?.rows ?? []).filter((p) => p.address !== g.me && !g.circle.has(p.address)).slice(0, limit).map((p) => ({ address: p.address, label: p.label, image: p.image, n: p.trustedBy, via: [] }));
  if (!rows.length) return null;
  return (
    <Side title="People to trust" right={<button type="button" onClick={() => goTo("people")} className={LINK}>See all</button>}>
      <div className="divide-y-[0.833px] divide-[#efecf4]">
        {rows.map((p) => (
          <div key={p.address} className="flex items-center gap-[10px] py-[10px]">
            <button type="button" onClick={() => g.openPerson(p.address)} className="flex min-w-0 flex-1 items-center gap-[10px] text-left">
              <Avatar image={p.image} name={p.label || p.address} seed={p.address} size={40} />
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-bold text-[#1c2533]">{displayName(p.address, p.label)}</span>
                {p.via.length
                  ? <span className="mt-[3px] flex items-center gap-[6px] text-[12px] font-medium text-[#6b6780]"><AvatarStack people={p.via.map((v) => ({ account: v, label: known.get(v)?.label, image: known.get(v)?.image }))} max={3} size={18} />you trust</span>
                  : <Stat icon={Users} value={p.n} label="people trust them" tone="text-[#8b3efe]" suffix=" trust them" />}
              </span>
            </button>
            <TrustAction p={p} />
          </div>
        ))}
      </div>
    </Side>
  );
}

function Trending({ goTo }: { goTo: Go }) {
  const g = useGraph();
  const stake = useStake();
  const [tab, setTab] = useState<"people" | "projects" | "opinions">("people");
  const people = useLoad(() => pagePeople({ filter: "all", sort: "trustMost", search: "", offset: 0, me: null, circle: [] }), []);
  const opinions = useLoad(() => pageOpinions({ filter: "all", sort: "posMost", search: "", offset: 0, me: g.me, circle: [] }), [g.me]);
  const projects = useMemo(() => [...(g.projects ?? [])].sort((a, b) => b.recommenders.length - a.recommenders.length || b.staked - a.staked).slice(0, 10), [g.projects]);
  type Row = { key: string; main: ReactNode; stats: ReactNode; open: () => void; action: ReactNode };
  const rows: Row[] =
    tab === "people" ? (people.data?.rows ?? []).slice(0, 10).map((p) => {
      return { key: p.address, main: <span className="flex min-w-0 items-center gap-[10px]"><Avatar image={p.image} name={p.label || p.address} seed={p.address} size={32} /><span className="truncate text-[14px] font-bold text-[#1c2533]">{displayName(p.address, p.label)}</span></span>,
        stats: <><Stat icon={Users} value={p.trustedBy} label="people trust them" tone="text-[#8b3efe]" />{p.cap > 0 && <TrustChip value={p.cap} />}</>,
        open: () => g.openPerson(p.address), action: <TrustAction p={p} /> };
    })
    : tab === "projects" ? projects.map((p) => {
      return { key: p.id, main: <span className="flex min-w-0 items-center gap-[10px]"><Avatar image={p.image} name={p.name} seed={p.id} size={32} square /><span className="truncate text-[14px] font-bold text-[#1c2533]">{p.name}</span></span>,
        stats: <><Stat icon={ThumbsUp} value={p.recommenders.length} label="recommendations" tone="text-[#8b3efe]" />{p.staked > 0 && <TrustChip value={p.staked} />}</>,
        open: () => g.openProject(p.id), action: <RecommendAction p={p} /> };
    })
    : (opinions.data?.rows ?? []).slice(0, 10).map((o) => {
      const on = o.mySide === "for";
      return { key: o.tripleId, main: <span className="flex min-w-0 flex-wrap items-center gap-[6px]"><SubjectChip who={o.about} size={18} className="!py-[3px] !text-[13px]" /><span className={CLAIM_CHIP(!isWarning(o.text))}>{o.text}</span></span>,
        stats: <><Stat icon={ThumbsUp} value={o.agree} label="agree" tone="text-[#0b8a6a]" /><Stat icon={ThumbsDown} value={o.disagree} label="disagree" tone="text-[#b42335]" />{o.agreeTrust + o.disagreeTrust > 0 && <TrustChip value={o.agreeTrust + o.disagreeTrust} />}</>,
        open: () => g.openOpinion(o.tripleId), action: <button type="button" onClick={() => (g.me ? stake.opinion(o, "for", undefined, on ? "sell" : "buy") : g.connect())} className={actionCls(on)}>{on ? "Agreed" : "Agree"}</button> };
    });
  return (
    <Side title="Trending now">
      <div className="mb-[6px] flex border-b-[0.833px] border-[#ebe8f1]">
        {(["people", "projects", "opinions"] as const).map((t) => <button key={t} type="button" onClick={() => setTab(t)} className={`flex-1 capitalize ${tabCls(tab === t)} !px-0`}>{t}</button>)}
      </div>
      <ol className="divide-y-[0.833px] divide-[#efecf4]">
        {rows.map((r, i) => (
          <li key={r.key} className="flex items-center gap-[10px] py-[10px]">
            <span className="w-[18px] shrink-0 text-center text-[13px] font-bold tabular-nums text-[#8a86a0]">{i + 1}</span>
            <button type="button" onClick={r.open} className="min-w-0 flex-1 space-y-[6px] text-left">
              {r.main}
              <span className="flex items-center gap-[10px]">{r.stats}</span>
            </button>
            {r.action}
          </li>
        ))}
      </ol>
      <button type="button" onClick={() => goTo(tab)} className={`mt-[10px] ${LINK}`}>See all</button>
    </Side>
  );
}

function NextStep({ goTo, share }: { goTo: Go; share: () => void }) {
  const g = useGraph();
  const [hidden, setHidden] = useState(false);
  const mine = useLoad(async () => (g.me ? (await pageOpinions({ filter: "mine", sort: "newest", search: "", offset: 0, me: g.me, circle: [] })).total : 0), [g.me]);
  if (!g.me || hidden) return null;
  const trusts = g.myTrust?.trusts.length ?? 0;
  const recommended = (g.projects ?? []).some((p) => p.recommenders.some((r) => r.account === g.me));
  const steps = [
    { done: trusts >= 3, title: "Trust 3 people", act: () => goTo("people"), cta: "Find people" },
    { done: (mine.data ?? 0) > 0, title: "Share your first opinion", act: share, cta: "Share one" },
    { done: recommended, title: "Recommend a project", act: () => goTo("projects"), cta: "Browse projects" },
  ];
  const next = steps.find((s) => !s.done);
  if (!next) return null;
  return (
    <Side title={next.title} right={<button type="button" aria-label="Dismiss" onClick={() => setHidden(true)} className="text-[#8a86a0] hover:text-[#1c2533]"><X className="size-[16px]" /></button>}>
      <div className="flex gap-[6px]">{steps.map((s, i) => <span key={i} className={`h-[6px] flex-1 rounded-full ${s.done ? "bg-[#8b3efe]" : "bg-[#efecf4]"}`} />)}</div>
      <button type="button" onClick={next.act} className="mt-[14px] rounded-full bg-[#8b3efe] px-[18px] py-[8px] text-[14px] font-bold text-white transition hover:bg-[#7c2ff0]">{next.cta}</button>
    </Side>
  );
}
