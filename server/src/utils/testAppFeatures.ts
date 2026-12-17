export const TEST_APP_FEATURES = [
  { key: "explore", label: "Explore", group: "tabs" },
  { key: "learn", label: "Learn", group: "tabs" },
  { key: "referrals", label: "Referrals", group: "tabs" },
  { key: "quests", label: "Quests", group: "tabs" },
  { key: "campaigns", label: "Campaigns", group: "tabs" },
  { key: "socialGraph", label: "Social Graph", group: "tabs" },
  { key: "ecosystemDapps", label: "Ecosystem Dapps", group: "tabs" },
  { key: "leaderboard", label: "Leaderboard", group: "tabs" },
  { key: "portalClaims", label: "Portal Claims", group: "tabs" },
  { key: "analytics", label: "Analytics", group: "tabs" },
  { key: "studio", label: "Nexura Studio", group: "tabs" },
  { key: "profile", label: "My Profile", group: "account" },
  { key: "achievements", label: "Achievements", group: "account" },
  { key: "levels", label: "Levels", group: "account" },
  { key: "dailyCheckIn", label: "Daily check-in and streak", group: "account" },
  { key: "connections", label: "X and Discord connections", group: "account" },
  { key: "feedback", label: "Feedback and support", group: "account" },
] as const;

export type TestAppFeature = (typeof TEST_APP_FEATURES)[number]["key"];

export type TestAppAccess = "all" | TestAppFeature[];

export const ALL_FEATURES: TestAppFeature[] = TEST_APP_FEATURES.map(f => f.key);
const KNOWN = new Set<string>(ALL_FEATURES);

export function cleanFeatures(raw: unknown): TestAppAccess | null {
  if (raw === "all") return "all";
  if (!Array.isArray(raw)) return null;
  const picked = new Set(raw.filter((k): k is TestAppFeature => typeof k === "string" && KNOWN.has(k)));
  const list = ALL_FEATURES.filter(k => picked.has(k));
  if (!list.length) return null;
  return list.length === ALL_FEATURES.length ? "all" : list;
}

export const featuresOf = (stored: unknown): TestAppAccess =>
  Array.isArray(stored) ? ALL_FEATURES.filter(k => (stored as unknown[]).includes(k)) : "all";

type Rule = { path: RegExp; read?: true; features: TestAppFeature[] };

const RULES: Rule[] = [
  { path: /^\/quest\/(claim|submit)-ecosystem-quest$/i, features: ["ecosystemDapps"] },
  { path: /^\/quest\/fetch-mini-quests$/i, read: true, features: ["quests", "explore"] },
  { path: /^\/quest(\/|$)/i, features: ["quests", "campaigns", "ecosystemDapps"] },
  { path: /^\/quests$/i, read: true, features: ["quests", "explore"] },
  { path: /^\/quests(\/|$)/i, features: ["quests"] },
  { path: /^\/campaign\/(add-campaign-address|close-campaign|reopen-campaign|create-campaign|update-campaign)$/i, features: ["studio"] },
  { path: /^\/campaigns$/i, read: true, features: ["campaigns", "explore"] },
  { path: /^\/campaigns?(\/|$)/i, features: ["campaigns"] },
  { path: /^\/lesson\/(get-lessons|get-lesson-details)$/i, read: true, features: ["learn", "explore"] },
  { path: /^\/lesson(\/|$)/i, features: ["learn"] },
  { path: /^\/graph(\/|$)/i, features: ["socialGraph"] },
  { path: /^\/ecosystem-quests$/i, read: true, features: ["ecosystemDapps", "explore"] },
  { path: /^\/ecosystem-quests(\/|$)/i, features: ["ecosystemDapps"] },
  { path: /^\/leaderboard(\/|$)/i, features: ["leaderboard"] },
  { path: /^\/(referral-leaderboard|user\/referral-info|user\/claim-referral-reward)$/i, features: ["referrals"] },
  { path: /^\/search-for-claim$/i, features: ["portalClaims", "profile"] },
  { path: /^\/(get-claims|get-triple)$/i, features: ["portalClaims"] },
  { path: /^\/(check-x|check-discord)$/i, features: ["quests", "campaigns", "ecosystemDapps"] },
  { path: /^\/allow-mint$/i, features: ["profile", "levels"] },
  { path: /^\/tiers(\/|$)/i, features: ["levels"] },
  { path: /^\/user\/(update|update-badge|xp-history|get-intuition-pnl|get-intuition-positions|get-intuition-activity|claim-deposit-xp|update-claims|update-claims-created)$/i, features: ["profile"] },
  { path: /^\/user\/(perform-daily-sign-in|claim-streak-reward|restore-streak|daily-xp-details)$/i, features: ["dailyCheckIn"] },
  { path: /^\/user\/feedback(\/|$)/i, features: ["feedback"] },
  { path: /^\/(auth\/(x|discord)\/logout|x\/update|discord\/update|discord\/join)$/i, features: ["connections"] },
  { path: /^\/get-analytics$/i, read: true, features: ["analytics", "explore"] },
  { path: /^\/get-analytics(\/|$)/i, features: ["analytics"] },
  { path: /^\/(hub|user-hub|hub-auth)(\/|$)/i, features: ["studio"] },
  { path: /^\/(auth\/confirm-hub-email-validation|studio-payment-config)$/i, features: ["studio"] },
];

const isRead = (method: string) => method === "GET" || method === "HEAD";

export function featuresForRequest(method: string, path: string): TestAppFeature[] | null {
  const clean = path.replace(/\/+$/, "") || "/";
  for (const rule of RULES) {
    if (!rule.path.test(clean)) continue;
    if (rule.read && !isRead(method.toUpperCase())) continue;
    return rule.features;
  }
  return null;
}

const CORE = /^\/(|token-prices|server-time|user\/profile|user\/logout|user\/set-approved)$/i;

export const mayUse = (granted: TestAppAccess, method: string, path: string) => {
  if (granted === "all") return true;
  const needed = featuresForRequest(method, path);
  if (needed) return needed.some(f => granted.includes(f));
  return CORE.test(path.replace(/\/+$/, ""));
};
