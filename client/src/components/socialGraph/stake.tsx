"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, ExternalLink, HelpCircle, Info, Loader2, Wallet, X } from "lucide-react";
import type { Hex } from "viem";
import { backClaim, clearLastTx, counterOf, lastTxUrl, marketQuote, recommendProject, sponsorUser, stakeClaim, trustPerson, walletBalance, withCurve, withdraw, type Curve, type MarketQuote } from "@/lib/socialGraph/actions";
import { recommendTripleId, trustTripleId, type Position } from "@/lib/socialGraph/graph";
import { graphSymbol } from "@/lib/socialGraph/network";
import { useGraph, type StakeRequest } from "./context";
import { Avatar, compactNum, displayName, trustAmount, useAction } from "./kit";

const TITLES: Record<StakeRequest["kind"], string> = { trust: "Trust", opinion: "Opinion", recommend: "Recommend", info: "Back this info", sponsor: "Sponsor gas" };

const req = (r: StakeRequest) => r;

export function stakeRequests(me: string | null) {
  return {
    trust: (address: string, label?: string, onDone?: () => void, mode?: "buy" | "sell", curve?: 1 | 2) => {
      const name = displayName(address, label);
      const term = me ? trustTripleId(me, address) : "";
      return req({
        kind: "trust", title: `Trust ${name}`, subject: { person: address, name: label ?? "" }, mode, curve,
        terms: { for: term, alias: [`trust-${address}`] },
        run: (_s, curve, amt) => withCurve(curve, () => trustPerson(address, amt)),
        sell: (_s, curve, part) => withCurve(curve, () => withdraw(term as Hex, part)),
        done: () => `You trust ${name}`, onDone,
      });
    },
    opinion: (o: { tripleId: string; counterId?: string; text: string; about: { person?: string; projectId?: string; name: string; image?: string } }, side?: "for" | "against", onDone?: () => void, mode?: "buy" | "sell", curve?: 1 | 2) => {
      const counter = o.counterId ?? counterOf(o.tripleId as Hex);
      const name = o.about.person ? displayName(o.about.person, o.about.name) : o.about.name;
      return req({
        kind: "opinion", title: name, claim: o.text, subject: o.about, side, mode, curve,
        terms: { for: o.tripleId, against: counter },
        run: (s, curve, amt) => withCurve(curve, () => stakeClaim(o.tripleId as Hex, s, amt)),
        sell: (s, curve, part) => withCurve(curve, () => withdraw((s === "for" ? o.tripleId : counter) as Hex, part)),
        done: (s) => (s === "for" ? "You agree" : "You disagree"), onDone,
      });
    },
    recommend: (p: { id: string; name: string; image?: string }, onDone?: () => void, mode?: "buy" | "sell", curve?: 1 | 2) => {
      const term = recommendTripleId(p.id);
      return req({
        kind: "recommend", title: `Recommend ${p.name}`, subject: { projectId: p.id, name: p.name, image: p.image }, mode, curve,
        terms: { for: term, alias: [`rec-${p.id}`] },
        run: (_s, curve, amt) => withCurve(curve, () => recommendProject(p.id as Hex, amt)),
        sell: (_s, curve, part) => withCurve(curve, () => withdraw(term, part)),
        done: () => `You recommend ${p.name}`, onDone,
      });
    },
    info: (item: { tripleId: string; label: string; value: string }, project: { id: string; name: string }, onDone?: () => void, mode?: "buy" | "sell", curve?: 1 | 2) => req({
      mode, curve,
      kind: "info", title: project.name, claim: `${item.label}: ${item.value}`, subject: { projectId: project.id, name: project.name },
      terms: { for: item.tripleId },
      run: (_s, curve, amt) => withCurve(curve, () => backClaim(item.tripleId as Hex, amt)),
      sell: (_s, curve, part) => withCurve(curve, () => withdraw(item.tripleId as Hex, part)),
      done: () => "You back this", onDone,
    }),
    sponsor: (address: string, label?: string, onDone?: () => void) => req({
      kind: "sponsor", title: `Sponsor ${displayName(address, label)}`, subject: { person: address, name: label ?? "" }, terms: { for: "" },
      run: (_s, _c, amt) => sponsorUser(address, amt),
      done: () => `You sponsored ${displayName(address, label)}`, onDone,
    }),
  };
}

