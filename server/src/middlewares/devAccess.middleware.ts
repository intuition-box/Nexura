import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import axios from "axios";
import logger from "@/config/logger";
import { DEV_ACCESS_SECRET, DEV_ACCESS_SYNC_KEY } from "@/utils/env.utils";
import { JWT } from "@/utils/utils";
import { FORBIDDEN } from "@/utils/status.utils";
import { admin } from "@/models/admin.model";
import { devAccess } from "@/models/devAccess.model";
import { user } from "@/models/user.model";
import { isTokenRevoked } from "@/models/revokedToken.model";
import { featuresOf, mayUse, type TestAppAccess } from "@/utils/testAppFeatures";

// The test app (dev.nexura.intuition.box) talks to staging-api, which is gated.
// The whitelist itself lives on the main API so both dashboards edit one list:
// staging forwards reads and writes to it, signed with DEV_ACCESS_SYNC_KEY.
const GATED_HOST = "staging-api.nexura.intuition.box";
const MAIN_API_URL = "https://api.nexura.intuition.box";
const DEV_ACCESS_MODE = process.env.DEV_ACCESS_ENABLED?.trim().toLowerCase();
export const isGatedHost = (req: Request) =>
  DEV_ACCESS_MODE === "true" || (DEV_ACCESS_MODE !== "false" && req.header("host")?.split(":")[0]?.toLowerCase() === GATED_HOST);
export const holdsList = (req: Request) => !isGatedHost(req);
export const DEV_ACCESS_HEADER = "x-dev-access";
export const DEV_ACCESS_SYNC_HEADER = "x-dev-access-key";
// DEV_ACCESS_SYNC_KEY must be the same on api and staging-api; DEV_ACCESS_SECRET signs test app passes.
export { DEV_ACCESS_SYNC_KEY };
for (const [name, value] of [["DEV_ACCESS_SECRET", DEV_ACCESS_SECRET], ["DEV_ACCESS_SYNC_KEY", DEV_ACCESS_SYNC_KEY]] as const) {
  if (!value) logger.warn(`${name} isn't set: the test app whitelist is closed on this server`);
}
const DEV_ACCESS_PURPOSE = "dev-access";
const LIST_URL = String(process.env.DEV_ACCESS_LIST_URL ?? MAIN_API_URL).replace(/\/+$/, "");

const CACHE_MS = 10_000;
const cache = new Map<string, { allowed: boolean; features: TestAppAccess; at: number }>();
export const clearDevAccessCache = (address?: string) => (address ? cache.delete(address.toLowerCase()) : cache.clear());

export const isWhitelistedLocally = async (address: string) =>
  !!(await devAccess.exists({ address: address.toLowerCase() }));

export async function localAccess(address: string): Promise<TestAppAccess | null> {
  const row = await devAccess.findOne({ address: address.toLowerCase() }, { features: 1 }).lean() as { features?: unknown } | null;
  return row ? featuresOf(row.features) : null;
}

export async function accessFor(address: string, ifListUnreachable = false): Promise<TestAppAccess | null> {
  const addr = address.toLowerCase();
  const hit = cache.get(addr);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.allowed ? hit.features : null;
  let allowed = false;
  let features: TestAppAccess = [];
  try {
    if (!DEV_ACCESS_SYNC_KEY) return null;
    const res = await axios.get(`${LIST_URL}/api/dev-access/allowed`, {
      params: { address: addr },
      headers: { [DEV_ACCESS_SYNC_HEADER]: DEV_ACCESS_SYNC_KEY },
      timeout: 8_000,
    });
    allowed = !!res.data?.allowed;
    features = allowed ? featuresOf(res.data?.features) : [];
  } catch (error) {
    logger.error(error);
    if (hit) return hit.allowed ? hit.features : null;
    return ifListUnreachable ? [] : null;
  }
  cache.set(addr, { allowed, features, at: Date.now() });
  return allowed ? features : null;
}

export const isWhitelisted = async (address: string, ifListUnreachable = false) =>
  (await accessFor(address, ifListUnreachable)) !== null;

export class ListError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

// Runs a whitelist action on the main API from the gated server.
export const forwardToList = <T>(action: string, body: Record<string, unknown>) => forwardToMain<T>(`/api/dev-access/sync/${action}`, body);

// Sends a request to the main API from the gated server, signed with DEV_ACCESS_SYNC_KEY.
export async function forwardToMain<T>(path: string, body: Record<string, unknown>): Promise<T> {
  if (!DEV_ACCESS_SYNC_KEY) throw new ListError("DEV_ACCESS_SYNC_KEY isn't set on this server, so it can't reach the main API.", 503);
  try {
    const res = await axios.post(`${LIST_URL}${path}`, body, {
      headers: { [DEV_ACCESS_SYNC_HEADER]: DEV_ACCESS_SYNC_KEY },
      timeout: 10_000,
    });
    return res.data as T;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response) {
      throw new ListError(error.response.data?.error || "The main API refused the request.", error.response.status);
    }
    logger.error(error);
    throw new ListError("Couldn't reach the main API. Try again in a moment.", 502);
  }
}

