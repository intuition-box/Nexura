import { calculateTripleId } from "@0xintuition/sdk";
import { formatEther, getAddress, isAddress, type Hex } from "viem";
import { resilientFetch } from "@/lib/resilientFetch";
import { apiRequestV2 } from "@/lib/queryClient";
import { setGraphNetwork } from "./network";
import { ATOM, CAMPAIGN_LABEL, CHECKED_LABEL, CHECKER, CLAIM_LABEL, INFO_FIELDS, SPONSORS_LABEL, TAG_LABEL, accountAtomId, graphqlUrl, idOf, infoByPredicate, textAtom } from "./config";

// Short-lived cache for repeated reads of the same graph data (one minute by default)
const queryCache = new Map<string, { at: number; value: Promise<unknown> }>();
export function cached<T>(key: unknown, fn: () => Promise<T>, ms = 60_000): Promise<T> {
  const k = JSON.stringify(key);
  const hit = queryCache.get(k);
  if (hit && Date.now() - hit.at < ms) return hit.value as Promise<T>;
  const value = fn();
  queryCache.set(k, { at: Date.now(), value });
  value.catch(() => queryCache.delete(k));
  return value;
}
export const clearCached = () => queryCache.clear();

async function gql<T = any>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await resilientFetch(graphqlUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  }, { retries: 2 });
  if (!res.ok) throw new Error(`Intuition is unreachable right now (${res.status})`);
  const json = await res.json();
  if (json.errors?.length) throw new Error(json.errors[0].message);
  return json.data;
}

const TAG_ID = idOf(textAtom(TAG_LABEL));
const CHECKED_ID = idOf(textAtom(CHECKED_LABEL));
const CAMPAIGN_ID = idOf(textAtom(CAMPAIGN_LABEL));
const SPONSORS_ID = idOf(textAtom(SPONSORS_LABEL));
const CLAIM_ID = idOf(textAtom(CLAIM_LABEL));
const INFO_IDS = Object.keys(infoByPredicate);

export const recommendTripleId = (projectId: string) => calculateTripleId(ATOM.I, ATOM.recommends, projectId as Hex) as Hex;
export const checkTripleId = (projectId: string) => calculateTripleId(ATOM.I, CHECKED_ID, projectId as Hex) as Hex;
export const trustTripleId = (from: string, to: string) => calculateTripleId(accountAtomId(from), ATOM.trusts, accountAtomId(to)) as Hex;

const trust = (wei?: string | null) => Number(formatEther(BigInt(wei ?? "0")));
const worth = (p: any) => {
  const price = p?.vault?.current_share_price;
  return price ? Number(formatEther((BigInt(p.shares ?? "0") * BigInt(price)) / 10n ** 18n)) : trust(p?.shares);
};
const addr = (a: string) => { try { return getAddress(a); } catch { return a; } };
const ATOM_FIELDS = `term_id label image data value { thing { name url image description } }`;
const POS = `account_id account { label image } shares vault { current_share_price }`;
const named = (l?: string | null) => (l && !/^0x[0-9a-f]{4}/i.test(l) ? l : undefined);
const IS_PROJECT = { as_subject_triples: { predicate_id: { _eq: ATOM.hasTag }, object_id: { _eq: TAG_ID } } };
const projectName = (a: any) => a?.value?.thing?.name || a?.label || "a project";

export type Project = {
  id: string; name: string; url: string; image: string; description: string;
  curator: string; curatorLabel?: string; listedAt: string; checked: boolean;
  recommenders: Backer[]; staked: number; campaignIds: string[];
};
export type Backer = { account: string; label?: string; image?: string; staked: number };
export type InfoItem = { tripleId: string; key: string; label: string; value: string; addedBy: string; addedByLabel?: string; backers: Backer[]; staked: number };
export type Claim = {
  tripleId: Hex; counterId: Hex; text: string; by: string; byLabel?: string; at: string;
  supporters: Backer[]; opposers: Backer[]; forStaked: number; againstStaked: number;
};

const backerOf = (p: any): Backer => ({ account: addr(p.account_id), label: named(p.account?.label), image: p.account?.image || undefined, staked: worth(p) });
const sum = (b: Backer[]) => b.reduce((s, x) => s + x.staked, 0);

const toProject = (atom: any, tag: { creator_id: string; created_at: string; creator?: { label?: string } | null }): Omit<Project, "checked" | "recommenders" | "staked" | "campaignIds"> => {
  const thing = atom?.value?.thing ?? {};
  return {
    id: atom.term_id,
    name: thing.name || atom.label || "Untitled project",
    url: thing.url && thing.url !== "null" ? thing.url : "",
    image: thing.image || atom.image || "",
    description: thing.description || "",
    curator: addr(tag.creator_id),
    curatorLabel: named(tag.creator?.label),
    listedAt: tag.created_at,
  };
};

