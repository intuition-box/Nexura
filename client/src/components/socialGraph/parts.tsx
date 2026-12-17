"use client";

import { graphChain, graphMultivault, graphSymbol } from "@/lib/socialGraph/network";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Hex } from "viem";
import { makeClaim, quoteClaim, type Quote } from "@/lib/socialGraph/actions";
import { SUGGESTED_CLAIMS } from "@/lib/socialGraph/config";
import { hostOf, vouchersFor, type Backer, type Claim, type Contribution, type Project, type Voucher } from "@/lib/socialGraph/graph";
import { useGraph } from "./context";
import {
  Avatar, AvatarStack, CheckMark, compactNum, GhostButton, INPUT, Modal, PrimaryButton, ScoreChip, TILE, TrustChip, identicon, useLoad,
  campaignReward, displayName, trustAmount, useAction, type CampaignSummary, type Score,
} from "./kit";

export function PersonName({ address, label, className = "" }: { address: string; label?: string; className?: string }) {
  const { openPerson, me } = useGraph();
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); openPerson(address); }} className={`font-semibold text-[#1c2533] hover:text-[#1c2533] ${className}`}>
      {address === me ? "You" : displayName(address, label)}
    </button>
  );
}

export function ProjectName({ id, name }: { id: string; name: string }) {
  const { openProject } = useGraph();
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); openProject(id); }} className="font-semibold text-[#1c2533] hover:text-[#1c2533]">
      {name}
    </button>
  );
}

export const TrustedBadge = () => <span className="rounded-[40px] bg-[#f1f2f6] px-[7px] py-[1px] text-[10px] font-semibold text-[#3d485c]">Trusted</span>;
export const VerifiedBadge = () => <span className="rounded-[40px] bg-[#f1f2f6] px-[7px] py-[1px] text-[10px] font-semibold text-[#3d485c]" title="Has contributions on Nexura, written to the graph by Nexura">Nexura member</span>;

export function Balance({ className = "" }: { className?: string }) {
  const { balance, me } = useGraph();
  if (!me) return null;
  return <span title={`Wallet ${me}`} className={`whitespace-nowrap text-[12px] text-[#69728a] ${className}`}>Balance <b className="text-[#1c2533]">{balance ? trustAmount(balance.amount) : "…"}</b> {balance?.symbol ?? graphSymbol()}</span>;
}

export const CuratorBadge = () => <span className="rounded-[40px] bg-[#f1f2f6] px-[7px] py-[1px] text-[10px] font-semibold text-[#3d485c]" title="Listed a project that runs a Nexura campaign">Curator</span>;
export const AmbassadorBadge = () => <span className="rounded-[40px] bg-[#f1f2f6] px-[7px] py-[1px] text-[10px] font-semibold text-[#3d485c]" title="Brought new people to Nexura">Ambassador</span>;

export function contributionText(c: Contribution, campaigns: Map<string, CampaignSummary>) {
  const camp = campaigns.get(c.campaignId);
  const title = camp?.title ?? "a campaign";
  return c.kind === "joined" ? `Joined ${title}` : `Finished ${title}`;
}

export function RecommendedBy({ project }: { project: Project }) {
  const { circle, me } = useGraph();
  const rank = (b: Backer) => (b.account === me ? 3 : circle.has(b.account) ? 2 : b.label ? 1 : 0);
  const backers = [...project.recommenders].sort((a, b) => rank(b) - rank(a) || b.staked - a.staked);
  if (!backers.length) return <span className="text-[12px] text-[#98a0b4]">No recommendations yet</span>;
  const trusted = backers.filter((b) => circle.has(b.account)).length;
  const first = backers[0]!;
  const others = backers.length - 1;
  return (
    <div className="flex min-w-0 items-center gap-[8px]">
      <AvatarStack people={backers} max={3} size={22} />
      <span className="min-w-0 truncate text-[12px] text-[#69728a]">
        <span className="font-semibold text-[#3d485c]">{first.account === me ? "You" : displayName(first.account, first.label)}</span>
        {others > 0 && ` +${others}`}
        {trusted > 0 && <span className="text-[#3d485c]"> · {trusted} you trust</span>}
      </span>
    </div>
  );
}


