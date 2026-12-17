"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Crosshair, Expand, Minus, Plus, UserRound } from "lucide-react";
import { trustNeighborhood, type GraphEdge, type GraphNode } from "@/lib/socialGraph/graph";
import { useGraph } from "./context";
import { Avatar, GhostButton, Loading, PrimaryButton, TILE, displayName, identicon } from "./kit";

type Sim = GraphNode & { x: number; y: number; vx: number; vy: number; fixed?: boolean };
const ipfs = (u?: string) => u?.replace(/^ipfs:\/\//, "https://ipfs.io/ipfs/");

export function TrustGraph({ root, compact }: { root: string; compact?: boolean }) {
  const W = compact ? 440 : 1000, H = compact ? 420 : 620;
  const g = useGraph();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [cam, setCam] = useState({ z: 1, px: 0, py: 0 });
  const [, tick] = useState(0);
  const sim = useRef(new Map<string, Sim>());
  const expanded = useRef(new Set<string>());
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ kind: "node" | "pan"; id?: string; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);

  const merge = useCallback((nodes: GraphNode[], more: GraphEdge[], around?: string) => {
    const origin = around ? sim.current.get(around) : undefined;
    for (const n of nodes) {
      const cur = sim.current.get(n.address);
      if (cur) { cur.label ??= n.label; cur.image ??= n.image; continue; }
      const a = Math.random() * Math.PI * 2, r = origin ? 60 : 220 * Math.random();
      sim.current.set(n.address, { ...n, x: (origin?.x ?? W / 2) + Math.cos(a) * r, y: (origin?.y ?? H / 2) + Math.sin(a) * r, vx: 0, vy: 0 });
    }
    setEdges((prev) => {
      const all = new Map(prev.map((e) => [`${e.from}>${e.to}`, e]));
      for (const e of more) all.set(`${e.from}>${e.to}`, e);
      return [...all.values()];
    });
  }, []);

  const expand = useCallback(async (address: string) => {
    if (expanded.current.has(address)) return;
    expanded.current.add(address);
    setLoading(true);
    try {
      const n = await trustNeighborhood([address], 40);
      merge(n.nodes, n.edges, address);
    } catch (e: any) {
      setError(e?.message ?? "Couldn't load the graph");
    } finally {
      setLoading(false);
    }
  }, [merge]);

  useEffect(() => {
    sim.current.clear();
    expanded.current.clear();
    setEdges([]);
    setSelected(null);
    void expand(root);
  }, [root, expand]);

  useEffect(() => {
    let raf = 0, t = 0;
    const step = () => {
      t += 1;
      const nodes = [...sim.current.values()];
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i]!;
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j]!;
          let dx = a.x - b.x, dy = a.y - b.y;
          const d2 = Math.max(dx * dx + dy * dy, 80);
          const f = (compact ? 1200 : 2600) / d2, d = Math.sqrt(d2);
          dx /= d; dy /= d;
          a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
        }
      }
      for (const e of edges) {
        const a = sim.current.get(e.from), b = sim.current.get(e.to);
        if (!a || !b) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
        const f = (d - (compact ? 75 : 120)) * 0.012;
        a.vx += (dx / d) * f; a.vy += (dy / d) * f; b.vx -= (dx / d) * f; b.vy -= (dy / d) * f;
      }
      for (const n of nodes) {
        const pull = compact ? 0.004 : 0.0015;
        n.vx += (W / 2 - n.x) * pull + Math.sin(t / 90 + n.x * 0.01) * 0.02;
        n.vy += (H / 2 - n.y) * pull + Math.cos(t / 110 + n.y * 0.01) * 0.02;
        if (n.fixed) { n.vx = 0; n.vy = 0; continue; }
        n.vx *= 0.82; n.vy *= 0.82;
        n.x += Math.max(-12, Math.min(12, n.vx));
        n.y += Math.max(-12, Math.min(12, n.vy));
      }
      tick((x) => (x + 1) % 1e6);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [edges]);

  const fit = (() => {
    const all = [...sim.current.values()];
    if (all.length < 2) return { x: 0, y: 0, k: 1 };
    const pad = 46;
    const xs = all.map((n) => n.x), ys = all.map((n) => n.y);
    const minX = Math.min(...xs) - pad, maxX = Math.max(...xs) + pad, minY = Math.min(...ys) - pad, maxY = Math.max(...ys) + pad;
    const k = Math.min(1.4, W / (maxX - minX), H / (maxY - minY));
    return { k, x: W / 2 - ((minX + maxX) / 2) * k, y: H / 2 - ((minY + maxY) / 2) * k };
  })();
  const clampCam = (c: { z: number; px: number; py: number }) => {
    const z = Math.min(3, Math.max(1, c.z));
    const mx = ((z - 1) * W) / 2, my = ((z - 1) * H) / 2;
    return { z, px: Math.min(mx, Math.max(-mx, c.px)), py: Math.min(my, Math.max(-my, c.py)) };
  };
  const vw = { k: fit.k * cam.z, x: W / 2 - (W / 2 - fit.x) * cam.z + cam.px, y: H / 2 - (H / 2 - fit.y) * cam.z + cam.py };
  const point = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * W, sy = ((e.clientY - r.top) / r.height) * H;
    return { sx, sy, x: (sx - vw.x) / vw.k, y: (sy - vw.y) / vw.k };
  };
  const onDown = (e: React.PointerEvent, id?: string) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = point(e);
    if (id) { const n = sim.current.get(id)!; n.fixed = true; drag.current = { kind: "node", id, sx: p.sx, sy: p.sy, ox: n.x, oy: n.y, moved: false }; }
    else drag.current = { kind: "pan", sx: p.sx, sy: p.sy, ox: cam.px, oy: cam.py, moved: false };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = point(e);
    if (Math.hypot(p.sx - d.sx, p.sy - d.sy) > 3) d.moved = true;
    if (d.kind === "node") {
      const n = sim.current.get(d.id!)!;
      const rest = [...sim.current.values()].filter((o) => o.address !== d.id);
      const xs = rest.map((o) => o.x), ys = rest.map((o) => o.y);
      const nx = d.ox + (p.sx - d.sx) / vw.k, ny = d.oy + (p.sy - d.sy) / vw.k;
      n.x = rest.length ? Math.min(Math.max(...xs) + 30, Math.max(Math.min(...xs) - 30, nx)) : nx;
      n.y = rest.length ? Math.min(Math.max(...ys) + 30, Math.max(Math.min(...ys) - 30, ny)) : ny;
    } else if (d.moved && cam.z > 1) setCam((c) => clampCam({ z: c.z, px: d.ox + (p.sx - d.sx), py: d.oy + (p.sy - d.sy) }));
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === "node") {
      const n = sim.current.get(d.id!);
      if (n) n.fixed = false;
      if (!d.moved) setSelected((s) => (s === d.id ? null : d.id!));
    } else if (!d.moved) setSelected(null);
  };
  const zoom = (by: number) => setCam((c) => { const z = Math.min(3, Math.max(1, c.z * by)); return clampCam({ z, px: c.px * (z - 1) / Math.max(c.z - 1, 1e-6), py: c.py * (z - 1) / Math.max(c.z - 1, 1e-6) }); });
  const onWheel = (e: React.WheelEvent) => zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const stop = (e: WheelEvent) => e.preventDefault();
    el.addEventListener("wheel", stop, { passive: false });
    return () => el.removeEventListener("wheel", stop);
  }, []);

  const degreeIn = useMemo(() => { const m = new Map<string, number>(); for (const e of edges) m.set(e.to, (m.get(e.to) ?? 0) + 1); return m; }, [edges]);
  const pairs = useMemo(() => new Set(edges.map((e) => `${e.from}>${e.to}`)), [edges]);
  const focus = hover ?? selected;
  const linked = (a: string) => !focus || a === focus || pairs.has(`${focus}>${a}`) || pairs.has(`${a}>${focus}`);
  const radius = (a: string) => (a === g.me ? 21 : a === root ? 20 : Math.min(17, 11 + Math.sqrt(degreeIn.get(a) ?? 0) * 2.2));
  const shortName = (a: string, label?: string) => { const t = displayName(a, label); return t.length > 16 ? `${t.slice(0, 15)}…` : t; };
  const nodes = [...sim.current.values()];
  const sel = selected ? sim.current.get(selected) : null;
  const selIn = selected ? edges.filter((e) => e.to === selected).length : 0;
  const selOut = selected ? edges.filter((e) => e.from === selected).length : 0;
  const color = (a: string) => (a === g.me ? "#8b3efe" : g.circle.has(a) ? "#6e2bd8" : "#98a0b4");

  return (
    <div className={`${TILE} relative overflow-hidden`}>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className={`block w-full ${cam.z > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-default"} touch-none select-none ${compact ? "h-[400px]" : "h-[560px]"}`}
        onPointerDown={(e) => onDown(e)} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp} onWheel={onWheel}>
        <defs>
          <radialGradient id={`${uid}bg`} cx="50%" cy="45%" r="70%"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#f5f2fd" /></radialGradient>
          <filter id={`${uid}sh`} x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor="#1c2533" floodOpacity="0.16" /></filter>
          {["on", "me"].map((k) => (
            <marker key={k} id={`${uid}a${k}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto" markerUnits="userSpaceOnUse">
              <path d="M1,1.5 L8,5 L1,8.5" fill="none" stroke={k === "me" ? "#8b3efe" : "#6e2bd8"} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
          ))}
          {nodes.map((n) => <clipPath key={n.address} id={`${uid}c${n.address}`}><circle cx={n.x} cy={n.y} r={radius(n.address)} /></clipPath>)}
        </defs>
        <rect x={-W} y={-H} width={W * 3} height={H * 3} fill={`url(#${uid}bg)`} />
        <g transform={`translate(${vw.x},${vw.y}) scale(${vw.k})`}>
          {edges.map((e) => {
            const a = sim.current.get(e.from), b = sim.current.get(e.to);
            if (!a || !b) return null;
            const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
            const rb = radius(e.to) + 6, ra = radius(e.from) + 3;
            const on = !!focus && (e.from === focus || e.to === focus);
            const mine = e.from === g.me || e.to === g.me;
            const bend = Math.min(26, d * 0.12);
            const mx = (a.x + b.x) / 2 - (dy / d) * bend, my = (a.y + b.y) / 2 + (dx / d) * bend;
            const path = `M${a.x + (dx / d) * ra},${a.y + (dy / d) * ra} Q${mx},${my} ${b.x - (dx / d) * rb},${b.y - (dy / d) * rb}`;
            return (
              <g key={`${e.from}>${e.to}`} opacity={focus && !on ? 0.12 : 1}>
                <path d={path} fill="none" strokeLinecap="round"
                  stroke={on ? "#6e2bd8" : mine ? "#8b3efe" : "rgba(124,92,252,0.22)"} strokeOpacity={on ? 0.85 : mine ? 0.55 : 1} strokeWidth={on ? 1.6 : mine ? 1.6 : 1.1}
                  markerEnd={on || mine ? `url(#${uid}a${on ? "on" : "me"})` : undefined} />
                {(on || mine) && (
                  <path d={path} fill="none" stroke={on ? "#6e2bd8" : "#8b3efe"} strokeWidth={2.2} strokeLinecap="round" strokeDasharray="2 14" opacity={0.9}>
                    <animate attributeName="stroke-dashoffset" from="16" to="0" dur="1.2s" repeatCount="indefinite" />
                  </path>
                )}
              </g>
            );
          })}
          {nodes.map((n) => {
            const r = radius(n.address);
            const show = (!compact && nodes.length <= 45) || n.address === g.me || n.address === root || g.circle.has(n.address) || n.address === focus || (!!focus && linked(n.address)) || r >= 16;
            return (
              <g key={n.address} className="cursor-pointer" opacity={linked(n.address) ? 1 : 0.25}
                onPointerDown={(e) => onDown(e, n.address)} onPointerEnter={() => setHover(n.address)} onPointerLeave={() => setHover(null)}
                onDoubleClick={() => g.openPerson(n.address)}>
                {(n.address === g.me || n.address === selected || n.address === focus) && <circle cx={n.x} cy={n.y} r={r + 7} fill={n.address === g.me ? "rgba(139,62,254,0.12)" : "rgba(110,43,216,0.1)"} />}
                <circle cx={n.x} cy={n.y} r={r + 2.5} fill="white" filter={`url(#${uid}sh)`} stroke={n.address === g.me || n.address === selected ? color(n.address) : g.circle.has(n.address) ? "rgba(110,43,216,0.45)" : "none"} strokeWidth={n.address === g.me || n.address === selected ? 2 : 1.2} />
                {n.image
                  ? <image href={ipfs(n.image)} x={n.x - r} y={n.y - r} width={r * 2} height={r * 2} clipPath={`url(#${uid}c${n.address})`} preserveAspectRatio="xMidYMid slice" />
                  : <>
                      <g clipPath={`url(#${uid}c${n.address})`}>
                        <circle cx={n.x} cy={n.y} r={r} fill={identicon(n.address).to} />
                        <circle cx={n.x - r * 0.3} cy={n.y - r * 0.3} r={r} fill={identicon(n.address).from} opacity={0.7} />
                        {identicon(n.address).cells.map(([cx, cy]) => <rect key={`${cx}-${cy}`} x={n.x - r * 0.62 + cx * r * 0.25} y={n.y - r * 0.62 + cy * r * 0.25} width={r * 0.255} height={r * 0.255} fill="white" fillOpacity={0.88} />)}
                      </g>
                    </>}
                {show && (
                  <text x={n.x} y={n.y + r + 16} textAnchor="middle" fontSize={11} fontWeight={600} fill={n.address === g.me ? "#6e2bd8" : "#3d485c"} stroke="white" strokeWidth={4} strokeLinejoin="round" paintOrder="stroke">
                    {n.address === g.me ? "You" : shortName(n.address, n.label)}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      <div className="pointer-events-none absolute left-[14px] top-[14px] flex flex-col gap-[8px]">
        {sel && (
          <div className="pointer-events-auto w-[250px] rounded-[18px] border-[0.833px] border-[rgba(28,37,51,0.1)] bg-white/95 p-[12px] shadow-[0_10px_30px_rgba(28,37,51,0.12)] backdrop-blur">
            <div className="flex items-center gap-[10px]">
              <Avatar image={sel.image} name={sel.label || sel.address} seed={sel.address} size={36} />
              <div className="min-w-0">
                <p className="truncate text-[14px] font-semibold">{sel.address === g.me ? "You" : displayName(sel.address, sel.label)}</p>
                <p className="text-[11px] text-[#69728a]">Trusted by {selIn} here · trusts {selOut}</p>
              </div>
            </div>
            <div className="mt-[10px] flex gap-[6px]">
              <PrimaryButton small onClick={() => g.openPerson(sel.address)}><UserRound className="size-[13px]" />Profile</PrimaryButton>
              <GhostButton small disabled={expanded.current.has(sel.address)} onClick={() => void expand(sel.address)}><Expand className="size-[13px]" />{expanded.current.has(sel.address) ? "Shown" : "Their network"}</GhostButton>
            </div>
          </div>
        )}
      </div>

      <div className="absolute right-[14px] top-[14px] flex flex-col gap-[6px]">
        {[{ icon: Plus, label: "Zoom in", on: () => zoom(1.25) }, { icon: Minus, label: "Zoom out", on: () => zoom(0.8) }, { icon: Crosshair, label: "Recenter", on: () => setCam({ z: 1, px: 0, py: 0 }) }].map((b) => (
          <button key={b.label} type="button" onClick={b.on} aria-label={b.label} title={b.label}
            className="flex size-[34px] items-center justify-center rounded-full border-[0.833px] border-[rgba(28,37,51,0.15)] bg-white text-[#3d485c] hover:border-[#8a3ffc] hover:text-[#8a3ffc]">
            <b.icon className="size-[15px]" />
          </button>
        ))}
      </div>

      <div className="absolute bottom-[12px] left-[14px] flex flex-wrap items-center gap-x-[14px] gap-y-[4px] rounded-[12px] bg-white/90 px-[10px] py-[6px] text-[11px] text-[#69728a] backdrop-blur">
        <span className="inline-flex items-center gap-[5px]"><span className="size-[9px] rounded-full bg-white ring-[2px] ring-[#8b3efe]" />You</span>
        <span className="inline-flex items-center gap-[5px]"><span className="size-[9px] rounded-full bg-white ring-[1.5px] ring-[rgba(110,43,216,0.45)]" />You trust</span>
        <span className="inline-flex items-center gap-[5px]"><span className="size-[9px] rounded-full bg-white shadow-[0_1px_3px_rgba(28,37,51,0.25)]" />Others</span>
        {!compact && <span>Arrow = trusts · click to focus · double-click for profile · drag, scroll to zoom</span>}
      </div>
      {loading && <div className="absolute bottom-[12px] right-[14px]"><Loading label="Reading the graph…" /></div>}
      {error && <p className="absolute bottom-[44px] left-[14px] text-[12px] text-[#c2414a]">{error}</p>}
      {!loading && nodes.length <= 1 && <p className="pointer-events-none absolute inset-x-0 top-1/2 text-center text-[13px] text-[#69728a]">No trust connections yet.</p>}
    </div>
  );
}