async function projectSignals(ids: string[]) {
  if (!ids.length) return { rec: new Map<string, Backer[]>(), checked: new Set<string>(), campaigns: new Map<string, string[]>() };
  const recIds = ids.map(recommendTripleId);
  const checkIds = ids.map(checkTripleId);
  const data = await gql(`query($rec:[String!]!, $check:[String!]!, $ids:[String!]!, $camp:String!, $checker:String) {
    rec: positions(where:{ term_id:{_in:$rec}, shares:{_gt:"0"} }) { term_id ${POS} }
    checks: positions(where:{ term_id:{_in:$check}, shares:{_gt:"0"}, account_id:{_eq:$checker} }) { term_id }
    camps: triples(where:{ subject_id:{_in:$ids}, predicate_id:{_eq:$camp} }) { subject_id object { label } positions(where:{ account_id:{_eq:$checker}, shares:{_gt:"0"} }) { account_id } }
  }`, { rec: recIds, check: checkIds, ids, camp: CAMPAIGN_ID, checker: CHECKER ?? "0x0" });

  const byRec = new Map(recIds.map((r, i) => [r, ids[i]!]));
  const rec = new Map<string, Backer[]>();
  for (const p of data.rec) {
    const id = byRec.get(p.term_id);
    if (id) rec.set(id, [...(rec.get(id) ?? []), backerOf(p)]);
  }
  const byCheck = new Map(checkIds.map((c, i) => [c, ids[i]!]));
  const checked = new Set<string>(data.checks.map((c: any) => byCheck.get(c.term_id)).filter(Boolean));
  const campaigns = new Map<string, string[]>();
  for (const t of data.camps) {
    if (!t.positions.length) continue;
    const m = /^nexura:campaign:([a-f0-9]{24})$/i.exec(t.object?.label ?? "");
    if (m) campaigns.set(t.subject_id, [...(campaigns.get(t.subject_id) ?? []), m[1]!]);
  }
  return { rec, checked, campaigns };
}

const withSignals = (base: ReturnType<typeof toProject>, s: Awaited<ReturnType<typeof projectSignals>>): Project => {
  const backers = (s.rec.get(base.id) ?? []).sort((a, b) => b.staked - a.staked);
  return { ...base, checked: s.checked.has(base.id), recommenders: backers, staked: sum(backers), campaignIds: s.campaigns.get(base.id) ?? [] };
};

async function listProjectsReal(): Promise<Project[]> {
  const data = await gql(`query($tag:String!, $obj:String!) {
    triples(where:{ predicate_id:{_eq:$tag}, object_id:{_eq:$obj} }, order_by:{ created_at: asc }, limit: 300) {
      creator_id creator { label } created_at subject { ${ATOM_FIELDS} }
    }
  }`, { tag: ATOM.hasTag, obj: TAG_ID });
  const seen = new Set<string>();
  const base = data.triples.filter((t: any) => t.subject && !seen.has(t.subject.term_id) && seen.add(t.subject.term_id)).map((t: any) => toProject(t.subject, t));
  const signals = await projectSignals(base.map((p: any) => p.id));
  return base.map((p: any) => withSignals(p, signals));
}

const claimOf = (t: any): Claim => {
  const supporters = t.positions.map(backerOf).sort((a: Backer, b: Backer) => b.staked - a.staked);
  const opposers = t.counter_positions.map(backerOf).sort((a: Backer, b: Backer) => b.staked - a.staked);
  return {
    tripleId: t.term_id, counterId: t.counter_term_id, text: t.object?.label ?? "", by: addr(t.creator_id), byLabel: named(t.creator?.label), at: t.created_at,
    supporters, opposers, forStaked: sum(supporters), againstStaked: sum(opposers),
  };
};
const CLAIM_FIELDS = `term_id counter_term_id creator_id creator { label } created_at object { label }
  positions(where:{ shares:{_gt:"0"} }) { ${POS} } counter_positions(where:{ shares:{_gt:"0"} }) { ${POS} }`;

async function getClaimsReal(subjectId: string): Promise<Claim[]> {
  const data = await gql(`query($s:String!, $p:String!) { triples(where:{ subject_id:{_eq:$s}, predicate_id:{_eq:$p} }) { ${CLAIM_FIELDS} } }`, { s: subjectId, p: CLAIM_ID });
  return data.triples.map(claimOf).sort((a: Claim, b: Claim) => (b.forStaked + b.againstStaked) - (a.forStaked + a.againstStaked));
}

