"use client";

import { ArrowLeft, Maximize2, Share2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useEffect, useId, useRef, useState } from "react";
import { accountAtomId } from "@/lib/socialGraph/config";
import { curveSplit, getOpinion, getProject, priceHistory, trustHistory } from "@/lib/socialGraph/graph";
import type { StakeRequest } from "./context";
import { PositionsTable } from "./lists";
import { isWarning } from "./parts";
import { TradePanel, stakeRequests } from "./stake";
import { useGraph } from "./context";
import PersonPanel from "./PersonPanel";
import ProjectPanel from "./ProjectPanel";
import { Avatar, LABEL, Spark, TILE, TrustChip, ago, compactNum, displayName, useLoad } from "./kit";

type Range = "24H" | "1W" | "1M" | "1Y" | "ALL";
const SPAN: Record<Range, number> = { "24H": 1, "1W": 7, "1M": 30, "1Y": 365, ALL: 0 };

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const seg = (on: boolean) => `rounded-full px-[10px] py-[4px] text-[11px] font-semibold transition ${on ? "bg-[#8b3efe] text-white" : "text-[#69728a] hover:text-[#1c2533]"}`;
const fmtVal = (v: number, m: "price" | "mcap") => (m === "price" ? (v >= 100 ? v.toFixed(1) : v.toFixed(4)) : compactNum(v));

