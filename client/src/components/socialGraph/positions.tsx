"use client";

import { useMemo, useState } from "react";
import type { Position } from "@/lib/socialGraph/graph";
import { useGraph } from "./context";
import { useStake } from "./stake";
import { Avatar, Empty, Figure, GhostButton, LABEL, TILE, TrustChip, ago, compactNum } from "./kit";

type Kind = "all" | Position["kind"];
type Sort = "value" | "pnl" | "pnlPct" | "newest";
const KINDS: { id: Kind; label: string }[] = [{ id: "all", label: "All" }, { id: "trust", label: "Trust" }, { id: "opinion", label: "Opinions" }, { id: "recommend", label: "Recommendations" }, { id: "other", label: "Other" }];
const tone = (v: number) => (v > 0.00001 ? "text-[#0b8a6a]" : v < -0.00001 ? "text-[#c2414a]" : "text-[#69728a]");
const sign = (v: number) => (v > 0 ? "+" : "");

export function PositionsList() {
  const g = useGraph();
  const stake = useStake();
  const [kind, setKind] = useState<Kind>("all");
  const [sort, setSort] = useState<Sort>("value");
  const all = g.positions ?? [];
  const rows = useMemo(() => {
    const list = all.filter((p) => kind === "all" || p.kind === kind);
    const by: Record<Sort, (a: Position, b: Position) => number> = {
      value: (a, b) => b.value - a.value, pnl: (a, b) => b.pnl - a.pnl, pnlPct: (a, b) => b.pnlPct - a.pnlPct, newest: (a, b) => b.at.localeCompare(a.at),
    };
    return [...list].sort(by[sort]);
  }, [all, kind, sort]);
  const value = all.reduce((s, p) => s + p.value, 0), dep = all.reduce((s, p) => s + p.deposited, 0), pnl = all.reduce((s, p) => s + p.pnl, 0);

  const open = (p: Position) => {
    if (p.kind === "opinion" && p.tripleId) return g.openOpinion(p.tripleId);
    if (p.subject?.person) return g.openPerson(p.subject.person);
    if (p.subject?.projectId) return g.openProject(p.subject.projectId);
  };
  const manage = (p: Position, mode: "buy" | "sell") => {
    if (p.kind === "trust" && p.subject?.person) return stake.trust(p.subject.person, p.subject.name, undefined, mode, p.curve);
    if (p.kind === "recommend" && p.subject?.projectId) return stake.recommend({ id: p.subject.projectId, name: p.subject.name, image: p.subject.image }, undefined, mode, p.curve);
    if (p.kind === "opinion" && p.tripleId) return stake.opinion({ tripleId: p.tripleId, text: p.claim ?? "", about: { person: p.subject?.person, projectId: p.subject?.projectId, name: p.subject?.name ?? "", image: p.subject?.image } }, p.side, undefined, mode, p.curve);
    return stake.info({ tripleId: p.term, label: "Position", value: p.title }, { id: p.subject?.projectId ?? "", name: p.title }, undefined, mode, p.curve);
  };

  if (!g.positions) return <div className={`${TILE} h-[220px] animate-pulse`} />;
  if (!all.length) return <Empty>You don&apos;t hold any positions yet.</Empty>;

  return (
    <div className="space-y-[12px]">
      <div className={`${TILE} grid grid-cols-2 gap-[18px] p-[22px] md:grid-cols-4`}>
        <Figure value={compactNum(value)} unit="TRUST" label="Value" />
        <Figure value={compactNum(dep)} unit="TRUST" label="Deposited" />
        <Figure value={<span className={tone(pnl)}>{sign(pnl)}{pnl.toFixed(3)}</span>} unit="TRUST" label="P&L" />
        <Figure value={<span className={tone(pnl)}>{sign(pnl)}{dep ? ((pnl / dep) * 100).toFixed(1) : "0.0"}%</span>} label="Return" />
      </div>

      <div className="flex flex-wrap items-center gap-[6px]">
        {KINDS.map((k) => {
          const n = k.id === "all" ? all.length : all.filter((p) => p.kind === k.id).length;
          if (!n && k.id !== "all") return null;
          return (
            <button key={k.id} type="button" onClick={() => setKind(k.id)}
              className={`rounded-full px-[12px] py-[6px] text-[12px] font-semibold transition ${kind === k.id ? "bg-[#8b3efe] text-white" : "bg-white text-[#3d485c] shadow-[inset_0_0_0_0.833px_rgba(28,37,51,0.12)] hover:shadow-[inset_0_0_0_1px_rgba(28,37,51,0.3)]"}`}>
              {k.label} <span className="font-['Geist_Mono','ui-monospace',monospace] font-medium opacity-60">{n}</span>
            </button>
          );
        })}
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort positions"
          className="ml-auto h-[34px] rounded-full border-[0.833px] border-[rgba(28,37,51,0.15)] bg-white px-[12px] text-[12px] font-semibold text-[#3d485c] outline-none">
          <option value="value">Highest value</option><option value="pnl">Best P&amp;L</option><option value="pnlPct">Best return</option><option value="newest">Newest</option>
        </select>
      </div>

      <div className={`${TILE} overflow-hidden`}>
        <div className={`hidden items-center gap-[12px] border-b-[0.833px] border-[rgba(28,37,51,0.07)] px-[20px] py-[10px] md:flex ${LABEL}`}>
          <span className="flex-1">Market</span><span className="w-[80px]">Side</span><span className="w-[80px]">Curve</span><span className="w-[90px]">Value</span><span className="w-[120px]">P&amp;L</span><span className="w-[136px]" />
        </div>
        <div className="divide-y-[0.833px] divide-[rgba(28,37,51,0.06)]">
          {rows.map((p) => (
            <div key={`${p.term}-${p.curve}`} className="flex flex-col gap-[8px] px-[20px] py-[12px] transition hover:bg-[#faf9fd] md:flex-row md:items-center md:gap-[12px]">
              <button type="button" onClick={() => open(p)} className="flex min-w-0 flex-1 items-center gap-[10px] text-left">
                <Avatar image={p.subject?.image} name={p.subject?.name || p.title} seed={p.subject?.person ?? p.subject?.projectId ?? p.term} size={32} square={!p.subject?.person} />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold">{p.title}</span>
                  <span className="block text-[11px] text-[#98a0b4]">{KINDS.find((k) => k.id === p.kind)?.label} · {ago(p.at)}</span>
                </span>
              </button>
              <span className="md:w-[80px]"><span className={`rounded-full px-[8px] py-[2px] text-[11px] font-semibold ${p.side === "for" ? "bg-[rgba(15,179,138,0.1)] text-[#0b8a6a]" : "bg-[rgba(228,84,91,0.1)] text-[#c2414a]"}`}>{p.side === "for" ? "Support" : "Oppose"}</span></span>
              <span className="text-[12px] font-medium text-[#3d485c] md:w-[80px]">{p.curve === 1 ? "Linear" : "Exponential"}</span>
              <span className="md:w-[90px]"><TrustChip value={p.value} /></span>
              <span className={`text-[12px] font-semibold tabular-nums md:w-[120px] ${tone(p.pnl)}`}>{sign(p.pnl)}{p.pnl.toFixed(3)} <span className="font-medium">({sign(p.pnl)}{p.pnlPct.toFixed(1)}%)</span></span>
              <span className="flex gap-[6px] md:w-[136px] md:justify-end">
                <GhostButton small onClick={() => manage(p, "buy")}>Add</GhostButton>
                <GhostButton small onClick={() => manage(p, "sell")}>Sell</GhostButton>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