async function getProjectReal(id: string) {
  const data = await gql(`query($id:String!, $tag:String!, $obj:String!, $info:[String!]!) {
    atom(term_id:$id) { ${ATOM_FIELDS} creator_id created_at }
    tag: triples(where:{ subject_id:{_eq:$id}, predicate_id:{_eq:$tag}, object_id:{_eq:$obj} }, order_by:{ created_at: asc }, limit:1) { creator_id creator { label } created_at }
    info: triples(where:{ subject_id:{_eq:$id}, predicate_id:{_in:$info} }, order_by:{ created_at: asc }) {
      term_id creator_id creator { label } predicate_id object { label }
      positions(where:{ shares:{_gt:"0"} }) { ${POS} }
    }
  }`, { id, tag: ATOM.hasTag, obj: TAG_ID, info: INFO_IDS });
  if (!data.atom) return null;
  const tag = data.tag[0] ?? { creator_id: data.atom.creator_id, created_at: data.atom.created_at };
  const [signals, claims] = await Promise.all([projectSignals([id]), getClaims(id)]);
  const info: InfoItem[] = data.info.map((t: any) => {
    const f = infoByPredicate[t.predicate_id]!;
    const b: Backer[] = t.positions.map(backerOf);
    return { tripleId: t.term_id, key: f.key, label: f.label, value: t.object?.label ?? "", addedBy: addr(t.creator_id), addedByLabel: named(t.creator?.label), backers: b, staked: sum(b) };
  });
  info.sort((a, b) => b.staked - a.staked);
  return { project: withSignals(toProject(data.atom, tag), signals), info, claims, listed: data.tag.length > 0 };
}

export const hostOf = (u: string) => {
  try { return new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; }
};

export async function findByWebsite(website: string, projects?: Project[]) {
  const host = hostOf(website);
  if (!host) return null;
  return (projects ?? (await listProjects())).find((p) => hostOf(p.url) === host) ?? null;
}

export type Person = { address: string; label: string; image: string; staked: number };

const personOf = (atom: any, staked = 0): Person => ({
  address: addr(atom?.data ?? ""),
  label: named(atom?.label) ?? "",
  image: atom?.image ?? "",
  staked,
});

async function getTrustReal(address: string) {
  const me = accountAtomId(address);
  const data = await gql(`query($me:String!, $p:String!) {
    out: triples(where:{ subject_id:{_eq:$me}, predicate_id:{_eq:$p} }) { created_at object { term_id label image data type } positions(where:{ shares:{_gt:"0"} }) { account_id shares vault { current_share_price } } }
    in: triples(where:{ object_id:{_eq:$me}, predicate_id:{_eq:$p} }) { created_at subject { term_id label image data type } positions(where:{ shares:{_gt:"0"} }) { account_id shares vault { current_share_price } } }
  }`, { me, p: ATOM.trusts });
  const self = addr(address);
  const held = (t: any, who: string) => t.positions.find((p: any) => addr(p.account_id) === who);
  const trusts: Person[] = data.out
    .filter((t: any) => t.object?.type === "Account" && held(t, self))
    .map((t: any) => personOf(t.object, worth(held(t, self))))
    .sort((a: Person, b: Person) => b.staked - a.staked);
  const trustedBy: Person[] = data.in
    .filter((t: any) => t.subject?.type === "Account" && held(t, addr(t.subject.data)))
    .map((t: any) => personOf(t.subject, worth(held(t, addr(t.subject.data)))))
    .sort((a: Person, b: Person) => b.staked - a.staked);
  return { trusts, trustedBy };
}

export type Activity = {
  person: Person;
  listed: { id: string; name: string; image: string; at: string }[];
  recommended: { tripleId: Hex; id: string; name: string; image: string; staked: number; at: string }[];
  info: { tripleId: Hex; projectId: string; projectName: string; label: string; value: string; at: string }[];
  claims: (Claim & { about: { person?: string; projectId?: string; name?: string }; side: "for" | "against" })[];
  sponsoredBy: Person[];
  sponsored: Person[];
};