type Builders = ReturnType<typeof stakeRequests>;
export function useStake() {
  const g = useGraph();
  const r = stakeRequests(g.me);
  const wrap = <K extends keyof Builders>(k: K) => (...args: Parameters<Builders[K]>) => g.openStake((r[k] as (...a: Parameters<Builders[K]>) => StakeRequest)(...args));
  return { trust: wrap("trust"), opinion: wrap("opinion"), recommend: wrap("recommend"), info: wrap("info"), sponsor: wrap("sponsor") };
}

const pnlTone = (v: number) => (v > 0.00001 ? "text-[#0b8a6a]" : v < -0.00001 ? "text-[#c2414a]" : "text-[#69728a]");
const signed = (v: number, d = 2) => `${v > 0 ? "+" : ""}${v.toFixed(d)}`;

export function PnlChip({ positions }: { positions: Position[] }) {
  if (!positions.length) return null;
  const value = positions.reduce((s, p) => s + p.value, 0);
  const dep = positions.reduce((s, p) => s + p.deposited, 0);
  const pnl = positions.reduce((s, p) => s + p.pnl, 0);
  const pct = dep > 0 ? (pnl / dep) * 100 : 0;
  return (
    <span className="inline-flex shrink-0 items-center gap-[5px] rounded-full bg-[#f4f2f9] px-[8px] py-[2px] text-[11px] font-semibold tabular-nums text-[#3d485c]" title="Your position">
      You · {compactNum(value)} <span className={pnlTone(pnl)}>{signed(pct, 1)}%</span>
    </span>
  );
}

export function useMyPnl(...terms: (string | undefined)[]) {
  const g = useGraph();
  return g.positionsFor(...terms.filter((t): t is string => !!t));
}


export function StakeModal() {
  const g = useGraph();
  const req = g.stake;
  return req ? <TradePanel key={`${req.kind}${req.terms.for}${req.side ?? ""}${req.mode ?? ""}`} req={req} onClose={g.closeStake} /> : null;
}

