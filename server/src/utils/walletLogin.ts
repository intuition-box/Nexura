import { createHash } from "crypto";
import { verifyMessage, isAddress, type Hex } from "viem";
import logger from "@/config/logger";
import { usedLoginSignature } from "@/models/usedLoginSignature.model";
import { getPublicClient } from "@/utils/account";
import { SERVER_ENV } from "@/utils/env.utils";

/*
 * Wallet sign-in proof. The app has the wallet sign:
 *   Nexura Wallet Login
 *   Domain: <the site asking, e.g. nexura.intuition.box>
 *   Address: <address>
 *   Nonce: <milliseconds since 1970>
 * and the server only signs someone in when that message names one of our sites, is for the address
 * they claim, was signed in the last 30 minutes, really comes from that wallet, and hasn't been used before.
 */
const MAX_AGE_MS = 30 * 60 * 1000;
const CLOCK_SKEW_MS = 2 * 60 * 1000;
const LOGIN_MESSAGE = /^Nexura Wallet Login\nDomain: ([a-z0-9.-]+(?::\d{1,5})?)\nAddress: (0x[0-9a-fA-F]{40})\nNonce: (\d{10,16})$/i;
// Without a Domain line any site could collect the signature; refused unless allowed during a rollout
const LEGACY_MESSAGE = /^Nexura Wallet Login\nAddress: (0x[0-9a-fA-F]{40})\nNonce: (\d{10,16})$/;
const ALLOW_LEGACY = process.env.WALLET_LOGIN_ALLOW_LEGACY === "true";

// Nexura's own sites always count, so nothing has to be configured; ALLOWED_ORIGINS can add more
const BUILT_IN_HOSTS = ["nexura.intuition.box", "www.nexura.intuition.box", "dev.nexura.intuition.box", "nexura.io", "www.nexura.io"];

/** True for a site allowed to ask for a sign-in: Nexura's sites, any localhost port, or ALLOWED_ORIGINS. */
const allowedHost = (host: string) => {
  const h = host.toLowerCase();
  if (BUILT_IN_HOSTS.includes(h) || /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(h)) return true;
  return SERVER_ENV.ALLOWED_ORIGINS.some((o) => { try { return new URL(o).host.toLowerCase() === h; } catch { return false; } });
};

/** Why the sign-in proof isn't accepted (in words for the person), or null when it is. */
export async function walletLoginProblem(address: unknown, message: unknown, signature: unknown): Promise<string | null> {
  if (typeof address !== "string" || !isAddress(address)) return "send a valid wallet address";
  if (typeof message !== "string" || typeof signature !== "string" || !/^0x[0-9a-fA-F]+$/.test(signature)) {
    return "sign the login message with your wallet to sign in";
  }
  const text = message.replace(/\r\n/g, "\n");
  const full = LOGIN_MESSAGE.exec(text);
  const legacy = !full && ALLOW_LEGACY ? LEGACY_MESSAGE.exec(text) : null;
  if (!full && !legacy) return "the login message isn't in the expected format; try signing in again";
  if (full && !allowedHost(full[1]!)) return "this login message was signed for a different site";
  const msgAddress = full ? full[2]! : legacy![1]!;
  const nonce = full ? full[3]! : legacy![2]!;
  if (msgAddress.toLowerCase() !== address.toLowerCase()) return "the login message is for a different wallet";
  const signedAt = Number(nonce);
  const now = Date.now();
  if (!Number.isFinite(signedAt) || signedAt > now + CLOCK_SKEW_MS || now - signedAt > MAX_AGE_MS) {
    return "this login signature has expired; sign in again";
  }

  // Ordinary wallets first; then smart-contract wallets (ERC-1271), checked on-chain
  let valid = false;
  try {
    valid = await verifyMessage({ address: address as Hex, message, signature: signature as Hex });
  } catch { /* not an ordinary wallet signature */ }
  if (!valid) {
    try {
      valid = await getPublicClient().verifyMessage({ address: address as Hex, message, signature: signature as Hex });
    } catch (err) {
      logger.warn(`wallet login: smart-wallet check failed for ${address}: ${(err as any)?.message ?? err}`);
    }
  }
  if (!valid) return "the signature doesn't match this wallet";

  // Each login message signs in once. Keyed on the message (address + time), not the signature:
  // a signature can be re-encoded into a second valid form, but the message can't change
  const hash = createHash("sha256").update(`${address.toLowerCase()}|${nonce}`).digest("hex");
  try {
    await usedLoginSignature.create({ _id: hash, hash, expiresAt: new Date(signedAt + MAX_AGE_MS + CLOCK_SKEW_MS) });
  } catch (err: any) {
    if (err?.code === 11000) return "this login signature was already used; sign in again";
    throw err;
  }
  return null;
}