async function getActivityReal(address: string): Promise<Activity> {
  const a = addr(address);
  const id = accountAtomId(address);
  const data = await gql(`query($a:String!, $id:String!, $tag:String!, $obj:String!, $rec:triples_bool_exp!, $info:triples_bool_exp!, $claim:String!, $sp:String!) {
    atom(term_id:$id) { label image data }
    listed: triples(where:{ creator_id:{_eq:$a}, predicate_id:{_eq:$tag}, object_id:{_eq:$obj} }, order_by:{ created_at: desc }) { created_at subject { ${ATOM_FIELDS} } }
    rec: positions(where:{ account_id:{_eq:$a}, shares:{_gt:"0"}, term:{ triple: $rec } }, order_by:{ created_at: desc }) { term_id created_at shares vault { current_share_price } term { triple { object { ${ATOM_FIELDS} } } } }
    info: positions(where:{ account_id:{_eq:$a}, shares:{_gt:"0"}, term:{ triple: $info } }, order_by:{ created_at: desc }) { term_id created_at term { triple { predicate_id subject { term_id label value { thing { name } } } object { label } } } }
    claims: triples(where:{ predicate_id:{_eq:$claim}, _or:[{ positions:{ account_id:{_eq:$a}, shares:{_gt:"0"} } }, { counter_positions:{ account_id:{_eq:$a}, shares:{_gt:"0"} } }] }, order_by:{ created_at: desc }, limit: 100) {
      ${CLAIM_FIELDS} subject { term_id type label data value { thing { name } } }
    }
    sponsoredBy: triples(where:{ object_id:{_eq:$id}, predicate_id:{_eq:$sp} }) { subject { data label image } }
    sponsored: triples(where:{ subject_id:{_eq:$id}, predicate_id:{_eq:$sp} }) { created_at object { data label image } }
  }`, {
    a, id, tag: ATOM.hasTag, obj: TAG_ID, claim: CLAIM_ID, sp: SPONSORS_ID,
    rec: { subject_id: { _eq: ATOM.I }, predicate_id: { _eq: ATOM.recommends }, object: IS_PROJECT },
    info: { predicate_id: { _in: INFO_IDS }, subject: IS_PROJECT },
  });
  return {
    person: { ...personOf(data.atom ?? { data: address }), address: a },
    listed: data.listed.map((t: any) => ({ id: t.subject.term_id as string, name: projectName(t.subject), image: t.subject?.value?.thing?.image || t.subject?.image || "", at: t.created_at as string })),
    recommended: data.rec.map((p: any) => ({ tripleId: p.term_id as Hex, id: p.term.triple.object.term_id as string, name: projectName(p.term.triple.object), image: p.term.triple.object?.value?.thing?.image || "", staked: worth(p), at: p.created_at as string })),
    info: data.info.map((p: any) => ({ tripleId: p.term_id as Hex, projectId: p.term.triple.subject.term_id as string, projectName: projectName(p.term.triple.subject), label: infoByPredicate[p.term.triple.predicate_id]?.label ?? "Info", value: p.term.triple.object?.label ?? "", at: p.created_at as string })),
    claims: data.claims.map((t: any) => {
      const c = claimOf(t);
      const subj = t.subject;
      const about = subj?.type === "Account" ? { person: addr(subj.data), name: named(subj.label) } : { projectId: subj?.term_id as string, name: projectName(subj) };
      const side: "for" | "against" = c.supporters.some((b) => b.account === a) ? "for" : "against";
      return { ...c, about, side };
    }),
    sponsoredBy: data.sponsoredBy.map((t: any) => personOf(t.subject)) as Person[],
    sponsored: data.sponsored.map((t: any) => personOf(t.object)) as Person[],
  };
}

export type GraphNode = { address: string; label?: string; image?: string };
export type GraphEdge = { from: string; to: string; staked: number };

const TRUST_EDGE = `subject { data label image type } object { data label image type } positions(where:{ shares:{_gt:"0"} }) { account_id shares vault { current_share_price } }`;

function collectTrust(triples: any[], nodes: Map<string, GraphNode>, edges: Map<string, GraphEdge>) {
  for (const t of triples) {
    if (t.subject?.type !== "Account" || t.object?.type !== "Account") continue;
    const from = addr(t.subject.data ?? ""), to = addr(t.object.data ?? "");
    if (!from || !to || from === to) continue;
    const held = t.positions.find((p: any) => addr(p.account_id) === from);
    if (!held) continue;
    if (!nodes.has(from)) nodes.set(from, { address: from, label: named(t.subject.label), image: t.subject.image || undefined });
    if (!nodes.has(to)) nodes.set(to, { address: to, label: named(t.object.label), image: t.object.image || undefined });
    edges.set(`${from}>${to}`, { from, to, staked: worth(held) });
  }
}

async function trustNeighborhoodReal(addresses: string[], limit = 80): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }> {
  const ids = [...new Set(addresses.map(accountAtomId))];
  if (!ids.length) return { nodes: [], edges: [] };
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const first = await gql(`query($ids:[String!]!, $p:String!) {
    out: triples(where:{ subject_id:{_in:$ids}, predicate_id:{_eq:$p} }, limit: 400) { ${TRUST_EDGE} }
    in: triples(where:{ object_id:{_in:$ids}, predicate_id:{_eq:$p} }, limit: 400) { ${TRUST_EDGE} }
  }`, { ids, p: ATOM.trusts });
  collectTrust([...first.out, ...first.in], nodes, edges);
  for (const a of addresses) if (!nodes.has(addr(a))) nodes.set(addr(a), { address: addr(a) });
  const ring = [...nodes.keys()].slice(0, limit);
  const second = await gql(`query($ids:[String!]!, $p:String!) {
    out: triples(where:{ subject_id:{_in:$ids}, predicate_id:{_eq:$p} }, limit: 800) { ${TRUST_EDGE} }
  }`, { ids: ring.map(accountAtomId), p: ATOM.trusts });
  collectTrust(second.out, nodes, edges);
  const keep = new Set([...addresses.map(addr), ...ring, ...[...nodes.keys()].slice(0, limit)]);
  return {
    nodes: [...nodes.values()].filter((n) => keep.has(n.address)),
    edges: [...edges.values()].filter((e) => keep.has(e.from) && keep.has(e.to)),
  };
}