export function PriceChart({ term, height = 260 }: { term: string; height?: number }) {
  const [range, setRange] = useState<Range>("1M");
  const [metric, setMetric] = useState<"price" | "mcap">("price");
  const [curve, setCurve] = useState<1 | 2>(1);
  const [hover, setHover] = useState<number | null>(null);
  const [box, W] = useWidth();
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const h = useLoad(() => priceHistory(term, curve), [term, curve]);
  const since = SPAN[range] ? Date.now() - SPAN[range] * 864e5 : 0;
  const all = h.data ?? [];
  const inRange = all.filter((p) => new Date(p.at).getTime() >= since);
  const before = all.filter((p) => new Date(p.at).getTime() < since).at(-1);
  const pts = before ? [{ ...before, at: new Date(since).toISOString() }, ...inRange] : inRange;
  const vals = pts.map((p) => (metric === "price" ? p.price : p.mcap));
  const L = 56, B = 26, T = 10, R = 8, H = height;
  const lo0 = Math.min(...vals), hi0 = Math.max(...vals);
  const pad = (hi0 - lo0) * 0.12 || hi0 * 0.05 || 1;
  const lo = Math.max(0, lo0 - pad), hi = hi0 + pad;
  const t0 = since || (pts.length ? new Date(pts[0]!.at).getTime() : Date.now() - 864e5), t1 = Date.now();
  const X = (t: number) => L + ((t - t0) / (t1 - t0 || 1)) * (W - L - R);
  const Y = (v: number) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  const xy = pts.map((p, i) => [X(new Date(p.at).getTime()), Y(vals[i]!)] as const);
  const line = xy.length ? `M${xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" H")} H${X(t1).toFixed(1)}`.replace(/ H(\d)/g, (m) => m) : "";
  const stepLine = xy.length ? xy.reduce((d, [x, y], i) => d + (i ? ` H${x.toFixed(1)} V${y.toFixed(1)}` : `M${x.toFixed(1)},${y.toFixed(1)}`), "") + ` H${X(t1).toFixed(1)}` : "";
  void line;
  const last = vals.at(-1), first = vals[0];
  const change = last != null && first ? ((last - first) / first) * 100 : 0;
  const yTicks = [0, 1, 2, 3].map((i) => lo + ((hi - lo) * i) / 3);
  const xTicks = [0, 1, 2, 3, 4].map((i) => t0 + ((t1 - t0) * i) / 4);
  const dateFmt = (t: number) => new Date(t).toLocaleDateString(undefined, SPAN[range] === 1 ? { hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit" });
  const shown = hover != null && pts[hover] ? hover : null;
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!xy.length) return;
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    for (let i = 0; i < xy.length; i++) if (Math.abs(xy[i]![0] - x) < Math.abs(xy[best]![0] - x)) best = i;
    setHover(best);
  };

  return (
    <div className={`${TILE} p-[24px]`}>
      <div className="flex flex-wrap items-start justify-between gap-[12px]">
        <div>
          <span className={LABEL}>{metric === "price" ? "Share price" : "Market cap"}</span>
          <p className="mt-[4px] flex items-baseline gap-[8px] text-[26px] font-semibold tabular-nums tracking-[-0.8px]">
            {shown != null ? fmtVal(vals[shown]!, metric) : last == null ? "–" : fmtVal(last, metric)}<span className={`${LABEL} !text-[11px]`}>TRUST</span>
            {last != null && shown == null && <span className={`text-[13px] font-semibold ${change >= 0 ? "text-[#0b8a6a]" : "text-[#c2414a]"}`}>{change >= 0 ? "+" : ""}{change.toFixed(1)}%</span>}
            {shown != null && <span className="text-[12px] font-medium text-[#98a0b4]">{new Date(pts[shown]!.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-[6px]">
          <div className="flex rounded-full bg-white/70 p-[3px] ring-[0.833px] ring-[rgba(28,37,51,0.08)]">{([1, 2] as const).map((c) => <button key={c} type="button" onClick={() => setCurve(c)} className={seg(curve === c)}>{c === 1 ? "Linear" : "Exponential"}</button>)}</div>
          <div className="flex rounded-full bg-white/70 p-[3px] ring-[0.833px] ring-[rgba(28,37,51,0.08)]">{(["price", "mcap"] as const).map((m) => <button key={m} type="button" onClick={() => setMetric(m)} className={seg(metric === m)}>{m === "price" ? "Price" : "MCap"}</button>)}</div>
          <div className="flex rounded-full bg-white/70 p-[3px] ring-[0.833px] ring-[rgba(28,37,51,0.08)]">{(Object.keys(SPAN) as Range[]).map((r) => <button key={r} type="button" onClick={() => setRange(r)} className={seg(range === r)}>{r}</button>)}</div>
        </div>
      </div>
      <div ref={box} className="relative mt-[14px]">
        {h.loading && !h.data ? <div className="animate-pulse rounded-[24px] bg-[#efebf8]" style={{ height: H }} />
          : pts.length < 1 ? <div className="flex items-center justify-center text-[12px] text-[#98a0b4]" style={{ height: H }}>No trades on this curve yet.</div>
          : (
            <svg width={W} height={H} className="block touch-none" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
              <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8b3efe" stopOpacity="0.28" /><stop offset="1" stopColor="#8b3efe" stopOpacity="0.02" /></linearGradient></defs>
              {yTicks.map((v, i) => (
                <g key={i}>
                  <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke="rgba(28,37,51,0.08)" strokeDasharray="3 5" />
                  <text x={L - 8} y={Y(v)} dy="0.35em" textAnchor="end" className="fill-[#98a0b4] font-['Geist_Mono','ui-monospace',monospace] text-[10px]">{fmtVal(v, metric)}</text>
                </g>
              ))}
              {xTicks.map((t, i) => <text key={i} x={X(t)} y={H - 6} textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"} className="fill-[#98a0b4] font-['Geist_Mono','ui-monospace',monospace] text-[10px]">{dateFmt(t)}</text>)}
              <path d={`${stepLine} V${H - B} H${xy[0]![0]} Z`} fill={`url(#${id})`} />
              <path d={stepLine} fill="none" stroke="#8b3efe" strokeWidth="2" strokeLinejoin="round" />
              {shown != null && (
                <g>
                  <line x1={xy[shown]![0]} x2={xy[shown]![0]} y1={T} y2={H - B} stroke="rgba(28,37,51,0.25)" strokeDasharray="2 3" />
                  <circle cx={xy[shown]![0]} cy={xy[shown]![1]} r={4.5} fill="#8b3efe" stroke="white" strokeWidth={2} />
                </g>
              )}
            </svg>
          )}
      </div>
    </div>
  );
}

export function CurveSplit({ term }: { term: string }) {
  const c = useLoad(() => curveSplit(term), [term]);
  if (!c.data?.length) return null;
  return (
    <div className={`${TILE} p-[24px]`}>
      <div className={`mb-[8px] grid grid-cols-4 gap-[8px] ${LABEL}`}><span>Curve</span><span className="text-right">Price</span><span className="text-right">MCap</span><span className="text-right">Holders</span></div>
      {c.data.map((r) => (
        <div key={r.curve} className="grid grid-cols-4 gap-[8px] border-t-[0.833px] border-[rgba(28,37,51,0.06)] py-[8px] text-[13px] tabular-nums">
          <span className="flex items-center gap-[6px] font-semibold"><span className={`size-[7px] rounded-full ${r.curve === 1 ? "bg-[#8b3efe]" : "bg-[#8b3efe]"}`} />{r.curve === 1 ? "Linear" : "Exponential"}</span>
          <span className="text-right">{r.price.toFixed(4)}</span>
          <span className="text-right">{compactNum(r.mcap)}</span>
          <span className="text-right">{r.holders}</span>
        </div>
      ))}
    </div>
  );
}

export function HistoryCard({ person, project }: { person?: string; project?: string }) {
  const h = useLoad(() => trustHistory({ person, project }), [person, project]);
  return (
    <div className={`${TILE} p-[24px]`}>
      {h.loading && !h.data ? <div className="h-[170px] animate-pulse rounded-[12px] bg-[#f4f1fc]" /> : <Spark times={h.data ?? []} label={person ? "Trusted by, over time" : "Recommendations, over time"} />}
    </div>
  );
}

export function BackBar({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" onClick={onBack} className={`mb-[12px] inline-flex items-center gap-[6px] ${LABEL} !text-[#69728a] transition hover:!text-[#1c2533]`}>
      <ArrowLeft className="size-[13px]" />Back
    </button>
  );
}

export function OpenPageButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} aria-label="Open full page" title="Open full page"
      className="absolute right-[62px] top-[20px] z-10 flex size-[34px] items-center justify-center rounded-full border-[1.25px] border-[rgba(28,37,51,0.2)] bg-white text-[#3d485c] hover:border-[#1c2533] hover:text-[#1c2533]">
      <Maximize2 className="size-[14px]" />
    </button>
  );
}

export function MarketRow({ term, req }: { term: string; req: StakeRequest | null }) {
  return (
    <div className="grid gap-[16px] xl:grid-cols-[minmax(0,1fr)_380px]">
      <PriceChart term={term} />
      {req ? <TradePanel inline req={req} onClose={() => {}} /> : <CurveSplit term={term} />}
    </div>
  );
}

function StatLine({ items, share }: { items: [string, React.ReactNode][]; share?: boolean }) {
  const { toast } = useToast();
  return (
    <div className="flex flex-wrap items-center gap-x-[24px] gap-y-[8px] border-b-[0.833px] border-[rgba(28,37,51,0.08)] pb-[16px]">
      {items.map(([k, v]) => <span key={k} className="flex items-baseline gap-[8px] text-[14px]"><span className="text-[#69728a]">{k}</span><b className="tabular-nums">{v}</b></span>)}
      {share && (
        <button type="button" onClick={() => { void navigator.clipboard?.writeText(window.location.href); toast({ title: "Link copied" }); }}
          className="ml-auto inline-flex min-h-[38px] items-center gap-[6px] rounded-full bg-white/80 px-[16px] text-[13px] font-semibold ring-[0.833px] ring-[rgba(28,37,51,0.12)] hover:ring-[rgba(28,37,51,0.3)]">Share<Share2 className="size-[14px]" /></button>
      )}
    </div>
  );
}

export function OpinionPage({ id, onBack }: { id: string; onBack: () => void }) {
  const g = useGraph();
  const op = useLoad(() => getOpinion(id), [id]);
  const [k, setK] = useState(0);
  const reload = () => { void op.reload(); setK((x) => x + 1); g.refresh(); };
  const o = op.data;
  if (op.loading && !o) return <div><BackBar onBack={onBack} /><div className={`${TILE} h-[420px] animate-pulse`} /></div>;
  if (!o) return <div><BackBar onBack={onBack} /><p className="text-[14px] text-[#69728a]">This opinion isn&apos;t on the graph.</p></div>;
  const who = o.about.person ? (o.about.person === g.me ? "You" : displayName(o.about.person, o.about.name)) : o.about.name;
  const total = o.forStaked + o.againstStaked;
  const pct = total > 0 ? (o.forStaked / total) * 100 : 100;
  const req = stakeRequests(g.me).opinion({ tripleId: o.tripleId, counterId: o.counterId, text: o.text, about: o.about }, undefined, reload);
  const pill = "inline-flex items-center gap-[8px] rounded-full bg-white/80 px-[16px] py-[8px] text-[18px] font-semibold ring-[0.833px] ring-[rgba(28,37,51,0.1)]";
  return (
    <div className="space-y-[20px]">
      <BackBar onBack={onBack} />
      <div className="flex flex-wrap items-center gap-[10px]">
        <button type="button" onClick={() => (o.about.person ? g.openPerson(o.about.person) : g.openProject(o.about.projectId!))} className={`${pill} hover:ring-[rgba(28,37,51,0.3)]`}>
          <Avatar image={o.about.image} name={who} seed={o.about.person ?? o.about.projectId ?? ""} size={30} square={!o.about.person} />{who}
        </button>
        <span className="text-[18px] text-[#69728a]">is</span>
        <span className={`${pill} ${isWarning(o.text) ? "!text-[#c2414a]" : ""}`}>“{o.text}”</span>
      </div>
      <StatLine share items={[["Total market cap", <>{compactNum(total)} TRUST</>], ["Positions", o.supporters.length + o.opposers.length], ["Shared by", displayName(o.by, o.byLabel)], ["Created", ago(o.at)]]} />
      <MarketRow term={o.tripleId} req={req} />
      <div className={`${TILE} p-[24px]`}>
        <div className="flex items-center justify-between text-[13px] font-semibold tabular-nums">
          <span className="text-[#0b8a6a]">SUPPORT · {compactNum(o.forStaked)} TRUST · {o.supporters.length}</span>
          <span className="text-[#c2414a]">{o.opposers.length} · {compactNum(o.againstStaked)} TRUST · OPPOSE</span>
        </div>
        <div className="mt-[10px] flex h-[10px] overflow-hidden rounded-full bg-[#e4545b]"><div className="h-full bg-[#0fb38a]" style={{ width: `${pct}%` }} /></div>
        <div className="mt-[20px]"><PositionsTable key={k} tripleId={o.tripleId} counterId={o.counterId} /></div>
      </div>
    </div>
  );
}

export function PersonPage({ address, onBack }: { address: string; onBack: () => void }) {
  const g = useGraph();
  return (
    <div>
      <BackBar onBack={onBack} />
      <PersonPanel key={address} address={address} page market={<MarketRow term={accountAtomId(address)} req={g.me && g.me !== address ? stakeRequests(g.me).trust(address, undefined, g.refresh) : null} />} aside={<><CurveSplit term={accountAtomId(address)} /><HistoryCard person={address} /></>} />
    </div>
  );
}

export function ProjectPage({ id, onBack }: { id: string; onBack: () => void }) {
  const g = useGraph();
  const data = useLoad(() => getProject(id), [id]);
  const p = data.data?.project;
  return (
    <div>
      <BackBar onBack={onBack} />
      <div className="mb-[16px]"><MarketRow term={id} req={p ? stakeRequests(g.me).recommend({ id: p.id, name: p.name, image: p.image }, () => { void data.reload(); g.refresh(); }) : null} /></div>
      <div className="grid gap-[24px] lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className={`${TILE} min-w-0 overflow-hidden`}><ProjectPanel key={id} id={id} /></div>
        <aside className="space-y-[16px]">
          <CurveSplit term={id} />
          <HistoryCard project={id} />
          {p && p.recommenders.length > 0 && (
            <div className={`${TILE} p-[24px]`}>
              <div className="mb-[10px] flex items-center justify-between"><span className={LABEL}>Recommended by</span><TrustChip value={p.staked} /></div>
              <div className="space-y-[2px]">
                {[...p.recommenders].sort((a, b) => b.staked - a.staked).slice(0, 12).map((r) => (
                  <button key={r.account} type="button" onClick={() => g.openPerson(r.account)} className="-mx-[6px] flex w-[calc(100%+12px)] items-center gap-[10px] rounded-[10px] px-[6px] py-[6px] text-left transition hover:bg-[#f7f5fc]">
                    <Avatar image={r.image} name={r.label || r.account} seed={r.account} size={28} />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{r.account === g.me ? "You" : displayName(r.account, r.label)}</span>
                    <span className="font-['Geist_Mono','ui-monospace',monospace] text-[11px] tabular-nums text-[#98a0b4]">{r.staked.toFixed(2)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