export function ProjectCard({ project: p }: { project: Project }) {
  const { openProject, campaigns } = useGraph();
  const live = p.campaignIds.map((id) => campaigns.get(id)).filter((c): c is CampaignSummary => !!c && c.status !== "Ended");
  const reward = live[0] ? campaignReward(live[0]) : "";
  return (
    <button type="button" onClick={() => openProject(p.id)} className={`${TILE} group flex h-full flex-col overflow-hidden text-left transition hover:border-[rgba(28,37,51,0.2)] hover:shadow-[0_10px_24px_rgba(28,37,51,0.07)]`}>
      <div className="relative h-[64px] shrink-0" style={{ background: `linear-gradient(120deg, ${identicon(p.id).from}, ${identicon(p.id).to})` }}>
        <div className="absolute inset-0 opacity-25 [background-image:radial-gradient(rgba(255,255,255,0.9)_1px,transparent_1px)] [background-size:12px_12px]" />
        <span className="absolute right-[10px] top-[10px]"><TrustChip value={p.staked} /></span>
      </div>
      <div className="flex flex-1 flex-col px-[16px] pb-[16px]">
      <span className="-mt-[24px] self-start rounded-[14px] bg-white p-[3px] shadow-[0_4px_12px_rgba(28,37,51,0.12)]"><Avatar image={p.image} name={p.name} seed={p.id} size={44} square /></span>
      <div className="mt-[8px] min-w-0">
        <div className="flex items-center gap-[5px]"><h3 className="truncate text-[15px] font-semibold leading-[20px]">{p.name}</h3>{p.checked && <CheckMark className="size-[15px] shrink-0" />}</div>
        <p className="truncate text-[12px] text-[#98a0b4]">{hostOf(p.url) || "No website"}</p>
      </div>
      <p className="mt-[10px] line-clamp-2 min-h-[36px] text-[13px] leading-[18px] text-[#3d485c]">{p.description || "No description yet."}</p>
      <div className="mt-[10px] flex flex-wrap gap-[5px]">
        {reward && <span className="inline-flex items-center gap-[4px] rounded-full bg-[#8b3efe] px-[8px] py-[2px] text-[11px] font-semibold text-white">Campaign · {reward}</span>}
        <span className="rounded-full bg-[#f1f2f6] px-[8px] py-[2px] text-[11px] font-medium text-[#69728a]">Listed by {displayName(p.curator, p.curatorLabel)}</span>
      </div>
      <div className="mt-auto flex items-center justify-between gap-[8px] border-t-[0.833px] border-[rgba(28,37,51,0.07)] pt-[12px]">
        <RecommendedBy project={p} />
        <span className="shrink-0 text-[11px] text-[#98a0b4]"><b className="text-[13px] font-semibold tabular-nums text-[#1c2533]">{p.recommenders.length}</b> recommend</span>
      </div>
      </div>
    </button>
  );
}

export function PersonRow({ address, label, image, score, right, sub }: { address: string; label?: string; image?: string; score?: Score | null; right?: ReactNode; sub?: ReactNode }) {
  const { openPerson, circle, me } = useGraph();
  return (
    <div className="flex items-center gap-[10px] rounded-[18px] px-[8px] py-[6px] hover:bg-[#f7f4fe]">
      <button type="button" onClick={() => openPerson(address)} className="flex min-w-0 flex-1 items-center gap-[10px] text-left">
        <Avatar image={image} name={label || address} seed={address} size={34} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-[5px]">
            <span className="truncate text-[14px] font-semibold text-[#1c2533]">{address === me ? "You" : displayName(address, label)}</span>
            {circle.has(address) && <TrustedBadge />}
            <ScoreChip score={score} />
          </div>
          {sub && <div className="truncate text-[12px] text-[#69728a]">{sub}</div>}
        </div>
      </button>
      {right}
    </div>
  );
}

export function AddOpinionButton({ person, label, onDone, primary }: { person: string; label?: string; onDone?: () => void; primary?: boolean }) {
  const { me, connect } = useGraph();
  const [open, setOpen] = useState(false);
  if (person === me) return null;
  const Btn = primary === false ? GhostButton : PrimaryButton;
  return (
    <>
      <Btn small onClick={(e) => { e.stopPropagation(); if (!me) connect(); else setOpen(true); }}>Add opinion</Btn>
      {open && (
        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <Modal title={`Your opinion about ${displayName(person, label)}`} onClose={() => setOpen(false)}>
            <ShareOpinion kind="person" subject={{ person }} name={displayName(person, label)} existing={[]} onDone={() => { setOpen(false); onDone?.(); }} />
          </Modal>
        </span>
      )}
    </>
  );
}

export function useFunds(amount: string) {
  const { balance } = useGraph();
  const n = Number(amount);
  const over = !!balance && Number.isFinite(n) && n > 0 && n > balance.amount;
  return { over, balance };
}