export async function suggestPeople(me: string, circle: string[]): Promise<(Person & { via: string[] })[]> {
  if (!circle.length) return [];
  const data = await gql(`query($s:[String!]!, $p:String!) {
    triples(where:{ subject_id:{_in:$s}, predicate_id:{_eq:$p}, object:{ type:{_eq:"Account"} } }, limit: 500) { subject { data } object { data label image } positions(where:{ shares:{_gt:"0"} }) { account_id } }
  }`, { s: circle.map(accountAtomId), p: ATOM.trusts });
  const skip = new Set([addr(me), ...circle.map(addr)]);
  const by = new Map<string, Person & { via: string[] }>();
  for (const t of data.triples) {
    const truster = addr(t.subject?.data ?? "");
    if (!t.positions.some((p: any) => addr(p.account_id) === truster)) continue;
    const p = personOf(t.object);
    if (!p.address || skip.has(p.address)) continue;
    const cur = by.get(p.address) ?? { ...p, via: [] };
    cur.via.push(truster);
    by.set(p.address, cur);
  }
  return [...by.values()].sort((a, b) => b.via.length - a.via.length).slice(0, 12);
}

export async function searchPeople(q: string): Promise<Person[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  if (isAddress(term)) {
    const data = await gql(`query($id:String!) { atom(term_id:$id) { label image data } }`, { id: accountAtomId(term) });
    return [{ ...personOf(data.atom ?? { data: term }), address: addr(term) }];
  }
  const data = await gql(`query($q:String!) { accounts(where:{ label:{_ilike:$q}, type:{_eq:"Default"} }, limit: 8) { id label image } }`, { q: `%${term}%` });
  return data.accounts.map((a: any) => ({ address: addr(a.id), label: named(a.label) ?? "", image: a.image ?? "", staked: 0 }));
}


export type InviteSettings = { min: string; max: string; poolSharePct: number };
export type GraphConfig = { attester: string | null; contributionsOn: boolean; invites: InviteSettings | null };
let configP: Promise<GraphConfig> | null = null;
export function graphConfig(): Promise<GraphConfig> {
  configP ??= apiRequestV2("GET", "/api/graph/config")
    .then((r: any) => { setGraphNetwork(r?.network); return r; })
    .then((r: any) => ({ attester: r?.attester && isAddress(r.attester) ? addr(r.attester) : null, contributionsOn: !!r?.contributionsOn, invites: r?.invites?.min ? r.invites : null }))
    .catch(() => { configP = null; return { attester: null, contributionsOn: false, invites: null }; });
  return configP;
}

const JOINED_ID = idOf(textAtom("joined"));
const COMPLETED_ID = idOf(textAtom("completed"));
export type Contribution = { kind: "joined" | "finished"; campaignId: string; at: string };
export const parseContribution = (predicateId: string, label: string, at: string): Contribution | null => {
  const m = /^nexura:campaign:([a-f0-9]{24})$/i.exec(label ?? "");
  if (!m) return null;
  if (predicateId === JOINED_ID) return { kind: "joined", campaignId: m[1]!, at };
  if (predicateId === COMPLETED_ID) return { kind: "finished", campaignId: m[1]!, at };
  return null;
};

async function getContributionsReal(address: string): Promise<Contribution[]> {
  const { attester } = await graphConfig();
  if (!attester) return [];
  const data = await gql(`query($s:String!, $p:[String!]!, $a:String!) {
    triples(where:{ subject_id:{_eq:$s}, predicate_id:{_in:$p}, positions:{ account_id:{_eq:$a}, shares:{_gt:"0"} } }, order_by:{ created_at: desc }) { predicate_id created_at object { label } }
  }`, { s: accountAtomId(address), p: [JOINED_ID, COMPLETED_ID], a: attester });
  return data.triples.map((t: any) => parseContribution(t.predicate_id, t.object?.label, t.created_at)).filter(Boolean);
}

