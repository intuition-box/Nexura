import { graphChain, graphMultivault, graphSymbol } from "@/lib/socialGraph/network";
import { MultiVaultAbi } from "@0xintuition/protocol";
import { calculateCounterTripleId, calculateTripleId } from "@0xintuition/sdk";
import { getConnectorClient } from "@wagmi/core";
import { createPublicClient, createWalletClient, custom, formatEther, getAddress, http, parseEther, type Address, type Hex } from "viem";
import { toast } from "@/hooks/use-toast";
import { getActiveWagmiConfig } from "@/lib/wagmiConfig";
import { apiRequestV2 } from "@/lib/queryClient";
import { ATOM, CAMPAIGN_LABEL, CHECKED_LABEL, CLAIM_LABEL, INFO_FIELDS, SPONSORS_LABEL, TAG_LABEL, accountAtom, campaignObject, idOf, invitedLabel, textAtom, type InfoKey } from "./config";

let curveNow = 1n;
export type Curve = 1 | 2;
export async function withCurve<T>(curve: Curve, fn: () => Promise<T>): Promise<T> {
  const prev = curveNow;
  curveNow = BigInt(curve);
  try { return await fn(); } finally { curveNow = prev; }
}
let lastHash: string | null = null;
export const lastTxUrl = () => (lastHash ? `${graphChain().blockExplorers?.default.url ?? ""}/tx/${lastHash}` : null);
export const clearLastTx = () => { lastHash = null; };

export const graphPublicClient = () => {
  const chain = graphChain();
  return createPublicClient({ chain, transport: http(chain.rpcUrls.default.http[0]) });
};

async function connectedProvider(): Promise<any> {
  try {
    const client = await getConnectorClient(getActiveWagmiConfig());
    if (client?.transport) return { request: (args: any) => client.request(args) };
  } catch {}
  const injected = (window as any).ethereum;
  if (!injected) throw new Error("Connect a wallet first");
  return injected;
}

const readOnly = () => {
  const publicClient = graphPublicClient();
  const address = graphMultivault();
  return <T,>(functionName: string, args: unknown[] = []) =>
    publicClient.readContract({ address, abi: MultiVaultAbi, functionName, args } as any) as Promise<T>;
};
type Read = ReturnType<typeof readOnly>;

async function session() {
  const provider = await connectedProvider();
  const [current] = await provider.request({ method: "eth_requestAccounts" });
  if (!current) throw new Error("Connect a wallet first");
  const chain = graphChain();
  const walletClient = createWalletClient({ chain, account: getAddress(current), transport: custom(provider) });
  const onChain = await walletClient.getChainId().catch(() => null);
  if (onChain !== chain.id) {
    toast({ title: `Switch your wallet to ${chain.name}` });
    await walletClient.switchChain({ id: chain.id }).catch(async () => {
      await walletClient.addChain({ chain });
      await walletClient.switchChain({ id: chain.id });
    });
  }
  const publicClient = graphPublicClient();
  const address = graphMultivault();
  const account = getAddress(walletClient.account!.address);
  const read = readOnly();
  const write = async (functionName: string, args: unknown[], value: bigint) => {
    const { request } = await publicClient.simulateContract({ address, abi: MultiVaultAbi, functionName, args, value, account } as any);
    toast({ title: "Confirm in your wallet" });
    const hash = await walletClient.writeContract(request as any);
    lastHash = hash;
    toast({ title: "Confirming on Intuition…" });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error("The transaction failed on-chain");
    return hash;
  };
  return { publicClient, walletClient, account, read, write };
}
type Session = Awaited<ReturnType<typeof session>>;
type Claim = [Hex, Hex, Hex];

const fmtTrust = (wei: bigint) => { const n = Number(formatEther(wei)); return n >= 1 ? n.toFixed(2) : n >= 0.0001 ? n.toPrecision(2) : n > 0 ? "<0.0001" : "0"; };

async function stakeAmount(read: Read, stake?: bigint) {
  const { minDeposit } = await read<{ minDeposit: bigint }>("getGeneralConfig");
  return stake && stake > minDeposit ? stake : minDeposit;
}

