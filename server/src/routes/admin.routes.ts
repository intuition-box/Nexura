import { Router } from "express";
import { adminDevAccess } from "@/controllers/devAccess.controller";
import { listCoHostRefunds, markCoHostRefunded } from "@/controllers/coHost.controller";
import {
  checkPlatformProposal, createPlatformProposal, executePlatformProposal, getPlatformGovernance, getPlatformMe, getPlatformTeam, platformUsernameAvailable, changePlatformUsername,
  markPlatformNotificationsRead, useGovernanceInstead, voteOnPlatformProposal,
  checkStreakRestore, giftStreakMoved, streakRestoreHistory,
} from "@/controllers/platformGovernance.controller";
import {
  changeAdminPassword, disableAdminTwoFactor, enableAdminTwoFactor, linkNexuraDiscord, listNexuraDiscordServers, sendAdminPasswordCode, setupAdminTwoFactor,
} from "@/controllers/platformAccount.controller";
import {
  addAdmin,
  adminLogout,
  rewardXp,
  rewardXpBatch,
  banUser,
  unBanUser,
  getBannedUsers,
  createQuest,
  getAdmins,
  resendAdminInvite,
  deleteAdminInvite,
  getTasks,
  getUserSummary,
  getAdminLeaderboard,
  markTask,
  removeAdmin,
  manageAdmin,
  getStudioCampaigns,
  getXpHistory,
  deleteStudioCampaign,
  getDeletedStudioCampaigns,
  restoreStudioCampaign,
  permanentlyDeleteStudioCampaign,
  getAdminHubQuests,
  getAdminQuestDetail,
  getStudioQuests,
  getStudioLessons,
  searchUserXpHistory,
  publishAdminQuest,
  deleteQuestAdmin,
  deleteLessonAdmin,
  deleteStudioQuest,
  getDeletedStudioQuests,
  restoreStudioQuest,
  permanentlyDeleteStudioQuest,
  deleteStudioLesson,
  getDeletedStudioLessons,
  restoreStudioLesson,
  permanentlyDeleteStudioLesson,
  banCreator,
  unbanCreator,
  deleteCampaignAdmin,
  getBannedCreators,
  createEcosystemDapp,
  getEcosystemDapps,
  deleteEcosystemDapp,
  updateEcosystemDapp,
  publishEcosystemDapp,
  getLocationAnalytics,
} from "@/controllers/admin.controller";
import { deleteQuest, deleteSingleQuest, saveQuest, saveSingleQuest, publishSingleQuest, toggleQuestPublish } from "@/controllers/quest.controller";
import { discordAdminCallback, adminConnectDiscord, fetchChannels, fetchRoles, fetchServers } from "@/controllers/hub.auth.controller";
import { disconnectHubDiscord, completeHubDiscordConnect, getCampaign, getHub, saveCampaign, saveCampaignWithQuests, updateHub } from "@/controllers/hub.controller";
import {
  createLesson,
  deleteLesson,
  deleteMiniLesson,
  deleteQuestion,
  createQuestion,
  createMiniLesson,
  createVideoLesson,
  updateVideoLesson,
  deleteVideoLesson,
  getAllLessons,
  getAdminLessons,
  getLessonById,
  getLessonDetailsForAdmin,
  updateLesson,
  updateMiniLesson,
  updateQuestion,
  reorderLessonContent,
  publishLesson,
  unpublishLesson,
  updateQuestionIntro,
} from "@/controllers/lesson.controller";
import { upload } from "@/config/multer";
import { attachAdminCampaignHub, requireAdminSuperadmin } from "@/middlewares/auth.middleware";
import { publishAdminCampaign } from "@/controllers/adminCampaign.controller";
import { noPaymentRequired } from "@/controllers/adminPublish.controller";
import { adminListFeedback, adminMarkFeedbackSeen, adminReplyFeedback, adminSetFeedbackStatus } from "@/controllers/feedback.controller";
import { addCampaignAddress, closeCampaign, fetchHubCampaigns, recordCampaignRewardsWithdrawal, reopenCampaign } from "@/controllers/campaign.controller";

const router = Router();