export type Invite = { _id: string; campaign: string; inviter: string; invitee: string; status: "pending" | "paid"; amount: string | null; txHash: string | null; createdAt: string };
export async function getInvites(q: { address?: string; campaign?: string }): Promise<Invite[]> {
  const params = new URLSearchParams();
  if (q.address) params.set("address", q.address);
  if (q.campaign) params.set("campaign", q.campaign);
  const r: any = await apiRequestV2("GET", `/api/graph/invites?${params}`);
  return (r?.invites ?? []).map((i: any) => ({ ...i, campaign: String(i.campaign), inviter: addr(i.inviter), invitee: addr(i.invitee) }));
}
export type AmbassadorRow = { campaign: string; title: string; token: string; pool: number; invitesJoined: number; yours: number; share: number; ended: boolean };
export const getAmbassadorEarnings = async (address: string): Promise<{ poolPct: number; campaigns: AmbassadorRow[] }> =>
  (await apiRequestV2("GET", `/api/graph/invites/earnings?address=${address}`)) as any;
export const acceptInvite = (campaign: string, inviter: string) => apiRequestV2("POST", "/api/graph/invites/accept", { campaign, inviter });

export type CampaignPerson = Person & { finished: boolean; at: string };
export async function campaignPeople(campaignId: string): Promise<CampaignPerson[]> {
  const { attester } = await graphConfig();
  if (!attester) return [];
  const data = await gql(`query($p:[String!]!, $a:String!, $o:String!) {
    triples(where:{ predicate_id:{_in:$p}, creator_id:{_eq:$a}, object:{ label:{_eq:$o} }, subject:{ type:{_eq:"Account"} } }, order_by:{ created_at: desc }, limit: 1000) { predicate_id created_at subject { data label image } }
  }`, { p: [JOINED_ID, COMPLETED_ID], a: attester, o: `nexura:campaign:${campaignId}` });
  const by = new Map<string, CampaignPerson>();
  for (const t of data.triples) {
    const p = personOf(t.subject);
    const cur = by.get(p.address) ?? { ...p, finished: false, at: t.created_at };
    if (t.predicate_id === COMPLETED_ID) cur.finished = true;
    by.set(p.address, cur);
  }
  return [...by.values()];
}

export type Suggestion = Person & { via: string[]; shared: number };
async function peopleLikeYouReal(me: string, circle: string[]): Promise<Suggestion[]> {
  const self = addr(me);
  const skip = new Set([self, ...circle.map(addr)]);
  const [byTrust, mine] = await Promise.all([suggestPeople(me, circle), getContributions(me)]);
  const out = new Map<string, Suggestion>();
  for (const p of byTrust) if (!skip.has(p.address)) out.set(p.address, { ...p, shared: 0 });
  const campaigns = [...new Set(mine.map((c) => c.campaignId))].slice(0, 10);
  const lists = await Promise.all(campaigns.map((id) => campaignPeople(id).catch(() => [] as CampaignPerson[])));
  for (const list of lists) {
    for (const p of list) {
      if (skip.has(p.address)) continue;
      const cur = out.get(p.address) ?? { ...p, via: [], shared: 0 };
      cur.shared += 1;
      out.set(p.address, cur);
    }
  }
  return [...out.values()].sort((a, b) => (b.via.length * 2 + b.shared) - (a.via.length * 2 + a.shared)).slice(0, 12);
}

export async function getVerifiedMembers(): Promise<Set<string>> {
  const { attester } = await graphConfig();
  if (!attester) return new Set();
  const data = await gql(`query($p:[String!]!, $a:String!) {
    triples(where:{ predicate_id:{_in:$p}, creator_id:{_eq:$a}, subject:{ type:{_eq:"Account"} } }, distinct_on: subject_id, limit: 20000) { subject { data } }
  }`, { p: [JOINED_ID, COMPLETED_ID], a: attester });
  return new Set(data.triples.map((t: any) => addr(t.subject?.data ?? "")));
}


export { INFO_FIELDS };

async function getOpinionReal(tripleId: string) {
  const data = await gql(`query($id:String!) { triple(term_id:$id) { ${CLAIM_FIELDS} predicate_id subject { term_id type label data image value { thing { name image } } } } }`, { id: tripleId });
  const t = data.triple;
  if (!t || t.predicate_id !== CLAIM_ID) return null;
  const s = t.subject;
  const about = s?.type === "Account"
    ? { person: addr(s.data), name: named(s.label) ?? "", image: s.image || undefined }
    : { projectId: s?.term_id as string, name: projectName(s), image: s?.value?.thing?.image || s?.image || undefined };
  return { ...claimOf(t), about };
}

export type Voucher = { address: string; label: string };
export async function vouchersFor(addresses: string[]): Promise<Map<string, Voucher[]>> {
  const ids = [...new Set(addresses.map(addr).filter(Boolean))];
  const out = new Map<string, Voucher[]>();
  if (!ids.length) return out;
  const data = await gql(`query($o:[String!]!, $p:String!) {
    triples(where:{ object_id:{_in:$o}, predicate_id:{_eq:$p}, subject:{ type:{_eq:"Account"} } }, limit: 1500) { subject { data label } object { data } positions(where:{ shares:{_gt:"0"} }) { account_id } }
  }`, { o: ids.map(accountAtomId), p: ATOM.trusts });
  for (const t of data.triples) {
    const from = addr(t.subject?.data ?? ""), to = addr(t.object?.data ?? "");
    if (!from || !to || from === to || !t.positions.some((p: any) => addr(p.account_id) === from)) continue;
    out.set(to, [...(out.get(to) ?? []), { address: from, label: named(t.subject?.label) ?? "" }]);
  }
  return out;
}