export function TradePanel({ req, onClose, inline }: { req: StakeRequest; onClose: () => void; inline?: boolean }) {
  const g = useGraph();
  const sym = graphSymbol();
  const { busy, run } = useAction();
  const twoSided = !!req.terms.against;
  const [side, setSide] = useState<"for" | "against">(req.side ?? "for");
  const [curve, setCurve] = useState<Curve>(req.curve ?? 1);
  const [mode, setMode] = useState<"buy" | "sell">(req.mode ?? "buy");
  const [amount, setAmount] = useState("");
  const [part, setPart] = useState(1);
  const [quote, setQuote] = useState<MarketQuote | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const sponsor = req.kind === "sponsor";
  const term = side === "for" ? req.terms.for : req.terms.against ?? req.terms.for;
  const mine = g.positionsFor(term, ...(req.terms.alias ?? [])).filter((p) => p.side === side);
  const held = mine.filter((p) => p.curve === curve);

  useEffect(() => { if (g.me) void walletBalance(g.me).then(setBalance).catch(() => {}); }, [g.me]);
  useEffect(() => {
    if (sponsor || !term) return;
    let live = true;
    const t = setTimeout(() => { void marketQuote(term as Hex, curve, amount, g.me, part).then((q) => live && setQuote(q)).catch(() => live && setQuote(null)); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [term, curve, amount, part, g.me, sponsor]);

  const amt = Number(amount) || 0;
  const min = quote?.minDeposit ?? 0;
  const total = amt + (quote && !quote.exists ? quote.createCost : 0) + (quote?.gas ?? 0);
  const over = balance != null && total > balance;
  const tooSmall = !sponsor && mode === "buy" && amt > 0 && amt < min;
  const canSell = (quote?.held.shares ?? 0n) > 0n || held.length > 0;

  const submit = async () => {
    clearLastTx();
    const ok = await run("go", () => (mode === "buy" ? req.run(side, curve, amount) : req.sell!(side, curve, part)), mode === "buy" ? req.done(side) : "Position sold", () => { g.refresh(); req.onDone?.(); });
    if (ok) setDone(mode === "buy" ? req.done(side) : "Position sold");
  };


  const wrap = (c: React.ReactNode) => (inline ? <div className="rounded-[16px] border-[0.833px] border-[#e6e2ef] bg-white p-[14px]">{c}</div> : <TradeShell title={TITLES[req.kind]} onClose={onClose}>{c}</TradeShell>);
  const heldShares = quote?.held.shares ?? 0n;
  const position = mine.reduce((s, p) => s + p.value, 0);
  const pnl = mine.reduce((s, p) => s + p.pnl, 0);
  const deposited = mine.reduce((s, p) => s + p.deposited, 0);
  const verb = twoSided ? (side === "for" ? "Support" : "Oppose") : req.kind === "trust" ? "Trust" : req.kind === "recommend" ? "Recommend" : sponsor ? "Send" : "Buy";
  const ready = mode === "buy" ? amt > 0 && !over && !tooSmall : canSell;
  const label = mode === "sell" ? (canSell ? `Sell ${part === 1 ? "all" : `${part * 100}%`}` : "No position to sell") : !(amt > 0) ? "Enter an Amount" : over ? `Not enough ${sym}` : tooSmall ? `Minimum is ${min} ${sym}` : `${verb} with ${amt} ${sym}`;
  const box = "rounded-[10px] border-[0.833px] border-[#e6e2ef] bg-white";

  if (!inline) {
    const up = side === "for";
    const badge = (s: "for" | "against") => <span className={`rounded-full border-[0.833px] px-[10px] py-[2px] text-[12px] font-medium ${s === "for" ? "border-[#c9b3ff] bg-[#f1ebff] text-[#6e2bd8]" : "border-[#f3b5ba] bg-[#fdecee] text-[#b42335]"}`}>{s === "for" ? "Support" : "Oppose"}</span>;
    const subjectName = req.subject?.person ? displayName(req.subject.person, req.subject.name) : req.subject?.name ?? "";
    const chip = (children: React.ReactNode) => <span className="inline-flex max-w-full items-center gap-[8px] rounded-[10px] bg-[#f4f2f9] px-[12px] py-[8px] text-[16px] font-semibold text-[#1c2533]">{children}</span>;
    const subjectChip = req.subject && chip(<><Avatar image={req.subject.image} name={req.subject.name || req.subject.person || "?"} seed={req.subject.person ?? req.subject.projectId ?? ""} size={24} square={!req.subject.person} /><span className="truncate">{subjectName}</span></>);
    const youChip = g.me && chip(<><Avatar name={g.me} seed={g.me} size={24} /><span>You</span></>);
    const join = (w: string) => <span className="text-[16px] text-[#69728a]">{w}</span>;
    const sentence = req.kind === "opinion" ? <>{subjectChip}{join("is")}{chip(<span className="truncate">{req.claim}</span>)}</>
      : req.kind === "trust" ? <>{youChip}{join("trust")}{subjectChip}</>
      : req.kind === "recommend" ? <>{youChip}{join("recommend")}{subjectChip}</>
      : req.kind === "info" ? <>{subjectChip}{join("has")}{chip(<span className="truncate">{req.claim}</span>)}</>
      : <>{join("Send gas to")}{subjectChip}</>;
    return (
      <TradeShell title={TITLES[req.kind]} onClose={onClose} head={<div>
        <div className="flex items-center gap-[10px]">
          <h2 className="text-[22px] font-semibold">{sponsor ? "Sponsor" : "Stake"}</h2>
          {!sponsor && (twoSided ? <button type="button" onClick={() => setSide(up ? "against" : "for")} title="Switch side">{badge(side)}</button> : badge("for"))}
          <span title="Staking puts TRUST behind this. You can sell your shares at any time."><HelpCircle className="size-[16px] text-[#69728a]" /></span>
        </div>
        <p className="mt-[8px] text-[14px] text-[#69728a]">{sponsor ? "Sending gas helps this person act on Intuition" : "Staking on a Triple enhances its discoverability in the Intuition system"}</p>
      </div>}>
        {done ? (
          <div className="flex flex-col items-center gap-[10px] py-[24px] text-center">
            <CheckCircle2 className="size-[44px] text-[#0fb38a]" />
            <p className="text-[18px] font-semibold">{done}</p>
            {lastTxUrl() && <a href={lastTxUrl()!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-[5px] text-[13px] font-semibold text-[#69728a] hover:text-[#1c2533]">View transaction<ExternalLink className="size-[13px]" /></a>}
            <button type="button" onClick={onClose} className="mt-[6px] h-[40px] rounded-full bg-[#8b3efe] px-[40px] text-[14px] font-semibold text-white hover:bg-[#7c2ff0]">Done</button>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-[400px]">
            <div className="mb-[24px] flex flex-wrap items-center justify-center gap-[8px] pt-[18px]">{sentence}</div>

            {!sponsor && (
              <div className="mb-[18px] grid grid-cols-2 border-b-[1.5px] border-[#ebe8f1]">
                {(["buy", "sell"] as const).map((m) => (
                  <button key={m} type="button" disabled={m === "sell" && !canSell} onClick={() => setMode(m)}
                    className={`-mb-[1.5px] border-b-[2px] pb-[12px] text-[16px] font-semibold transition disabled:cursor-not-allowed ${mode === m ? "border-[#8b3efe] text-[#1c2533]" : "border-transparent text-[#a6a2b8] hover:text-[#4b4760]"}`}>{m === "buy" ? "Deposit" : "Redeem"}</button>
                ))}
              </div>
            )}

            {!sponsor && (
              <div className="mb-[16px] flex items-center justify-between rounded-[10px] bg-[#f7f5fc] px-[18px] py-[14px]">
                <span className="text-[15px] text-[#69728a]">Your Active Position</span>
                <span className="flex items-center gap-[10px]">{badge(side)}<span className="text-[15px] font-semibold tabular-nums">{trustAmount(position)} {sym}</span>{mine.length > 0 && <span className={`text-[12px] font-semibold ${pnlTone(pnl)}`}>{signed(deposited ? (pnl / deposited) * 100 : 0, 1)}%</span>}</span>
              </div>
            )}

            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-[6px] rounded-[6px] bg-[#f4f2f9] px-[8px] py-[4px] text-[13px] text-[#69728a]"><Wallet className="size-[13px]" />{balance == null ? "…" : `${trustAmount(balance)} ${sym}`}</span>
              {!sponsor && (
                <div className="flex items-center gap-[8px]">
                  <div className="text-right"><p className="text-[13px] font-bold">Exponential Curve</p><p className="text-[11px] text-[#69728a]">High Risk, High Reward</p></div>
                  <button type="button" role="switch" aria-checked={curve === 2} aria-label="Exponential curve" onClick={() => setCurve(curve === 2 ? 1 : 2)}
                    className={`relative h-[26px] w-[48px] rounded-full transition ${curve === 2 ? "bg-[#8b3efe]" : "bg-[#dcd8e6]"}`}>
                    <span className={`absolute top-[3px] size-[20px] rounded-full bg-white shadow transition-all ${curve === 2 ? "left-[25px]" : "left-[3px]"}`} />
                  </button>
                  <span title="Linear keeps the share price stable. Exponential raises it as more people buy, so early buyers gain more and risk more."><Info className="size-[18px] text-[#4b4760]" /></span>
                </div>
              )}
            </div>

            {mode === "buy" ? (
              <div className="flex flex-col items-center pt-[20px]">
                <input autoFocus value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" inputMode="decimal" aria-label={`Amount in ${sym}`}
                  style={{ width: `${Math.max(1, amount.length) + 0.6}ch` }}
                  className="max-w-full border-0 bg-transparent text-center text-[64px] font-bold leading-none tabular-nums text-[#1c2533] caret-[#8b3efe] outline-none placeholder:text-[#c9c5d6]" />
                <span className="mt-[10px] text-[16px] text-[#69728a]">{sym}</span>
                {min > 0 && <button type="button" onClick={() => setAmount(String(min))} className="mt-[14px] rounded-[10px] border-[0.833px] border-[#dcd8e6] px-[14px] py-[6px] text-[13px] font-semibold hover:border-[#8b3efe] hover:text-[#8b3efe]">Min</button>}
              </div>
            ) : (
              <div className="flex flex-col items-center pt-[20px]">
                <span className="text-[64px] font-bold leading-none tabular-nums">{part === 1 ? "100" : part * 100}<span className="text-[32px] text-[#69728a]">%</span></span>
                <span className="mt-[10px] text-[16px] text-[#69728a]">{quote?.sell ? `${trustAmount(quote.sell.assets)} ${sym}` : "–"}</span>
                <div className="mt-[14px] flex gap-[6px]">
                  {[0.25, 0.5, 0.75, 1].map((p) => <button key={p} type="button" onClick={() => setPart(p)} className={`rounded-[10px] border-[0.833px] px-[14px] py-[6px] text-[13px] font-semibold transition ${part === p ? "border-[#8b3efe] text-[#8b3efe]" : "border-[#dcd8e6] hover:border-[#8b3efe]"}`}>{p === 1 ? "Max" : `${p * 100}%`}</button>)}
                </div>
              </div>
            )}

            {(amt > 0 || mode === "sell") && quote && !sponsor && (
              <div className="mx-auto mt-[18px] max-w-[300px] space-y-[3px] text-[12px] text-[#69728a]">
                {mode === "buy" && quote.buy && <p className="flex justify-between"><span>You receive</span><span className="tabular-nums text-[#1c2533]">{quote.buy.shares.toFixed(4)} shares</span></p>}
                {!quote.exists && <p className="flex justify-between"><span>Creates this on Intuition</span><span className="tabular-nums">{trustAmount(quote.createCost)} {sym}</span></p>}
                <p className="flex justify-between"><span>Fees</span><span className="tabular-nums">{mode === "buy" ? (quote.buy ? `${trustAmount(quote.buy.fees)} ${sym}` : "–") : quote.sell ? `${trustAmount(quote.sell.fees)} ${sym}` : "–"}</span></p>
                <p className="flex justify-between"><span>Estimated gas</span><span className="tabular-nums">{trustAmount(quote.gas)} {sym}</span></p>
                {mode === "buy" && <p className="flex justify-between font-semibold text-[#1c2533]"><span>Total</span><span className="tabular-nums">{trustAmount(total)} {sym}</span></p>}
              </div>
            )}

            <div className="mt-[22px] flex justify-center">
              <button type="button" disabled={!ready || busy === "go"} onClick={() => void submit()}
                className={`flex h-[40px] min-w-[200px] items-center justify-center gap-[8px] rounded-full px-[28px] text-[14px] font-semibold transition ${ready ? "bg-[#8b3efe] text-white hover:bg-[#7c2ff0]" : "bg-[#ebe8f1] text-[#98a0b4]"}`}>
                {busy === "go" && <Loader2 className="size-[15px] animate-spin" />}{label}
              </button>
            </div>
          </div>
        )}
      </TradeShell>
    );
  }

  if (done) {
    const url = lastTxUrl();
    return wrap(
      <div className="flex flex-col items-center gap-[10px] py-[18px] text-center">
        <CheckCircle2 className="size-[44px] text-[#0fb38a]" />
        <p className="text-[18px] font-semibold">{done}</p>
        {url && <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-[5px] text-[13px] font-semibold text-[#69728a] hover:text-[#1c2533]">View transaction<ExternalLink className="size-[13px]" /></a>}
        <button type="button" onClick={() => (inline ? setDone(null) : onClose())} className="mt-[6px] h-[44px] w-full rounded-full bg-[#8b3efe] text-[14px] font-semibold text-white hover:bg-[#7c2ff0]">Done</button>
      </div>,
    );
  }

  return wrap(
    <div className="space-y-[12px] text-[13px]">
      {!inline && (req.subject || req.claim) && (
        <div className="flex items-center gap-[10px]">
          {req.subject && <Avatar image={req.subject.image} name={req.subject.name || req.subject.person || "?"} seed={req.subject.person ?? req.subject.projectId ?? ""} size={32} square={!req.subject.person} />}
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold">{req.subject?.person ? displayName(req.subject.person, req.subject.name) : req.subject?.name}</p>
            {req.claim && <p className="truncate text-[12px] text-[#69728a]">“{req.claim}”</p>}
          </div>
        </div>
      )}

      {twoSided && (
        <div className="grid grid-cols-2 gap-[6px]">
          {(["for", "against"] as const).map((s) => {
            const on = side === s, up = s === "for";
            return (
              <button key={s} type="button" onClick={() => setSide(s)}
                className={`h-[38px] rounded-[8px] border-[0.833px] text-[13px] font-semibold transition ${on ? (up ? "border-[#8b3efe] bg-[#f1ebff] text-[#6e2bd8]" : "border-[#e4545b] bg-[#fdecee] text-[#b42335]") : "border-[#e6e2ef] bg-white text-[#69728a] hover:text-[#1c2533]"}`}>
                {up ? "Support" : "Oppose"}
              </button>
            );
          })}
        </div>
      )}

      {!sponsor && (
        <div className="flex rounded-full border-[0.833px] border-[#e6e2ef] p-[3px]">
          {(["buy", "sell"] as const).map((m) => (
            <button key={m} type="button" disabled={m === "sell" && !canSell} onClick={() => setMode(m)}
              className={`h-[30px] flex-1 rounded-full text-[13px] font-semibold capitalize transition disabled:opacity-40 ${mode === m ? "bg-[#8b3efe] text-white" : "text-[#69728a] hover:text-[#1c2533]"}`}>{m}</button>
          ))}
        </div>
      )}

      {!sponsor && (
        <div className="flex items-center justify-between border-t-[0.833px] border-[#efecf4] pt-[12px]">
          <div>
            <p className="text-[12px] font-bold text-[#1c2533]">Exponential Curve</p>
            <p className="text-[11px] text-[#69728a]">High Risk, High Reward</p>
          </div>
          <div className="flex items-center gap-[6px]">
            <button type="button" role="switch" aria-checked={curve === 2} aria-label="Exponential curve" onClick={() => setCurve(curve === 2 ? 1 : 2)}
              className={`relative h-[22px] w-[38px] rounded-full transition ${curve === 2 ? "bg-[#8b3efe]" : "bg-[#dcd8e6]"}`}>
              <span className={`absolute top-[3px] size-[16px] rounded-full bg-white shadow transition-all ${curve === 2 ? "left-[19px]" : "left-[3px]"}`} />
            </button>
            <span title="Linear keeps the share price stable. Exponential raises it as more people buy, so early buyers gain more and risk more."><Info className="size-[14px] text-[#69728a]" /></span>
          </div>
        </div>
      )}

      {mode === "buy" ? (
        <div>
          <div className="mb-[6px] flex items-center justify-between text-[12px]">
            <span className="text-[#69728a]">Amount</span>
            <button type="button" onClick={() => balance && setAmount(String(Math.max(0, balance - (quote?.gas ?? 0) * 2).toFixed(4)))} className="flex items-center gap-[5px] text-[#1c2533] hover:text-[#8b3efe]"><Wallet className="size-[13px]" />{balance == null ? "…" : `${trustAmount(balance)} ${sym}`}</button>
          </div>
          <div className={`flex h-[40px] items-center pl-[14px] pr-[6px] focus-within:border-[#8b3efe] ${box}`}>
            <input autoFocus value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder={min ? String(min) : "0.0"} inputMode="decimal" aria-label={`Amount in ${sym}`}
              className="min-w-0 flex-1 border-0 bg-transparent text-[14px] font-semibold tabular-nums text-[#1c2533] outline-none placeholder:font-normal placeholder:text-[#98a0b4]" />
            {min > 0 && <button type="button" onClick={() => setAmount(String(min))} className="rounded-[6px] bg-[#f4f2f9] px-[8px] py-[4px] text-[11px] font-semibold text-[#3d485c] hover:bg-[#ebe7f5]">Min</button>}
          </div>
        </div>
      ) : (
        <div>
          <div className="mb-[6px] flex items-center justify-between text-[12px]">
            <span className="text-[#69728a]">Amount</span>
            <span className="text-[#1c2533]">{trustAmount(position)} {sym}</span>
          </div>
          <div className={`grid h-[40px] grid-cols-4 gap-[4px] p-[4px] ${box}`}>
            {[0.25, 0.5, 0.75, 1].map((p) => (
              <button key={p} type="button" onClick={() => setPart(p)} className={`rounded-[6px] text-[12px] font-semibold transition ${part === p ? "bg-[#f1ebff] text-[#6e2bd8]" : "text-[#69728a] hover:text-[#1c2533]"}`}>{p === 1 ? "Max" : `${p * 100}%`}</button>
            ))}
          </div>
        </div>
      )}

      {!sponsor && (
        <div className={`flex h-[40px] items-center justify-between px-[12px] text-[12px] ${box}`}>
          <span className="text-[#69728a]">You receive</span>
          <span className="font-semibold tabular-nums text-[#1c2533]">{mode === "buy" ? (quote?.buy && amt > 0 ? `${quote.buy.shares.toFixed(4)} shares` : "–") : quote?.sell ? `${trustAmount(quote.sell.assets)} ${sym}` : "–"}</span>
        </div>
      )}

      {(amt > 0 || mode === "sell") && quote && (
        <div className="space-y-[3px] px-[2px] text-[11px] text-[#69728a]">
          <p className="flex justify-between"><span>Share price</span><span className="tabular-nums">{quote.price.toFixed(4)} {sym}</span></p>
          {!quote.exists && <p className="flex justify-between"><span>Creates this on Intuition</span><span className="tabular-nums">{trustAmount(quote.createCost)} {sym}</span></p>}
          <p className="flex justify-between"><span>Fees</span><span className="tabular-nums">{mode === "buy" ? (quote.buy ? `${trustAmount(quote.buy.fees)} ${sym}` : "–") : quote.sell ? `${trustAmount(quote.sell.fees)} ${sym}` : "–"}</span></p>
          <p className="flex justify-between"><span>Estimated gas</span><span className="tabular-nums">{trustAmount(quote.gas)} {sym}</span></p>
          {mode === "buy" && <p className="flex justify-between font-semibold text-[#1c2533]"><span>Total</span><span className="tabular-nums">{trustAmount(total)} {sym}</span></p>}
        </div>
      )}

      <button type="button" disabled={!ready || busy === "go"} onClick={() => void submit()}
        className={`flex h-[44px] w-full items-center justify-center gap-[8px] rounded-full text-[14px] font-semibold transition ${ready ? "bg-[#8b3efe] text-white hover:bg-[#7c2ff0]" : "bg-[#f1eff6] text-[#98a0b4]"}`}>
        {busy === "go" && <Loader2 className="size-[15px] animate-spin" />}{label}
      </button>

      {(mine.length > 0 || heldShares > 0n) && (
        <div className="flex items-center justify-between rounded-[10px] bg-[#f7f5fc] px-[12px] py-[9px] text-[12px]">
          <span className="font-semibold text-[#1c2533]">Your Position</span>
          <span className="flex items-center gap-[8px] tabular-nums">
            <b>{trustAmount(position)} {sym}</b>
            <span className={`font-semibold ${pnlTone(pnl)}`}>{signed(pnl, 3)} ({signed(deposited ? (pnl / deposited) * 100 : 0, 1)}%)</span>
          </span>
        </div>
      )}
    </div>,
  );
}

function TradeShell({ title, onClose, children, head }: { title: string; onClose: () => void; children: React.ReactNode; head?: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[310] flex items-center justify-center bg-[rgba(16,14,27,0.45)] p-4" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}
        className={`max-h-[92vh] w-full overflow-y-auto border-[0.833px] border-[#e6e2ef] bg-white text-[#1c2533] shadow-[0_24px_50px_-12px_rgba(28,37,51,0.35)] ${head ? "max-w-[560px] rounded-[24px] p-[24px]" : "max-w-[380px] rounded-[16px] p-[14px]"}`}>
        <div className="mb-[12px] flex items-start justify-between gap-[12px]">
          {head ?? <h2 className="text-[15px] font-bold">{title}</h2>}
          <button type="button" onClick={onClose} aria-label="Close" className="flex size-[28px] items-center justify-center rounded-full text-[#69728a] hover:bg-[#f4f2f9] hover:text-[#1c2533]"><X className="size-[15px]" /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