/** "Keep me signed in for 7 days" gives a 7-day pass; otherwise it lasts a day. */
export const signDevAccessToken = (address: string, remember = true) => {
  if (!DEV_ACCESS_SECRET) throw new ListError("DEV_ACCESS_SECRET isn't set on this server, so it can't issue test app passes.", 503);
  return jwt.sign({ purpose: DEV_ACCESS_PURPOSE, address: address.toLowerCase() }, DEV_ACCESS_SECRET, { expiresIn: remember ? "7d" : "1d" });
};

// Records when each wallet last used the test app, at most once per SEEN_EVERY_MS
const SEEN_EVERY_MS = 5 * 60 * 1000;
const lastNoted = new Map<string, number>();
function noteSeen(req: Request, address: string) {
  const addr = address.toLowerCase();
  if (Date.now() - (lastNoted.get(addr) ?? 0) < SEEN_EVERY_MS) return;
  lastNoted.set(addr, Date.now());
  const record = isGatedHost(req)
    ? forwardToList("seen", { address: addr, adminName: "test app" })
    : devAccess.updateOne({ address: addr }, { $set: { lastSeenAt: new Date() } });
  Promise.resolve(record).catch(err => { lastNoted.delete(addr); logger.error(err); });
}

const SESSION_CACHE_MS = 60_000;
const sessionWallets = new Map<string, { address: string | null; at: number }>();

async function sessionWallet(req: Request): Promise<string | null> {
  const token = req.header("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return null;
  const hit = sessionWallets.get(token);
  if (hit && Date.now() - hit.at < SESSION_CACHE_MS) return hit.address;
  let address: string | null = null;
  try {
    const { id } = await JWT.verify(token) as { id?: string };
    if (id && !(await isTokenRevoked(token))) {
      const row = await user.findById(id, { address: 1 }).lean().catch(() => null) as { address?: string } | null;
      address = row?.address ? String(row.address).toLowerCase() : null;
    }
  } catch {
    address = null;
  }
  if (sessionWallets.size > 5000) sessionWallets.clear();
  sessionWallets.set(token, { address, at: Date.now() });
  return address;
}

export type DevAccessPass = { address: string; features: TestAppAccess };

export async function readDevAccessPass(req: Request): Promise<DevAccessPass | null> {
  const token = req.header(DEV_ACCESS_HEADER);
  if (!token || !DEV_ACCESS_SECRET) return null;
  try {
    const claims = jwt.verify(token, DEV_ACCESS_SECRET, { algorithms: ["HS256"] }) as { purpose?: string; address?: string };
    if (claims.purpose !== DEV_ACCESS_PURPOSE || !claims.address) return null;
    const address = claims.address.toLowerCase();
    const signedIn = await sessionWallet(req);
    if (signedIn && signedIn !== address) return null;
    const features = await accessFor(address, true);
    if (!features) return null;
    noteSeen(req, address);
    return { address, features };
  } catch {
    return null;
  }
}

export const readDevAccess = async (req: Request) => (await readDevAccessPass(req))?.address ?? null;

const isDashboardAdmin = async (req: Request) => {
  const token = req.header("authorization")?.split(" ")[1];
  if (!token) return false;
  try {
    const { id } = await JWT.verify(token) as { id?: string };
    return !!id && !!(await admin.exists({ _id: id }));
  } catch {
    return false;
  }
};

// /user/sign-in is open so the test app can sign in to Nexura before it holds a pass
const OPEN_PATHS = [/^\/dev-access(\/|$)/, /^\/user\/sign-in$/, /^\/admin(\/|$)/, /callback/i, /connect-discord/i, /^\/server-time$/];

export async function devAccessGate(req: Request, res: Response, next: NextFunction) {
  if (!isGatedHost(req) || req.method === "OPTIONS" || OPEN_PATHS.some(p => p.test(req.path))) return next();
  const pass = await readDevAccessPass(req);
  if (pass) {
    if (mayUse(pass.features, req.method, req.path) || await isDashboardAdmin(req)) return next();
    res.setHeader(DEV_ACCESS_HEADER, "feature");
    res.status(FORBIDDEN).json({ error: "This part of the test app isn't included in your access." });
    return;
  }
  if (await isDashboardAdmin(req)) return next();
  res.setHeader(DEV_ACCESS_HEADER, "denied");
  res.status(FORBIDDEN).json({ error: "This test app is private. Sign in with a whitelisted wallet." });
}