export async function listProjects(): Promise<Project[]> {
  return cached("projects", listProjectsReal);
}

export async function getTrust(address: string) {
  return cached(["trust", address], () => getTrustReal(address));
}
export async function getClaims(subjectId: string): Promise<Claim[]> {
  return getClaimsReal(subjectId);
}
export async function getProject(id: string) {
  return getProjectReal(id);
}
export async function getOpinion(tripleId: string) {
  return getOpinionReal(tripleId);
}
export async function getActivity(address: string): Promise<Activity> {
  return getActivityReal(address);
}
export async function getContributions(address: string): Promise<Contribution[]> {
  return getContributionsReal(address);
}
export async function trustNeighborhood(addresses: string[], limit = 80): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }> {
  return trustNeighborhoodReal(addresses, limit);
}
export async function peopleLikeYou(me: string, circle: string[]): Promise<Suggestion[]> {
  return peopleLikeYouReal(me, circle);
}

export type NetworkStats = { people: number; trustLinks: number; opinions: number; staked: number };
export async function networkStats(people: number): Promise<NetworkStats> {
  const d = await cached("stats", () => gql(`query($t:String!, $c:String!) {
    trust: triples_aggregate(where:{ predicate_id:{_eq:$t} }) { aggregate { count } }
    claims: triples_aggregate(where:{ predicate_id:{_eq:$c} }) { aggregate { count } }
    staked: vaults_aggregate(where:{ term:{ triple:{ predicate_id:{_in:[$t, $c]} } } }) { aggregate { sum { total_assets } } }
  }`, { t: ATOM.trusts, c: CLAIM_ID }));
  return { people, trustLinks: d.trust.aggregate.count, opinions: d.claims.aggregate.count, staked: Number(formatEther(BigInt(d.staked.aggregate.sum?.total_assets ?? "0"))) };
}

export async function trustHistory(target: { person?: string; project?: string }): Promise<string[]> {
  const id = target.person ? addr(target.person) : target.project!;
  const real: string[] = await cached(["history", id], async () => {
    if (target.person) {
      const d = await gql(`query($o:String!, $p:String!) { triples(where:{ object_id:{_eq:$o}, predicate_id:{_eq:$p} }, order_by:{ created_at: asc }, limit: 1000) { created_at } }`, { o: accountAtomId(id), p: ATOM.trusts });
      return d.triples.map((t: any) => t.created_at);
    }
    const d = await gql(`query($t:String!) { positions(where:{ term_id:{_eq:$t}, shares:{_gt:"0"} }, order_by:{ created_at: asc }, limit: 1000) { created_at } }`, { t: recommendTripleId(id) });
    return d.positions.map((p: any) => p.created_at);
  });
  return [...real].sort();
}

