import { Router } from "express";
import { getLeaderboard } from "@/controllers/app.controller";
import { fetchCampaigns } from "@/controllers/campaign.controller";
import adminRoutes from "./admin.routes.ts";
import campaignRoutes from "./campaign.routes.ts";
import hubRoutes from "./hub.routes.ts";
import questRoutes from "./quest.routes.ts";
import userRoutes from "./user.routes.ts";
import appRoutes from "./app.routes.ts";
import lessonRoutes from "./lesson.routes.ts";
import devAccessRoutes from "./devAccess.routes.ts";
import { devAccessGate } from "@/middlewares/devAccess.middleware";
import {
	fetchEcosystemDapps,
	fetchMiniQuests,
	fetchQuests,
} from "@/controllers/quest.controller.ts";
import { signIn } from "@/controllers/auth.controller";
import { verifyAdminTwoFactorLogin, ADMIN_TWO_FACTOR_PURPOSE } from "@/controllers/platformAccount.controller";
import { createAdmin, adminLogin, checkAdminSignInWallet, forgotAdminPassword, resetAdminPassword } from "@/controllers/admin.controller";
import { authenticateUser2, authenticateAdmin, authenticateUser } from "@/middlewares/auth.middleware";
import userHubRoutes from "./userHub.routes.ts";
import { studioGate } from "@/middlewares/studioGate";
import { socialGraphGate } from "@/middlewares/socialGraphGate";
import socialGraphRoutes from "./socialGraph.routes.ts";
import { attemptGuard, authIpLimiter, codeSendLimiter, publicReadLimiter, twoFactorAccount } from "@/middlewares/authGuard";
// import testSeedRoutes from "./test-seed.routes.ts";
import { confirmHubEmailValidation, validateHubEmail, adminConnectDiscord, discordAdminCallback, proveWallet } from "@/controllers/hub.auth.controller.ts";
import { tokenPricesUsd } from "@/utils/tokenPrices";
import { feedbackSync } from "@/controllers/feedback.controller";

const router = Router();

router
	.use(devAccessGate)
	.use("/dev-access", devAccessRoutes)
	.post("/feedback/sync/:action", feedbackSync)
	.get("/server-time", (_req, res) => {
		res.json({ serverTime: Date.now() });
	})
	.get("/token-prices", async (_req, res) => {
		res.json({ prices: await tokenPricesUsd() });
	})
  // Sign-in and code checks are rate limited and lock out after repeated wrong attempts (see authGuard)
  .post("/admin/register", authIpLimiter, attemptGuard("platform-register"), createAdmin)
  .post("/admin/wallet-proof", authIpLimiter, proveWallet)
  .post("/admin/sign-in/check", authIpLimiter, attemptGuard("platform-login-check"), checkAdminSignInWallet)
  .post("/admin/2fa/verify-login", authIpLimiter, attemptGuard("platform-2fa", twoFactorAccount(ADMIN_TWO_FACTOR_PURPOSE)), verifyAdminTwoFactorLogin)
  .post("/admin/login", authIpLimiter, attemptGuard("platform-login"), adminLogin)
  .post("/admin/forgot-password", codeSendLimiter, forgotAdminPassword)
  .post("/admin/reset-password", authIpLimiter, resetAdminPassword)
  .get("/admin/connect-discord", adminConnectDiscord)
  .get("/admin/discord/callback", discordAdminCallback)
  .post("/user/sign-in", authIpLimiter, signIn)
	.use("/", appRoutes)
	.use("/admin", authenticateAdmin, adminRoutes)
	.get("/ecosystem-quests", authenticateUser2, fetchEcosystemDapps)
	.get("/quests", authenticateUser2, fetchQuests)
	.get("/campaigns", authenticateUser2, fetchCampaigns)
	.use("/campaign", campaignRoutes)
  .get("/leaderboard", publicReadLimiter, authenticateUser2, getLeaderboard)
	.get("/quest/fetch-mini-quests", authenticateUser2, fetchMiniQuests)
  .use("/hub", studioGate, hubRoutes)
	.use("/user-hub", studioGate, userHubRoutes)
	.use("/quest", authenticateUser, questRoutes)
  .use("/lesson", lessonRoutes)
  .post("/hub-auth/validate-email", studioGate, codeSendLimiter, validateHubEmail)
	.post("/auth/confirm-hub-email-validation", studioGate, authIpLimiter, attemptGuard("hub-email-code"), confirmHubEmailValidation)
	.use("/graph", socialGraphGate, socialGraphRoutes)
	.use("/user", authenticateUser, userRoutes);

export default router;
