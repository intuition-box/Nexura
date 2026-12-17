"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { trustNeighborhood } from "@/lib/socialGraph/graph";
import { useGraph } from "./context";
import { identicon, useLoad } from "./kit";

type P = { x: number; y: number; vx: number; vy: number; r: number; person?: { id: string; image?: string; from: string; to: string; me: boolean }; ph: number };
type Packet = { a: number; b: number; t: number; speed: number };

const ipfs = (u?: string) => u?.replace(/^ipfs:\/\//, "https://ipfs.io/ipfs/");

export function NodeField() {
  const g = useGraph();
  const net = useLoad(async () => (g.me ? trustNeighborhood([g.me], 40) : null), [g.me]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let seed = 4242;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const people = (net.data?.nodes ?? []).slice(0, 16);
    const imgs = new Map<string, HTMLImageElement>();
    for (const p of people) if (p.image) { const im = new Image(); im.src = ipfs(p.image)!; imgs.set(p.address, im); }
    let w = 0, h = 0, pts: P[] = [], realLinks: [number, number][] = [];
    const packets: Packet[] = [];
    const LINK = 125;

    const build = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = cv.clientWidth; h = cv.clientHeight;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed = 4242;
      const filler = Math.round(Math.min(60, (w * h) / 24000));
      pts = [
        ...people.map((n): P => {
          const ic = identicon(n.address);
          const me = n.address === g.me;
          return { x: rnd() * w, y: rnd() * h, vx: (rnd() - 0.5) * 0.16, vy: (rnd() - 0.5) * 0.16, r: me ? 12 : 6.5 + rnd() * 3, ph: rnd() * 6.28, person: { id: n.address, image: n.image, from: ic.from, to: ic.to, me } };
        }),
        ...Array.from({ length: filler }, (): P => ({ x: rnd() * w, y: rnd() * h, vx: (rnd() - 0.5) * 0.24, vy: (rnd() - 0.5) * 0.24, r: 1.6 + rnd() * 1.8, ph: rnd() * 6.28 })),
      ];
      const idx = new Map(people.map((n, i) => [n.address, i]));
      realLinks = (net.data?.edges ?? []).map((e) => [idx.get(e.from), idx.get(e.to)] as const).filter((x): x is [number, number] => x[0] != null && x[1] != null);
    };

    let raf = 0, lastSpawn = 0;
    const frame = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      if (!still) for (const p of pts) {
        p.x += p.vx; p.y += p.vy;
        if (p.x < -30) p.x = w + 30; else if (p.x > w + 30) p.x = -30;
        if (p.y < -30) p.y = h + 30; else if (p.y > h + 30) p.y = -30;
      }
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]!;
        for (let j = i + 1; j < pts.length; j++) {
          const b = pts[j]!;
          const dx = a.x - b.x, dy = a.y - b.y;
          if (Math.abs(dx) > LINK || Math.abs(dy) > LINK) continue;
          const d = Math.hypot(dx, dy);
          if (d > LINK) continue;
          ctx.strokeStyle = `rgba(110, 60, 230, ${0.14 * (1 - d / LINK)})`;
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
      for (const [ai, bi] of realLinks) {
        const a = pts[ai]!, b = pts[bi]!;
        if (Math.hypot(a.x - b.x, a.y - b.y) > 380) continue;
        const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
        grad.addColorStop(0, "rgba(139, 62, 254, 0.3)");
        grad.addColorStop(1, "rgba(90, 168, 255, 0.25)");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      if (!still && realLinks.length && t - lastSpawn > 900) {
        lastSpawn = t;
        const [a, b] = realLinks[Math.floor(Math.random() * realLinks.length)]!;
        packets.push({ a, b, t: 0, speed: 0.006 + Math.random() * 0.006 });
      }
      for (let i = packets.length - 1; i >= 0; i--) {
        const k = packets[i]!;
        k.t += k.speed;
        if (k.t >= 1) { packets.splice(i, 1); continue; }
        const a = pts[k.a]!, b = pts[k.b]!;
        const x = a.x + (b.x - a.x) * k.t, y = a.y + (b.y - a.y) * k.t;
        const glow = ctx.createRadialGradient(x, y, 0, x, y, 10);
        glow.addColorStop(0, "rgba(139, 62, 254, 0.9)");
        glow.addColorStop(1, "rgba(139, 62, 254, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
      }
      for (const p of pts) {
        const pulse = (Math.sin(t / 1300 + p.ph) + 1) / 2;
        if (!p.person) {
          ctx.fillStyle = `rgba(110, 60, 230, ${0.28 + pulse * 0.16})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
          continue;
        }
        const halo = ctx.createRadialGradient(p.x, p.y, p.r, p.x, p.y, p.r * 2.6);
        halo.addColorStop(0, `rgba(139, 62, 254, ${0.1 + pulse * 0.08})`);
        halo.addColorStop(1, "rgba(139, 62, 254, 0)");
        ctx.fillStyle = halo;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 2.6, 0, Math.PI * 2); ctx.fill();
        if (p.person.me) {
          ctx.strokeStyle = `rgba(139, 62, 254, ${0.6 * (1 - pulse)})`;
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 6 + pulse * 14, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.globalAlpha = p.person.me ? 1 : 0.65;
        ctx.save();
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.clip();
        const im = imgs.get(p.person.id);
        if (im?.complete && im.naturalWidth) ctx.drawImage(im, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
        else {
          const fill = ctx.createLinearGradient(p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r);
          fill.addColorStop(0, p.person.from); fill.addColorStop(1, p.person.to);
          ctx.fillStyle = fill;
          ctx.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
        }
        ctx.restore();
        ctx.strokeStyle = p.person.me ? "#8b3efe" : "rgba(255,255,255,0.95)";
        ctx.lineWidth = p.person.me ? 3 : 2;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (!still) raf = requestAnimationFrame(frame);
    };
    build();
    raf = requestAnimationFrame(frame);
    window.addEventListener("resize", build);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", build); };
  }, [net.data, g.me, mounted]);

  if (!mounted) return null;
  return createPortal(
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden opacity-40 [mask-image:radial-gradient(ellipse_60%_55%_at_55%_50%,rgba(0,0,0,0.35)_0%,rgba(0,0,0,0.55)_55%,black_100%)]">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_15%_0%,rgba(139,62,254,0.14),transparent_55%),radial-gradient(ellipse_at_90%_70%,rgba(90,168,255,0.12),transparent_50%)]" />
      <canvas ref={canvas} className="absolute inset-0 size-full" />
    </div>,
    document.body,
  );
}