async function plan(read: Read, datas: Hex[], claims: Claim[], stake?: bigint) {
  const unique = [...new Set(datas)];
  const ids = claims.map(([x, y, z]) => calculateTripleId(x, y, z) as Hex);
  const [atomCost, tripleCost, amount, atomsExist, triplesExist] = await Promise.all([
    unique.length ? read<bigint>("getAtomCost") : Promise.resolve(0n),
    claims.length ? read<bigint>("getTripleCost") : Promise.resolve(0n),
    claims.length ? stakeAmount(read, stake) : Promise.resolve(0n),
    Promise.all(unique.map((d) => read<boolean>("isTermCreated", [idOf(d)]))),
    Promise.all(ids.map((id) => read<boolean>("isTermCreated", [id]))),
  ]);
  const missing = unique.filter((_, i) => !atomsExist[i]);
  const fresh = claims.filter((_, i) => !triplesExist[i]);
  const old = ids.filter((_, i) => triplesExist[i]);
  const curve = curveNow;
  const linear = curve === 1n;
  const deposits = linear ? old : ids;
  const cost = atomCost * BigInt(missing.length) + (tripleCost + (linear ? amount : 0n)) * BigInt(fresh.length) + amount * BigInt(deposits.length);
  const run = async (s: Session) => {
    if (missing.length) await s.write("createAtoms", [missing, missing.map(() => atomCost)], atomCost * BigInt(missing.length));
    if (fresh.length) {
      const each = tripleCost + (linear ? amount : 0n);
      await s.write("createTriples", [fresh.map((c) => c[0]), fresh.map((c) => c[1]), fresh.map((c) => c[2]), fresh.map(() => each)], each * BigInt(fresh.length));
    }
    if (deposits.length && amount > 0n) await s.write("depositBatch", [s.account, deposits, deposits.map(() => curve), deposits.map(() => amount), deposits.map(() => 0n)], amount * BigInt(deposits.length));
    return ids;
  };
  const stakeTotal = amount * BigInt(fresh.length + old.length);
  return { cost, ids, run, txs: { atoms: missing.length, triples: fresh.length, deposits: old.length, stake: stakeTotal } };
}

async function afford(s: Session, needed: bigint) {
  const balance = await s.publicClient.getBalance({ address: s.account });
  if (balance < needed) {
    const sym = graphSymbol();
    throw Object.assign(new Error(`This needs ${fmtTrust(needed)} ${sym} plus a little gas, and you have ${fmtTrust(balance)} ${sym}.`), { title: `Not enough ${sym}` });
  }
}

async function execute(datas: Hex[], claims: (s: Session) => Claim[], stake?: bigint, extra = 0n) {
  const s = await session();
  const p = await plan(s.read, datas, claims(s), stake);
  await afford(s, p.cost + extra);
  return { s, ids: await p.run(s) };
}

const toWei = (trust?: string) => {
  const n = Number(trust);
  return Number.isFinite(n) && n > 0 ? parseEther(String(n) as `${number}`) : undefined;
};

export type ProjectInput = { name: string; website: string; description?: string; image?: string; info: Partial<Record<InfoKey, string[]>> };

const infoClaims = (projectId: Hex, info: ProjectInput["info"]) => {
  const datas: Hex[] = [];
  const claims: [Hex, Hex][] = [];
  for (const f of INFO_FIELDS) {
    for (const raw of info[f.key] ?? []) {
      const v = raw.trim();
      if (!v) continue;
      datas.push(textAtom(f.predicate), textAtom(v));
      claims.push([textAtom(f.predicate), textAtom(v)]);
    }
  }
  return { datas, claims: claims.map(([p, o]) => [projectId, idOf(p), idOf(o)] as Claim) };
};

export async function listProject(input: ProjectInput, opts: { check?: boolean } = {}) {
  const { uri } = await apiRequestV2("POST", "/api/graph/pin", { name: input.name, url: input.website, description: input.description, image: input.image });
  if (typeof uri !== "string" || !uri.startsWith("ipfs://")) throw new Error("Couldn't save the project details. Try again.");
  const projectData = textAtom(uri);
  const projectId = idOf(projectData);
  const { datas, claims } = infoClaims(projectId, input.info);
  const check: Claim[] = opts.check ? [[ATOM.I, idOf(textAtom(CHECKED_LABEL)), projectId]] : [];
  await execute([projectData, textAtom(TAG_LABEL), ...datas, ...(opts.check ? [textAtom(CHECKED_LABEL)] : [])],
    () => [[projectId, ATOM.hasTag, idOf(textAtom(TAG_LABEL))], ...claims, ...check]);
  return projectId;
}

export async function addProjectInfo(projectId: Hex, info: ProjectInput["info"]) {
  const { datas, claims } = infoClaims(projectId, info);
  if (!claims.length) return;
  await execute(datas, () => claims);
}