export type Position = {
  term: string; curve: 1 | 2; side: "for" | "against"; kind: "trust" | "opinion" | "recommend" | "other";
  title: string; subject?: { person?: string; projectId?: string; name: string; image?: string }; claim?: string; tripleId?: string;
  shares: number; value: number; deposited: number; redeemed: number; pnl: number; pnlPct: number; at: string;
};
const pnlOf = (value: number, deposited: number, redeemed: number) => {
  const pnl = value + redeemed - deposited;
  return { pnl, pnlPct: deposited > 0 ? (pnl / deposited) * 100 : 0 };
};
export async function myPositions(account: string): Promise<Position[]> {
  const real: Position[] = await cached(["positions", account], async () => {
    const d = await gql(`query($a:String!) {
      positions(where:{ account_id:{_ilike:$a}, shares:{_gt:"0"} }, order_by:{ created_at: desc }, limit: 400) {
        term_id curve_id shares created_at total_deposit_assets_after_total_fees total_redeem_assets_for_receiver
        vault { current_share_price }
        term { atom { label image type data } triple { predicate_id subject { term_id label image type data value { thing { name } } } predicate { label } object { term_id label image type data value { thing { name } } } } }
      }
    }`, { a: account });
    const counterIds = d.positions.filter((p: any) => !p.term?.atom && !p.term?.triple).map((p: any) => p.term_id);
    const counters = counterIds.length ? (await gql(`query($ids:[String!]!) { triples(where:{ counter_term_id:{_in:$ids} }) { term_id counter_term_id predicate_id subject { term_id label image type data value { thing { name } } } predicate { label } object { term_id label image type data value { thing { name } } } } }`, { ids: counterIds })).triples : [];
    const byCounter = new Map(counters.map((t: any) => [t.counter_term_id, t]));
    return d.positions.map((p: any): Position => {
      const t = p.term?.triple ?? byCounter.get(p.term_id);
      const side = p.term?.triple || p.term?.atom ? "for" : "against";
      const shares = Number(formatEther(BigInt(p.shares)));
      const value = shares * Number(formatEther(BigInt(p.vault?.current_share_price ?? "0")));
      const deposited = Number(formatEther(BigInt(p.total_deposit_assets_after_total_fees ?? "0")));
      const redeemed = Number(formatEther(BigInt(p.total_redeem_assets_for_receiver ?? "0")));
      const nameOf = (a: any) => (a?.type === "Account" ? named(a?.label) ?? addr(a?.data ?? "").slice(0, 6) + "…" : a?.value?.thing?.name || a?.label || "something");
      const subj = (a: any) => (a?.type === "Account" ? { person: addr(a.data), name: named(a.label) ?? "", image: a.image || undefined } : { projectId: a?.term_id, name: nameOf(a), image: a?.image || undefined });
      let kind: Position["kind"] = "other", title = p.term?.atom ? (p.term.atom.label ?? "An identity") : "A claim", subject, claim;
      if (t) {
        if (t.predicate_id === ATOM.trusts) { kind = "trust"; subject = subj(t.object); title = `Trust in ${nameOf(t.object)}`; }
        else if (t.predicate_id === ATOM.recommends) { kind = "recommend"; subject = subj(t.object); title = `Recommend ${nameOf(t.object)}`; }
        else if (t.predicate_id === CLAIM_ID) { kind = "opinion"; subject = subj(t.subject); claim = t.object?.label ?? ""; title = `${nameOf(t.subject)} is “${claim}”`; }
        else title = `${nameOf(t.subject)} ${t.predicate?.label ?? ""} ${nameOf(t.object)}`;
      }
      return { term: p.term_id, tripleId: p.term?.triple ? p.term_id : t?.term_id, curve: Number(p.curve_id) === 2 ? 2 : 1, side, kind, title, subject, claim, shares, value, deposited, redeemed, ...pnlOf(value, deposited, redeemed), at: p.created_at };
    });
  });
  return real;
}

export type PricePoint = { at: string; price: number; mcap: number };
export async function priceHistory(term: string, curve: 1 | 2 = 1): Promise<PricePoint[]> {
  return cached(["prices", term, curve], async () => {
    const d = await gql(`query($t:String!, $c:numeric!) { share_price_changes(where:{ term_id:{_eq:$t}, curve_id:{_eq:$c} }, order_by:{ block_timestamp: asc }, limit: 1000) { block_timestamp share_price total_assets } }`, { t: term, c: curve });
    return d.share_price_changes.map((x: any) => ({ at: typeof x.block_timestamp === "string" && !/^\d+$/.test(x.block_timestamp) ? x.block_timestamp : new Date(Number(x.block_timestamp) * 1000).toISOString(), price: Number(formatEther(BigInt(x.share_price))), mcap: Number(formatEther(BigInt(x.total_assets ?? "0"))) }));
  });
}

export type CurveRow = { curve: 1 | 2; price: number; mcap: number; holders: number };
export async function curveSplit(term: string): Promise<CurveRow[]> {
  return cached(["curves", term], async () => {
    const d = await gql(`query($t:String!) { vaults(where:{ term_id:{_eq:$t} }) { curve_id current_share_price total_assets position_count } }`, { t: term });
    return d.vaults.map((v: any): CurveRow => ({ curve: Number(v.curve_id) === 2 ? 2 : 1, price: Number(formatEther(BigInt(v.current_share_price))), mcap: Number(formatEther(BigInt(v.total_assets ?? "0"))), holders: Number(v.position_count ?? 0) })).sort((a: CurveRow, b: CurveRow) => a.curve - b.curve);
  });
}

export async function topClaimsFor(addresses: string[]): Promise<Map<string, string[]>> {
  const ids = [...new Set(addresses.map(addr).filter(Boolean))];
  const out = new Map<string, string[]>();
  if (!ids.length) return out;
  const d = await cached(["topClaims", ids.sort().join(",")], () => gql(`query($s:[String!]!, $c:String!) {
    triples(where:{ subject_id:{_in:$s}, predicate_id:{_eq:$c} }, order_by:{ term:{ total_assets: desc_nulls_last } }, limit: 300) { subject { data } object { label } }
  }`, { s: ids.map(accountAtomId), c: CLAIM_ID }));
  for (const t of d.triples) {
    const a = addr(t.subject?.data ?? ""), text = t.object?.label;
    if (!a || !text) continue;
    const list = out.get(a) ?? [];
    if (list.length < 3 && !list.includes(text)) out.set(a, [...list, text]);
  }
  return out;
}