export function FundsNote({ amount, cost }: { amount?: string; cost?: number | null }) {
  const { balance, me } = useGraph();
  if (!me) return null;
  const sym = graphSymbol();
  const typed = Number(amount);
  const need = Math.max(cost ?? 0, Number.isFinite(typed) && typed > 0 ? typed : 0);
  const short = !!balance && need > balance.amount;
  return (
    <p className={`text-[12px] ${short ? "font-semibold text-[#c2414a]" : "text-[#69728a]"}`}>
      {short ? `Not enough ${sym}: this needs about ${trustAmount(need)} ${sym} and you have ${trustAmount(balance!.amount)} ${sym}.`
        : <>{cost != null && cost > 0 ? <>Costs about <b className="text-[#1c2533]">{trustAmount(cost)} {sym}</b> plus gas · </> : null}Balance <b className="text-[#1c2533]">{balance ? trustAmount(balance.amount) : "…"}</b> {sym}</>}
    </p>
  );
}

export function ShareOpinion({ subject, existing, kind, onDone, name }: { subject: { project?: Hex; person?: string }; existing: Claim[]; kind: "person" | "project"; onDone: () => void; name?: string }) {
  const { me, connect, balance } = useGraph();
  const { busy, run } = useAction();
  const [text, setText] = useState("");
  const [amount, setAmount] = useState("");
  const [group, setGroup] = useState(0);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const input = useRef<HTMLInputElement>(null);
  const taken = new Set(existing.map((c) => c.text.toLowerCase()));
  const groups = SUGGESTED_CLAIMS[kind];
  const g = groups[group] ?? groups[0]!;
  const clean = text.trim().replace(/\s+/g, " ");
  const unfinished = /(\bof|\bfor|\bby|\bto|\bon|\bat|\bin|\bwith|…)$/i.test(clean);
  const ready = clean.length >= 2 && !unfinished;
  const sym = graphSymbol();
  useEffect(() => {
    setQuote(null);
    if (!ready || step !== 2) return;
    let live = true;
    const t = setTimeout(() => { quoteClaim(subject, clean, amount).then((q) => { if (live) setQuote(q); }).catch(() => {}); }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [clean, amount, subject.person, subject.project, ready, step]);
  const short = !!balance && !!quote && quote.total > balance.amount;
  const pick = (x: string) => {
    const fill = x.endsWith("…");
    setText(fill ? x.replace(/\s*…$/, " ") : x);
    if (fill) setTimeout(() => { input.current?.focus(); const l = input.current?.value.length ?? 0; input.current?.setSelectionRange(l, l); }, 0);
  };
  const share = async () => {
    if (!me) { connect(); return; }
    if (await run("claim", () => makeClaim(subject, clean, amount), "Opinion shared", onDone)) { setText(""); setAmount(""); setStep(1); }
  };
  const row = (k: string, v: ReactNode, strong = false) => (
    <div className="flex items-center justify-between gap-[10px] text-[12px]"><span className="text-[#69728a]">{k}</span><span className={strong ? "font-semibold text-[#1c2533]" : "text-[#3d485c]"}>{v}</span></div>
  );
  const amt = (n?: number) => (n == null ? "…" : `${trustAmount(n)} ${sym}`);

  if (step === 2) return (
    <div className={`${TILE} space-y-[12px] p-[14px]`}>
      <p className="text-[14px] leading-[20px] text-[#1c2533]"><span className="text-[#69728a]">{name ? `${name} is` : "Is"}</span> <b>{clean}</b></p>
      <input autoFocus className={`${INPUT} !h-[38px] !bg-white !text-[13px] ${short ? "!border-[#e4545b]" : ""}`} value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
        placeholder={quote ? `Stake (min ${trustAmount(quote.minStake)} ${sym})` : `Stake ${sym}`} inputMode="decimal" aria-label={`${sym} to stake`} />
      <div className="space-y-[3px] text-[12px]">
        {quote ? <>
          {row("Create this opinion", amt(quote.create))}
          {row("Your stake", amt(quote.stake))}
          {row("Estimated gas", amt(quote.gas))}
          {row("Total", amt(quote.total), true)}
        </> : <p className="text-[#98a0b4]">Working out the cost…</p>}
        {row("Your balance", balance ? `${trustAmount(balance.amount)} ${balance.symbol}` : "…", true)}
      </div>
      {short && <p className="text-[12px] font-semibold text-[#c2414a]">Not enough {sym}. Top up your wallet or lower the stake.</p>}
      <div className="flex gap-[8px]">
        <GhostButton small onClick={() => setStep(1)}>Back</GhostButton>
        <PrimaryButton small className="flex-1" busy={busy === "claim"} disabled={short || !quote} onClick={share}>Share opinion</PrimaryButton>
      </div>
    </div>
  );

  return (
    <div className={`${TILE} space-y-[10px] p-[14px]`}>
      <div className="-mx-[2px] flex gap-[4px] overflow-x-auto pb-[2px]">
        {groups.map((x, i) => (
          <button key={x.label} type="button" onClick={() => setGroup(i)}
            className={`shrink-0 rounded-[40px] px-[10px] py-[3px] text-[12px] font-semibold ${i === group ? (x.tone === "bad" ? "bg-[rgba(228,84,91,0.12)] text-[#c2414a]" : "bg-[rgba(138,63,252,0.1)] text-[#6e2bd8]") : "text-[#69728a] hover:text-[#1c2533]"}`}>{x.label}</button>
        ))}
      </div>
      <div className="flex flex-wrap gap-[5px]">
        {g.items.filter((x) => !taken.has(x)).map((x) => (
          <button key={x} type="button" onClick={() => pick(x)}
            className={`rounded-[10px] border-[0.833px] px-[8px] py-[3px] text-[12px] transition ${clean === x ? "border-[#8a3ffc] bg-[rgba(138,63,252,0.1)] text-[#6e2bd8]" : g.tone === "bad" ? "border-[rgba(228,84,91,0.3)] text-[#c2414a] hover:border-[#e4545b]" : "border-[rgba(28,37,51,0.15)] text-[#3d485c] hover:border-[rgba(28,37,51,0.4)]"}`}>
            {x}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-[8px] rounded-[12px] border-[0.833px] border-[rgba(28,37,51,0.15)] bg-[#f4f1fc] px-[12px] focus-within:border-[#8a3ffc]">
        <span className="shrink-0 text-[13px] font-semibold text-[#69728a]">{name ? `${name} is` : "Is"}</span>
        <input ref={input} className="h-[40px] min-w-0 flex-1 bg-transparent text-[14px] text-[#1c2533] outline-none placeholder:text-[#98a0b4]" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && ready && me) setStep(2); }} placeholder="or write your own" maxLength={80} aria-label="Your opinion" />
        <span className="shrink-0 text-[11px] text-[#98a0b4]">{clean.length}/80</span>
      </div>
      {unfinished && <p className="text-[12px] text-[#69728a]">Finish the sentence: of what, for whom?</p>}
      <div className="flex items-center justify-between gap-[8px]">
        <span className="text-[12px] text-[#69728a]">{balance ? <>Balance <b className="text-[#1c2533]">{trustAmount(balance.amount)}</b> {balance.symbol}</> : null}</span>
        <PrimaryButton small disabled={!ready} onClick={() => (me ? setStep(2) : connect())}>{me ? "Next" : "Connect wallet"}</PrimaryButton>
      </div>
    </div>
  );
}

const WARNING = /scam|\brug\b|\bbot\b|sybil|malicious|fraud|fake|spam|farm|impersonat|unreliable|abandoned|unaudited|anonymous team|hack|drain|phish/i;
export const isWarning = (text: string) => WARNING.test(text);

export function useVouchers(addresses: string[]) {
  const key = [...new Set(addresses)].sort().join(",");
  const v = useLoad(() => vouchersFor(key ? key.split(",") : []), [key]);
  return (address: string) => v.data?.get(address);
}

export function VouchLine({ vouchers, fallback, count }: { vouchers?: Voucher[]; fallback?: ReactNode; count?: number }) {
  const { circle, me } = useGraph();
  if (!vouchers?.length) return <>{fallback}</>;
  const rank = (x: Voucher) => (x.address === me ? 3 : circle.has(x.address) ? 2 : x.label ? 1 : 0);
  const [top] = [...vouchers].sort((a, b) => rank(b) - rank(a));
  const name = top!.address === me ? "you" : displayName(top!.address, top!.label);
  return <>Trusted by <span className="font-medium text-[#3d485c]">{name}</span>{(() => { const rest = (count ?? vouchers.length) - 1; return rest > 0 ? ` +${rest < 1000 ? rest.toLocaleString() : compactNum(rest)}` : ""; })()}</>;
}

export function TrustsYouBadge({ address }: { address: string }) {
  const { myTrust, circle, me } = useGraph();
  if (!me || address === me || !myTrust?.trustedBy.some((p) => p.address === address)) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-[4px] rounded-[40px] bg-[#f1f2f6] px-[7px] py-[1px] text-[10px] font-semibold text-[#3d485c]">
      <span className="size-[5px] rounded-full bg-[#8b3efe]" />{circle.has(address) ? "Mutual" : "Trusts you"}
    </span>
  );
}
