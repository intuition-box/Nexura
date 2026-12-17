"use client";

import { graphChain, graphMultivault, graphSymbol } from "@/lib/socialGraph/network";
import { useState } from "react";
import { stakeClaim, withdraw } from "@/lib/socialGraph/actions";
import { getOpinion } from "@/lib/socialGraph/graph";
import { useGraph } from "./context";
import { PnlChip, useMyPnl, useStake } from "./stake";
import { PositionsTable } from "./lists";
import { FundsNote, PersonName, useFunds } from "./parts";
import { Avatar, CARD, Chip, GhostButton, INPUT, Loading, Notice, PrimaryButton, SectionTitle, ago, displayName, trustAmount, useAction, useLoad } from "./kit";

export default function OpinionPanel({ id }: { id: string }) {
  const g = useGraph();
  const stake = useStake();
  const op = useLoad(() => getOpinion(id), [id]);
  const mine = useMyPnl(op.data?.tripleId, op.data?.counterId);
  const [tableKey, setTableKey] = useState(0);
  const reload = () => { void op.reload(); setTableKey((k) => k + 1); };

  if (op.loading && !op.data) return <Loading />;
  if (!op.data) return <div className="p-[24px]"><Notice tone="warn">{op.error ?? "This opinion isn't on the graph."}</Notice></div>;
  const o = op.data;
  const total = o.forStaked + o.againstStaked;
  const pct = total > 0 ? Math.round((o.forStaked / total) * 100) : 100;
  const mineFor = !!g.me && o.supporters.some((b) => b.account === g.me);
  const mineAgainst = !!g.me && o.opposers.some((b) => b.account === g.me);
  const aboutName = o.about.person ? (o.about.person === g.me ? "You" : displayName(o.about.person, o.about.name)) : o.about.name;

  return (
    <div className="space-y-[14px] p-[20px] pt-[24px]">
      <div className={`${CARD} !rounded-[28px] space-y-[14px] p-[18px]`}>
        <p className="font-['Geist_Mono','ui-monospace',monospace] text-[10.5px] font-medium uppercase tracking-[0.12em] text-[#98a0b4]">Opinion</p>
        <div className="flex flex-wrap items-center gap-[8px] pr-[36px] text-[18px]">
          <Chip onClick={() => (o.about.person ? g.openPerson(o.about.person) : g.openProject(o.about.projectId!))}>
            <Avatar image={o.about.image} name={aboutName} seed={o.about.person ?? o.about.projectId ?? ""} size={22} square={!o.about.person} />{aboutName}
          </Chip>
          <span className="text-[14px] text-[#69728a]">is</span>
          <Chip>{o.text}</Chip>
        </div>
        <p className="text-[12px] text-[#98a0b4]">Shared by <PersonName address={o.by} label={o.byLabel} className="!font-medium !text-[#69728a]" /> · {ago(o.at)}</p>

        <div>
          <div className="mb-[6px] flex justify-between text-[12px]">
            <span className="font-semibold text-[#0b8a6a]">{o.supporters.length} agree · {trustAmount(o.forStaked)} TRUST</span>
            <span className="font-semibold text-[#c2414a]">{o.opposers.length} disagree · {trustAmount(o.againstStaked)} TRUST</span>
          </div>
          <div className="h-[8px] overflow-hidden rounded-full bg-[rgba(228,84,91,0.25)]"><div className="h-full rounded-full bg-[#0fb38a]" style={{ width: `${pct}%` }} /></div>
        </div>

        <div className="flex flex-wrap items-center gap-[8px]">
          <PrimaryButton onClick={() => (g.me ? stake.opinion({ ...o, about: o.about }, "for", reload) : g.connect())}>Support</PrimaryButton>
          <GhostButton danger onClick={() => (g.me ? stake.opinion({ ...o, about: o.about }, "against", reload) : g.connect())}>Oppose</GhostButton>
          {(mineFor || mineAgainst) && <GhostButton onClick={() => stake.opinion({ ...o, about: o.about }, mineFor ? "for" : "against", reload, "sell")}>Sell</GhostButton>}
          {mine.length > 0 && <PnlChip positions={mine} />}
        </div>
      </div>

      <div className={`${CARD} !rounded-[28px] p-[16px]`}>
        <SectionTitle>Positions on this opinion</SectionTitle>
        <PositionsTable key={tableKey} tripleId={o.tripleId} counterId={o.counterId} />
      </div>
    </div>
  );
}