async function deposit(term: Hex, trust?: string) {
  const s = await session();
  const amount = await stakeAmount(s.read, toWei(trust));
  await afford(s, amount);
  await s.write("deposit", [s.account, term, curveNow, 0n], amount);
}

export const backClaim = (tripleId: Hex, trust?: string) => deposit(tripleId, trust);

export async function recommendProject(projectId: Hex, trust?: string) {
  await execute([], () => [[ATOM.I, ATOM.recommends, projectId]], toWei(trust));
}

export async function trustPerson(person: string, trust?: string) {
  const s = await session();
  if (getAddress(person) === s.account) throw new Error("You can't trust yourself");
  const me = accountAtom(s.account), them = accountAtom(person);
  const p = await plan(s.read, [me, them], [[idOf(me), ATOM.trusts, idOf(them)]], toWei(trust));
  await afford(s, p.cost);
  await p.run(s);
}

const claimParts = (subject: { project?: Hex; person?: string }, text: string) => {
  const claim = text.trim().replace(/\s+/g, " ");
  if (claim.length < 2 || claim.length > 80) throw new Error("Write an opinion between 2 and 80 characters");
  const subjectData = subject.person ? accountAtom(subject.person) : null;
  if (!subjectData && !subject.project) throw new Error("Nothing to make a claim about");
  const datas = [...(subjectData ? [subjectData] : []), textAtom(CLAIM_LABEL), textAtom(claim)];
  const triple: Claim = [subjectData ? idOf(subjectData) : subject.project!, idOf(textAtom(CLAIM_LABEL)), idOf(textAtom(claim))];
  return { datas, triple };
};

export type Quote = { create: number; stake: number; gas: number; total: number; minStake: number };

export async function quoteClaim(subject: { project?: Hex; person?: string }, text: string, trust?: string): Promise<Quote> {
  const { datas, triple } = claimParts(subject, text);
  const read = readOnly();
  const [p, min, gasPrice] = await Promise.all([plan(read, datas, [triple], toWei(trust)), stakeAmount(read), graphPublicClient().getGasPrice()]);
  const stake = p.txs.stake;
  const gasUnits = BigInt(p.txs.atoms ? 180_000 + 90_000 * p.txs.atoms : 0) + BigInt(p.txs.triples ? 320_000 : 0) + BigInt(p.txs.deposits ? 160_000 : 0);
  const gas = gasPrice * gasUnits;
  const n = (w: bigint) => Number(formatEther(w));
  return { create: n(p.cost - stake), stake: n(stake), gas: n(gas), total: n(p.cost + gas), minStake: n(min) };
}

export async function makeClaim(subject: { project?: Hex; person?: string }, text: string, trust?: string) {
  const { datas, triple } = claimParts(subject, text);
  const { ids } = await execute(datas, () => [triple], toWei(trust));
  return ids[0]!;
}

export const stakeClaim = async (tripleId: Hex, side: "for" | "against", trust?: string) =>
  deposit(side === "for" ? tripleId : (calculateCounterTripleId(tripleId) as Hex), trust);

export const counterOf = (tripleId: Hex) => calculateCounterTripleId(tripleId) as Hex;

export async function withdraw(tripleId: Hex, part = 1) {
  const s = await session();
  const all = await s.read<bigint>("getShares", [s.account, tripleId, curveNow]);
  const shares = part >= 1 ? all : (all * BigInt(Math.round(part * 10000))) / 10000n;
  if (shares === 0n) return;
  await s.write("redeem", [s.account, tripleId, curveNow, shares, 0n], 0n);
}