router
  .get("/feedback", adminListFeedback)
  .post("/feedback/reply", adminReplyFeedback)
  .patch("/feedback/status", adminSetFeedbackStatus)
  .post("/feedback/seen", adminMarkFeedbackSeen)
  .post("/create-quest", createQuest)
  .post("/validate-task", markTask)
  .get("/location-analytics", getLocationAnalytics)
  // Team changes are governance proposals (/admin/governance), never one admin's direct action
  .post("/add-admin", useGovernanceInstead)
  .post("/restore-streak", giftStreakMoved)
  .get("/streak-restore/check", checkStreakRestore)
  .get("/streak-restore/history", streakRestoreHistory)
  .post("/resend-invite", resendAdminInvite)
  .delete("/delete-invite", useGovernanceInstead)
  .post("/logout", adminLogout)
  .post("/remove-admin", useGovernanceInstead)
  .post("/manage-admin", useGovernanceInstead)
  .get("/governance/team", getPlatformTeam)
  .get("/governance/me", getPlatformMe)
  .get("/governance/username-available", platformUsernameAvailable)
  .patch("/governance/username", changePlatformUsername)
  .post("/account/2fa/setup", setupAdminTwoFactor)
  .post("/account/2fa/enable", enableAdminTwoFactor)
  .post("/account/2fa/disable", disableAdminTwoFactor)
  .post("/account/password-code", sendAdminPasswordCode)
  .post("/account/password", changeAdminPassword)
  .get("/account/discord-servers", listNexuraDiscordServers)
  .post("/account/discord-link", requireAdminSuperadmin, linkNexuraDiscord)
  .get("/governance", getPlatformGovernance)
  .post("/governance/proposals", createPlatformProposal)
  .post("/governance/proposals/check", checkPlatformProposal)
  .post("/governance/proposals/:ref/vote", voteOnPlatformProposal)
  .post("/governance/proposals/:ref/execute", executePlatformProposal)
  .post("/governance/notifications/read", markPlatformNotificationsRead)
  .post("/reward-xp", requireAdminSuperadmin, rewardXp)
  .post("/reward-xp-batch", requireAdminSuperadmin, rewardXpBatch)
  .post("/search-xp-history", searchUserXpHistory)
  .post("/ban-user", banUser)
  .post("/unban-user", unBanUser)
  .post("/ban-creator", banCreator)
  .post("/unban-creator", unbanCreator)
  .get("/banned-creators", getBannedCreators)
  .get("/me", attachAdminCampaignHub, getHub)
  .post("/update-dapp-status", requireAdminSuperadmin, publishEcosystemDapp)
  .patch("/update-hub", requireAdminSuperadmin, attachAdminCampaignHub, upload.fields([{ name: "logo", maxCount: 1 }, { name: "document", maxCount: 1 }]), updateHub)
  .patch("/disconnect-discord", requireAdminSuperadmin, attachAdminCampaignHub, disconnectHubDiscord)
  .post("/complete-discord-connect", requireAdminSuperadmin, attachAdminCampaignHub, completeHubDiscordConnect)
  .post("/create-ecosystem-dapp", requireAdminSuperadmin, upload.single("logo"), createEcosystemDapp)
  .patch("/update-ecosystem-dapp", requireAdminSuperadmin, upload.single("logo"), updateEcosystemDapp)
  .get("/get-ecosystem-dapps", attachAdminCampaignHub, getEcosystemDapps)
  .delete("/delete-ecosystem-dapp", requireAdminSuperadmin, attachAdminCampaignHub, deleteEcosystemDapp)
  .get("/connect-discord", adminConnectDiscord)
  .get("/discord/callback", discordAdminCallback)
  .get("/get-campaigns", attachAdminCampaignHub, fetchHubCampaigns)
  .get("/get-campaign", attachAdminCampaignHub, getCampaign)
  .get("/get-roles", fetchRoles)
  .get("/get-channels", fetchChannels)
  .get("/get-servers", fetchServers)
  .patch("/save-campaign", requireAdminSuperadmin, attachAdminCampaignHub, upload.single("coverImage"), saveCampaign)
  .patch("/save-campaign-quests", requireAdminSuperadmin, attachAdminCampaignHub, upload.single("coverImage"), saveCampaignWithQuests)
  .patch("/add-campaign-address", requireAdminSuperadmin, attachAdminCampaignHub, addCampaignAddress)
  .patch("/publish-campaign", requireAdminSuperadmin, attachAdminCampaignHub, noPaymentRequired, publishAdminCampaign)
  .patch("/publish-quest", requireAdminSuperadmin, attachAdminCampaignHub, noPaymentRequired, publishAdminQuest)
  .patch("/toggle-quest-publish", requireAdminSuperadmin, attachAdminCampaignHub, toggleQuestPublish)
  .patch("/save-quest", requireAdminSuperadmin, attachAdminCampaignHub, upload.single("coverImage"), saveQuest)
  .patch("/publish-single-quest", requireAdminSuperadmin, attachAdminCampaignHub, noPaymentRequired, publishSingleQuest)
  .patch("/save-single-quest", requireAdminSuperadmin, attachAdminCampaignHub, upload.single("coverImage"), saveSingleQuest)
  .delete("/delete-campaign", requireAdminSuperadmin, attachAdminCampaignHub, deleteCampaignAdmin)
  .delete("/delete-quest", requireAdminSuperadmin, attachAdminCampaignHub, deleteQuest)
  .delete("/delete-single-quest", requireAdminSuperadmin, attachAdminCampaignHub, deleteSingleQuest)
  .delete("/delete-fraud-quest", requireAdminSuperadmin, deleteQuestAdmin)
  .delete("/delete-fraud-lesson", requireAdminSuperadmin, deleteLessonAdmin)
  .patch("/close-campaign", requireAdminSuperadmin, attachAdminCampaignHub, closeCampaign)
  .patch("/reopen-campaign", requireAdminSuperadmin, attachAdminCampaignHub, reopenCampaign)
  .patch("/record-campaign-rewards-withdrawal", requireAdminSuperadmin, attachAdminCampaignHub, recordCampaignRewardsWithdrawal)
  .post("/create-lesson", upload.fields([{ name: "coverImage", maxCount: 1 }, { name: "profileImage", maxCount: 1 }]), createLesson)
  .delete("/delete-lesson", deleteLesson)
  .patch("/update-lesson", upload.fields([{ name: "coverImage", maxCount: 1 }, { name: "profileImage", maxCount: 1 }]), updateLesson)
  .post("/create-mini-lesson", createMiniLesson)
  .patch("/update-mini-lesson", updateMiniLesson)
  .delete("/delete-mini-lesson", deleteMiniLesson)
  .post("/create-question", createQuestion)
  .patch("/update-question", updateQuestion)
  .delete("/delete-question", deleteQuestion)
  .post("/create-video-lesson", createVideoLesson)
  .patch("/update-video-lesson", updateVideoLesson)
  .delete("/delete-video-lesson", deleteVideoLesson)
  .patch("/reorder-lesson-content", reorderLessonContent)
  .patch("/publish-lesson", publishLesson)
  .patch("/unpublish-lesson", unpublishLesson)
  .patch("/update-question-intro", updateQuestionIntro)
  .get("/get-lesson-by-id", getLessonById)
  .get("/get-lesson-details", getLessonDetailsForAdmin)
  .get("/get-all-lessons", getAllLessons)
  .get("/get-admin-lessons", getAdminLessons)
  .get("/get-banned-users", getBannedUsers)
  .get("/get-xp-history", getXpHistory)
  .get("/get-admins", getAdmins)
  .get("/co-host-refunds", listCoHostRefunds)
  .post("/co-host-refunds/mark", requireAdminSuperadmin, markCoHostRefunded)
  .get("/dev-access", adminDevAccess("list"))
  .post("/dev-access/add", adminDevAccess("add"))
  .post("/dev-access/remove", adminDevAccess("remove"))
  .post("/dev-access/update", adminDevAccess("update"))
  .post("/dev-access/check-email", adminDevAccess("check"))
  .post("/dev-access/usage", adminDevAccess("usage-detail"))
  .get("/dev-access/history", adminDevAccess("history"))
  .get("/get-admin-quests", attachAdminCampaignHub, getAdminHubQuests)
  .get("/get-quest-detail", attachAdminCampaignHub, getAdminQuestDetail)
  .get("/get-quests", attachAdminCampaignHub, getTasks)
  .get("/user-summary", getUserSummary)
  .get("/leaderboard", getAdminLeaderboard)
  .get("/get-lessons", getStudioLessons)
  .get("/studio-campaigns", getStudioCampaigns)
  .get("/deleted-studio-campaigns", getDeletedStudioCampaigns)
  .delete("/studio-campaigns", deleteStudioCampaign)
  .patch("/restore-studio-campaign", restoreStudioCampaign)
  .delete("/permanent-studio-campaign", permanentlyDeleteStudioCampaign)
  .get("/studio-quests", getStudioQuests)
  .delete("/studio-quests", deleteStudioQuest)
  .get("/deleted-studio-quests", getDeletedStudioQuests)
  .patch("/restore-studio-quest", restoreStudioQuest)
  .delete("/permanent-studio-quest", permanentlyDeleteStudioQuest)
  .get("/studio-lessons", getStudioLessons)
  .delete("/studio-lessons", deleteStudioLesson)
  .get("/deleted-studio-lessons", getDeletedStudioLessons)
  .patch("/restore-studio-lesson", restoreStudioLesson)
  .delete("/permanent-studio-lesson", permanentlyDeleteStudioLesson);

export default router;
