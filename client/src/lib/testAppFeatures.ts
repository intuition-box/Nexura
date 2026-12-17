export type TestAppFeature =
  | "explore" | "learn" | "referrals" | "quests" | "campaigns" | "socialGraph"
  | "ecosystemDapps" | "leaderboard" | "portalClaims" | "analytics" | "studio"
  | "profile" | "achievements" | "levels" | "dailyCheckIn" | "connections" | "feedback";

const PAGES: { feature: TestAppFeature; label: string; href: string; paths: RegExp }[] = [
  { feature: "explore", label: "Explore", href: "/discover", paths: /^\/discover(\/|$)/ },
  { feature: "learn", label: "Learn", href: "/learn", paths: /^\/learn(\/|$)/ },
  { feature: "referrals", label: "Referrals", href: "/referrals", paths: /^\/(referrals|ref)(\/|$)/ },
  { feature: "quests", label: "Quests", href: "/quests", paths: /^\/quests?(\/|$)/ },
  { feature: "campaigns", label: "Campaigns", href: "/campaigns", paths: /^\/campaigns?(\/|$)/ },
  { feature: "socialGraph", label: "Social Graph", href: "/social-graph", paths: /^\/social-graph(\/|$)/ },
  { feature: "ecosystemDapps", label: "Ecosystem Dapps", href: "/ecosystem-dapps", paths: /^\/ecosystem-dapps(\/|$)/ },
  { feature: "leaderboard", label: "Leaderboard", href: "/leaderboard", paths: /^\/leaderboard(\/|$)/ },
  { feature: "portalClaims", label: "Portal Claims", href: "/portal-claims", paths: /^\/portal-claims(\/|$)/ },
  { feature: "analytics", label: "Analytics", href: "/analytics", paths: /^\/analytics(\/|$)/ },
  { feature: "studio", label: "Nexura Studio", href: "/nexura-studio", paths: /^\/(nexura-studio|studio|studio-dashboard|user-dashboard|projects?|connect-discord)(\/|$)/ },
  { feature: "profile", label: "My Profile", href: "/profile", paths: /^\/profile(\/|$)/ },
  { feature: "achievements", label: "Achievements", href: "/achievements", paths: /^\/achievements(\/|$)/ },
  { feature: "levels", label: "Levels", href: "/levels", paths: /^\/levels(\/|$)/ },
  { feature: "connections", label: "X and Discord", href: "/profile", paths: /^\/(x|discord)(\/|$)/ },
];

type Access = readonly string[] | "all" | null | undefined;
const everything = (features: Access): features is "all" | null | undefined => !Array.isArray(features);
const CORE_PAGES = /^\/(home|docs(\/.*)?)?$/;

export const hasFeature = (features: Access, feature: TestAppFeature) =>
  everything(features) || features.includes(feature);

export const featureForPath = (pathname: string): TestAppFeature | null =>
  PAGES.find(p => p.paths.test(pathname.toLowerCase()))?.feature ?? null;

export const canSee = (features: Access, pathname: string) => {
  if (everything(features)) return true;
  const path = pathname.toLowerCase().replace(/\/+$/, "") || "/";
  const feature = featureForPath(path);
  return feature ? features.includes(feature) : CORE_PAGES.test(path);
};

export const grantedPages = (features: Access) =>
  PAGES.filter(p => p.feature !== "connections" && hasFeature(features, p.feature));