export type MarketQuote = {
  exists: boolean; price: number; minDeposit: number; createCost: number;
  buy: { shares: number; afterFees: number; fees: number } | null;
  held: { shares: bigint; value: number }; sell: { assets: number; fees: number } | null; gas: number;
};
const n = (wei: bigint) => Number(formatEther(wei));
export async function marketQuote(term: Hex, curve: Curve, amount: string, account: string | null, sellPart = 1): Promise<MarketQuote> {
  const read = readOnly();
  const c = BigInt(curve);
  const wei = toWei(amount) ?? 0n;
  const [exists, cfg, tripleCost, gasPrice] = await Promise.all([
    read<boolean>("isTermCreated", [term]),
    read<{ minDeposit: bigint }>("getGeneralConfig"),
    read<bigint>("getTripleCost").catch(() => 0n),
    graphPublicClient().getGasPrice().catch(() => 0n),
  ]);
  const gas = n(gasPrice * 320_000n);
  if (!exists) return { exists, price: 1, minDeposit: n(cfg.minDeposit), createCost: n(tripleCost), buy: null, held: { shares: 0n, value: 0 }, sell: null, gas };
  const [priceWei, preview, shares] = await Promise.all([
    read<bigint>("currentSharePrice", [term, c]).catch(() => 10n ** 18n),
    wei > 0n ? read<[bigint, bigint]>("previewDeposit", [term, c, wei]).catch(() => null) : Promise.resolve(null),
    account ? read<bigint>("getShares", [getAddress(account), term, c]).catch(() => 0n) : Promise.resolve(0n),
  ]);
  const sellShares = sellPart >= 1 ? shares : (shares * BigInt(Math.round(sellPart * 10000))) / 10000n;
  const [value, redeem] = await Promise.all([
    shares > 0n ? read<bigint>("convertToAssets", [term, c, shares]).catch(() => 0n) : Promise.resolve(0n),
    sellShares > 0n ? read<[bigint, bigint]>("previewRedeem", [term, c, sellShares]).catch(() => null) : Promise.resolve(null),
  ]);
  const grossSell = sellShares > 0n ? await read<bigint>("convertToAssets", [term, c, sellShares]).catch(() => 0n) : 0n;
  return {
    exists, price: n(priceWei), minDeposit: n(cfg.minDeposit), createCost: 0,
    buy: preview ? { shares: n(preview[0]), afterFees: n(preview[1]), fees: Math.max(0, n(wei) - n(preview[1])) } : null,
    held: { shares, value: n(value) },
    sell: redeem ? { assets: n(redeem[0]), fees: Math.max(0, n(grossSell) - n(redeem[0])) } : null,
    gas,
  };
}

export const walletBalance = async (account: string) => n(await graphPublicClient().getBalance({ address: getAddress(account) }));

async function sendTrust(s: Session, to: Address, value: bigint) {
  toast({ title: "Confirm in your wallet" });
  const hash = await s.walletClient.sendTransaction({ account: s.account, to, value, chain: graphChain() } as any);
  const receipt = await s.publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("The payment failed on-chain");
  return hash;
}

export async function sponsorUser(user: string, capTrust: string) {
  const cap = toWei(capTrust);
  if (!cap) throw new Error(`Enter how much ${graphSymbol()} to cover`);
  const s = await session();
  const to = getAddress(user);
  if (to === s.account) throw new Error("You can't sponsor yourself");
  const me = accountAtom(s.account), them = accountAtom(to), pred = textAtom(SPONSORS_LABEL);
  const p = await plan(s.read, [me, them, pred], [[idOf(me), idOf(pred), idOf(them)]]);
  await afford(s, p.cost + cap);
  await p.run(s);
  await sendTrust(s, to, cap);
}

export async function inviteToCampaign(campaignId: string, invitee: string, amountTrust: string, limits: { min: string; max: string }) {
  const value = toWei(amountTrust);
  if (!value || value < parseEther(limits.min as `${number}`) || value > parseEther(limits.max as `${number}`)) throw new Error(`Pay between ${limits.min} and ${limits.max} ${graphSymbol()}`);
  const s = await session();
  const to = getAddress(invitee);
  if (to === s.account) throw new Error("You can't invite yourself");
  const check: any = await apiRequestV2("GET", `/api/graph/invites/check?campaign=${campaignId}&inviter=${s.account}&invitee=${to}`);
  if (!check?.ok) throw new Error(check?.reason ?? "This person can't be invited");
  const me = accountAtom(s.account), them = accountAtom(to), pred = textAtom(invitedLabel(campaignId));
  const p = await plan(s.read, [me, them, pred], [[idOf(me), idOf(pred), idOf(them)]]);
  await afford(s, p.cost + value);
  const hash = await sendTrust(s, to, value);
  await apiRequestV2("POST", "/api/graph/invites/pay", { campaign: campaignId, invitee: to, txHash: hash });
  await p.run(s);
  return hash;
}

export async function checkProject(projectId: Hex) {
  await execute([textAtom(CHECKED_LABEL)], () => [[ATOM.I, idOf(textAtom(CHECKED_LABEL)), projectId]]);
}

export async function linkCampaign(projectId: Hex, campaignId: string) {
  await execute([textAtom(CAMPAIGN_LABEL), textAtom(campaignObject(campaignId))], () => [[projectId, idOf(textAtom(CAMPAIGN_LABEL)), idOf(textAtom(campaignObject(campaignId)))]]);
}

export const isUserRejection = (e: any) => /user rejected|denied|rejected the request/i.test(String(e?.shortMessage ?? e?.message ?? e));
export type { Address };
