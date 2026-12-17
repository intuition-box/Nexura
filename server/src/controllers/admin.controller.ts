import { updateAdminLastActivity } from "@/utils/adminActivityCron";
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import logger from "@/config/logger";
import { quest, miniQuest, campaignQuest } from "@/models/quests.model";
import { lesson, lessonCompleted, miniLesson, question, questionCompleted, videoLesson } from "@/models/lesson.model";
import { admin } from "@/models/admin.model";
import { BAD_REQUEST, INTERNAL_SERVER_ERROR, NOT_FOUND, NO_CONTENT, OK, UNAUTHORIZED, FORBIDDEN } from "@/utils/status.utils";
import { campaign as campaignModel, campaignCompleted, campaign } from "@/models/campaign.model";
import { EMAIL_RE, generateOTP, getRefreshToken, hashPassword, hubSessionTtl, JWT, passwordChangeMark, startOfDayUTC, updateLevel, validateQuestData } from "@/utils/utils";
import { sendAdminResetEmail, sendEmailToAdmin } from "@/utils/sendMail";
import { campaignQuestCompleted, ecosystemQuestCompleted, miniQuestCompleted, questCompleted } from "@/models/questsCompleted.models";
import { submission } from "@/models/submission.model";
import { user } from "@/models/user.model";
import { hub, hubAdmin, userHub, userHubAdmin } from "@/models/hub.model";
import { bannedUser } from "@/models/bannedUser.model";
import { ecosystemQuest } from "@/models/quests.model";
import { REDIS } from "@/utils/redis.utils";
import { revokeToken } from "@/models/revokedToken.model";
import { uploadImg } from "@/utils/img.utils";
import { xpLog } from "@/models/xpLog.model";
import { ADMIN_CAMPAIGN_SYSTEM_KEY } from "@/utils/adminCampaignHub";
import { withSubmissionCategory } from "@/controllers/quest.controller";
import { walletFromToken } from "@/utils/walletToken";
import { ADMIN_TWO_FACTOR_PURPOSE } from "@/controllers/platformAccount.controller";

const MAX_ADMIN_LEADERBOARD_LIMIT = 500;
const DEFAULT_ADMIN_LEADERBOARD_LIMIT = 500;

const parsePositiveInt = (value: unknown, fallback: number) => {
	if (typeof value !== "string") return fallback;
	const parsed = Number.parseInt(value, 10);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const normalizeLeaderboardLimit = (value: unknown) =>
	Math.min(parsePositiveInt(value, DEFAULT_ADMIN_LEADERBOARD_LIMIT), MAX_ADMIN_LEADERBOARD_LIMIT);

const normalizeAdminRole = (role: unknown): "superadmin" | "admin" =>
	role === "superadmin" ? "superadmin" : "admin";

const buildAdminInviteCode = () => generateOTP();
const isValidEmail = (value: string) => EMAIL_RE.test(value);

const formatAdminRecord = (record: {
	_id: unknown;
	username?: string | null;
	email: string;
	role: "superadmin" | "admin";
	createdAt?: Date;
	lastActivity?: Date | null;
	isOnline?: boolean;
	linkedWallet?: string | null;
}) => ({
	_id: record._id,
	name: record.username?.trim() || record.email.split("@")[0],
	username: record.username ?? undefined,
	email: record.email,
	role: record.role,
	createdAt: record.createdAt,
	lastActivity: record.lastActivity ?? null,
	isOnline: Boolean(record.isOnline),
	linkedWallet: record.linkedWallet ?? null,
});

const deriveBanTimestamp = (record: { _id: unknown; createdAt?: Date | string }) => {
  if (record.createdAt) {
    return record.createdAt;
  }

  const id = typeof record._id === "string" ? record._id : String(record._id);
  if (mongoose.Types.ObjectId.isValid(id)) {
    return new mongoose.Types.ObjectId(id).getTimestamp();
  }

  return null;
};

export const getLocationAnalytics = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { continent } = req.query as { continent?: string };

    if (!continent) {
      const data = await user.aggregate([
        {
          $group: {
            _id: "$location.continentCode",
            users: {
              $sum: 1,
            },
          },
        },
        {
          $project: {
            _id: 0,
            continentCode: "$_id",
            users: 1,
          },
        },
        {
          $sort: {
            users: -1,
          },
        },
      ]);

      res.status(OK).json({ message: "location analytics fetched", data });
      return;
    }

    const countries = await user.aggregate([
      {
        $match: {
          "location.continentCode": continent,
        },
      },
      {
        $group: {
          _id: "$location.country",
  
          users: {
            $sum: 1,
          },
        },
      },
      {
        $project: {
          _id: 0,

          country: "$_id",

          users: 1,
        },
      },
      {
        $sort: {
          users: -1,
        },
      },
    ]);

    res.status(OK).json({ message: "location analytics fetched", data: countries });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error getting location analytics" });
  }
};

export const publishEcosystemDapp = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { dappId, action }: { dappId: string, action?: "paused" | "active" } = req.body;

    if (!dappId) { 
      res.status(BAD_REQUEST).json({ error: "send the id for the dapp to be published" });
      return;
    }

    const dappToUpdate = await ecosystemQuest.findById(dappId);
    if (!dappToUpdate) { 
      res.status(NOT_FOUND).json({ error: "dapp id sent is invalid" });
      return;
    }

    dappToUpdate.status = action ?? "paused";
    dappToUpdate.published = action === "active" ? true : false;

    await dappToUpdate.save();

    res.status(OK).json({ message: "dapp has been updated" });
  } catch (error) { 
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error setting ecosystem dapp as active or paused" });
  }
}

const buildAdminAuthPayload = (record: {
  _id: unknown;
  username?: string | null;
  email: string;
  role: "superadmin" | "admin";
  createdAt?: Date;
  lastActivity?: Date | null;
  isOnline?: boolean;
  linkedWallet?: string | null;
}, ttl?: ReturnType<typeof hubSessionTtl>) => {
  const id = String(record._id);
  // "Keep me signed in" decides how long the session lasts, as in the Studio
  const accessToken = JWT.sign(id, ttl);
  const refreshToken = getRefreshToken(id);

  return {
    id,
    accessToken,
    refreshToken,
    admin: formatAdminRecord(record),
  };
};

export const deleteCampaignAdmin = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { id: campaignId } = req.query as unknown as { id: string };
    if (!campaignId) {
      res.status(BAD_REQUEST).json({ error: "campaign id is required" });
      return;
    }

    const campaignToBeDeleted = await campaign.exists({ _id: campaignId }).lean();
    if (!campaignToBeDeleted) {
      res.status(NOT_FOUND).json({ error: "campaign not found" });
      return;
    }

    await Promise.all([
      campaign.findByIdAndDelete(campaignId),
      campaignCompleted.deleteMany({ campaign: campaignId }),
      campaignQuestCompleted.deleteMany({ campaign: campaignId }),
      campaignQuest.deleteMany({ campaign: campaignId }),
    ]);

    res.status(OK).json({ message: "campaign deleted successfully" });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error deleting campaign" });
  }
}

export const deleteQuestAdmin = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const id = (req.query.id as string) || (req.body.id as string) || (req.body.questId as string);
    if (!id) {
      res.status(BAD_REQUEST).json({ error: "Quest ID is required" });
      return;
    }
    
    const exists = await quest.exists({ _id: id }).select("_id creator creatorModel").lean();
    if (!exists) {
      res.status(NOT_FOUND).json({ error: "quest not found" });
      return;
    }

    if (exists.creatorModel === "user") {
      const userHubFound = await userHub.findById(exists.creator).select("name").lean();

      if (!userHubFound) {
        res.status(NOT_FOUND).json({ error: "hub id attached to quest does not exist" });
        return;
      }

      await user.findByIdAndUpdate(userHubFound.userId, { $inc: { xp: -2000 } });
    }

    await Promise.all([
      quest.findByIdAndDelete(id),
      miniQuest.deleteMany({ quest: id }),
      miniQuestCompleted.deleteMany({ quest: id }),
      questCompleted.deleteMany({ quest: id }),
    ]);

    res.status(OK).json({ message: "quest deleted successfully" });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error deleting quest" });
  }
}

export const deleteLessonAdmin = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { id: lessonId } = req.query as { id: string };

    if (!lessonId) {
      res.status(BAD_REQUEST).json({ error: "lesson id is required" });
      return;
    }

    const lessonCreator = await lesson.findById(lessonId).select("creator creatorModel").lean();
    if (!lessonCreator) {
      res.status(NOT_FOUND).json({ error: "lesson to be deleted does not exists" });
      return;
    }

    if (lessonCreator.creatorModel === "user-hubs") {
      const userHubFound = await userHub.findById(lessonCreator.creator);

      if (!userHubFound) {
        res.status(NOT_FOUND).json({ error: "hub id attached to lesson does not exist" });
        return;
      }

      await user.updateOne({ username: userHubFound.name }, { $inc: { xp: -3500 } });
    }

    await Promise.all([
      lesson.deleteOne({ _id: lessonId }),
      miniLesson.deleteMany({ lesson: lessonId }),
      question.deleteMany({ lesson: lessonId }),
      videoLesson.deleteMany({ lesson: lessonId }),
      lessonCompleted.deleteMany({ lesson: lessonId }),
      questionCompleted.deleteMany({ lesson: lessonId }),
    ]);

    res.status(OK).json({ message: "lesson deleted" });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error deleting lesson" });
  }
};

export const createQuest = async (req: GlobalRequest, res: GlobalResponse) => {
	try {
		const { success } = validateQuestData(req.body);
		if (!success) {
			res
				.status(BAD_REQUEST)
				.json({ error: "send the correct data required to create a quest" });
			return;
		}

		const hubUserId = req.admin.hub;

		const createdHub = await hub.findById(hubUserId);
		if (!createdHub) {
			res
				.status(NOT_FOUND)
				.json({ error: "id associated with hub is invalid" });
			return;
    }

    await quest.create({ ...req.body, hub: createdHub._id });

		res.status(OK).json({ message: "quest created!" });
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error creating quest" });
	}
};

export const rewardXp = async (req: GlobalRequest, res: GlobalResponse) => {
	try {
    const { address, xp, type }: { address: string, xp: string, type: string } = req.body;

    const TYPES = ["wotw", "contest", "spotlight", "campaign", "quest"];

    if (!type || !TYPES.includes(type.toLowerCase())) {
      res.status(BAD_REQUEST).json({ error: `type should be either ${TYPES.join(", ")}` });
      return;
    }

		if (!address || !xp) {
			res.status(BAD_REQUEST).json({ error: "address and xp are required" });
			return;
    }

    const lowerAddress = address.toLowerCase();

		const xpAmount = parseInt(xp, 10);
		const userExists = await user.findOne({ address: lowerAddress });

    if (userExists) {
      const level = await updateLevel(userExists);

      await user.updateOne({ address: lowerAddress }, { $inc: { xp: xpAmount, eventsWon: 1 }, $set: { level } });
			await (xpLog as any).create({
				address: lowerAddress,
				amount: xpAmount,
				status: "success",
        type,
				username: userExists.username,
				adminId: req.id ? new mongoose.Types.ObjectId(req.id) : undefined
      });

		} else {
			await (xpLog as any).create({
				address: lowerAddress,
        amount: xpAmount,
				status: "failed",
				type,
				adminId: req.id ? new mongoose.Types.ObjectId(req.id) : undefined
			});
			res.status(NOT_FOUND).json({ error: "user not found" });
			return;
		}

		res.status(OK).json({ message: "xp rewarded" });
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "Internal Server Error" });
	}
};

const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const MAX_BATCH_WALLETS = 500;

export const rewardXpBatch = async (req: GlobalRequest, res: GlobalResponse) => {
	try {
		const { addresses, xp, type }: { addresses: unknown; xp: unknown, type: string } = req.body;

		if (!Array.isArray(addresses) || addresses.length === 0) {
			res.status(BAD_REQUEST).json({ error: "addresses must be a non-empty array" });
			return;
    }

    const TYPES = ["wotw", "contest", "spotlight", "campaign", "quest"];

    if (!type || !TYPES.includes(type.toLowerCase())) {
      res.status(BAD_REQUEST).json({ error: `type should be either ${TYPES.join(", ")}` });
      return;
    }

		if (addresses.length > MAX_BATCH_WALLETS) {
			res.status(BAD_REQUEST).json({ error: `max ${MAX_BATCH_WALLETS} wallets per batch` });
			return;
		}

		const xpAmount = typeof xp === "number" ? xp : typeof xp === "string" ? parseInt(xp, 10) : NaN;
		if (!Number.isFinite(xpAmount) || xpAmount <= 0) {
			res.status(BAD_REQUEST).json({ error: "xp must be a positive number" });
			return;
		}

		const invalid: string[] = [];
		const seen = new Set<string>();
		const normalized: string[] = [];
		for (const raw of addresses) {
			if (typeof raw !== "string") continue;
			const trimmed = raw.trim();
			if (!trimmed) continue;
			if (!EVM_ADDRESS_RE.test(trimmed)) {
				invalid.push(trimmed);
				continue;
			}
			const lower = trimmed.toLowerCase();
			if (seen.has(lower)) continue;
			seen.add(lower);
			normalized.push(lower);
		}

		if (normalized.length === 0) {
			res.status(OK).json({
				message: "no valid addresses",
				rewarded: 0,
				notFound: 0,
				invalid,
				xp: xpAmount,
			});
			return;
		}

		const existing = await user.find({ address: { $in: normalized } }, { address: 1, username: 1 }).lean();
    const matched: {address: string, username: string}[] = [];
		const notFound: {address: string, username: string | undefined}[] = [];

    const logs: any[] = [];
    const ids = [];
    const adminObjId = req.id ? new mongoose.Types.ObjectId(req.id) : undefined;

    for (const addr of normalized) {
      const existingUser = existing.find((u) => u.address === addr);
      if (existingUser) {
        matched.push(existingUser);
        ids.push(existingUser._id);
        logs.push({
          address: existingUser.address,
  				username: existingUser.username,
  				amount: xpAmount,
  				status: "success",
  				type,
  				adminId: adminObjId
  			});
      } else {
        notFound.push({ address: addr, username: undefined });
      }
    }

		for (const nf of notFound) {
			logs.push({
        address: nf.address,
				username: nf.username,
				amount: xpAmount,
				status: "failed",
				type,
				adminId: adminObjId
			});
		}

		if (logs.length > 0) {
			await xpLog.insertMany(logs);
		}

		if (matched.length > 0) {
			await user.updateMany(
				{ _id: { $in: ids } },
				{ $inc: { xp: xpAmount, eventsWon: 1 } },
			);
		}

		res.status(OK).json({
			message: "batch xp rewarded",
			rewarded: matched.length,
			notFound: notFound.length,
			notFoundAddresses: notFound,
			invalid,
			xp: xpAmount,
		});
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error performing batch xp reward" });
	}
};

export const banUser = async (req: GlobalRequest, res: GlobalResponse) => {
	try {
		const { userId }: { userId: string } = req.body;

		const userExists = await user.findById(userId).lean();
		if (!userExists) {
			res.status(NOT_FOUND).json({ error: "user does not exist" });
			return;
		}

		await submission.updateMany({ user: userId }, { status: "banned" });
		await bannedUser.create({ userId, walletAddress: userExists.address });

		res.status(OK).json({ message: "user banned" });
	} catch (error) {
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error banning user" });
	}
}

export const getAdmins = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const records = await admin.find().sort({ createdAt: -1 }).lean();
    const admins = records.filter((record) => record.verified).map(formatAdminRecord);
    const pendingInvites = records
      .filter((record) => !record.verified)
      .map((record) => ({
        _id: record._id,
        email: record.email,
        role: record.role,
        createdAt: record.createdAt,
      }));
    const currentAdmin = records.find((record) => record._id.toString() === req.id);

    res.status(OK).json({
      message: "admins fetched",
      admins,
      pendingInvites,
      currentAdmin: currentAdmin ? formatAdminRecord(currentAdmin) : null,
    });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching admins" });
  }
};

export const adminLogout = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { token } = req;

    await revokeToken(token!);

    res.clearCookie("refreshToken");

    res.status(OK).json({ message: "admin logged out" });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error logging out admin" });
  }
};

export const removeAdmin = async (req: GlobalRequest, res: GlobalResponse) => {
  try {

    if (req.role !== "superadmin") {
      res.status(UNAUTHORIZED).json({ error: "only superadmin can remove admins" });
      return;
    }

		const { email }: { email: string } = req.body;
		if (!email) {
			res.status(BAD_REQUEST).json({ error: "send admin email" });
			return;
    }

		const adminExists = await admin.exists({ email });
		if (!adminExists) {
			res.status(NOT_FOUND).json({ error: "admin does not exist" });
			return;
		}

		if (adminExists._id.toString() === req.id) {
			res.status(BAD_REQUEST).json({ error: "you cannot remove your own account" });
			return;
		}

		await admin.findOneAndDelete({ email });

		res.status(OK).json({ message: "admin removed" });
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error removing admin" });
	}
}

export const addAdmin = async (req: GlobalRequest, res: GlobalResponse) => {
  try {

    if (req.role !== "superadmin") {
      res.status(UNAUTHORIZED).json({ error: "only superadmin can add admins" });
      return;
    }

		const { email, role, clientUrl }: { email: string, role: "superadmin" | "admin", clientUrl?: string } = req.body;
		if (!email) {
			res.status(BAD_REQUEST).json({ error: "send admin email" });
			return;
		}

		const normalizedEmail = email.trim().toLowerCase();
		if (!isValidEmail(normalizedEmail)) {
			res.status(BAD_REQUEST).json({ error: "send a valid admin email" });
			return;
		}

		const normalizedRole = normalizeAdminRole(role);
		const existingAdmin = await admin.findOne({ email: normalizedEmail });
		if (existingAdmin?.verified) {
			res.status(BAD_REQUEST).json({ error: "admin with email exists" });
			return;
		}

		const code = buildAdminInviteCode();
		if (existingAdmin) {
			existingAdmin.role = normalizedRole;
			existingAdmin.code = code;
			await existingAdmin.save();
		} else {
			const newAdmin = new admin({
				email: normalizedEmail,
				role: normalizedRole,
				code,
				verified: false,
			});
			await newAdmin.save();
		}

		await sendEmailToAdmin(normalizedEmail, code, clientUrl);

		res.status(OK).json({ message: "otp sent" });
	} catch (error) {
		console.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error adding admin" });
	}
}

export const resendAdminInvite = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    if (req.role !== "superadmin") {
      res.status(UNAUTHORIZED).json({ error: "only superadmin can resend admin invites" });
      return;
    }

    const { inviteId, clientUrl }: { inviteId?: string; clientUrl?: string } = req.body;
    if (!inviteId) {
      res.status(BAD_REQUEST).json({ error: "inviteId is required" });
      return;
    }

    const pendingAdmin = await admin.findOne({ _id: inviteId, verified: false });
    if (!pendingAdmin) {
      res.status(NOT_FOUND).json({ error: "pending invite does not exist" });
      return;
    }

    pendingAdmin.code = buildAdminInviteCode();
    await pendingAdmin.save();
    await sendEmailToAdmin(pendingAdmin.email, pendingAdmin.code, clientUrl);

    res.status(OK).json({ message: "admin invite resent" });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error resending admin invite" });
  }
};

export const deleteAdminInvite = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    if (req.role !== "superadmin") {
      res.status(UNAUTHORIZED).json({ error: "only superadmin can delete admin invites" });
      return;
    }

    const inviteId = typeof req.query.id === "string" ? req.query.id : "";
    if (!inviteId) {
      res.status(BAD_REQUEST).json({ error: "invite id is required" });
      return;
    }

    const pendingAdmin = await admin.findOneAndDelete({ _id: inviteId, verified: false });
    if (!pendingAdmin) {
      res.status(NOT_FOUND).json({ error: "pending invite does not exist" });
      return;
    }

    res.status(OK).json({ message: "admin invite deleted" });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error deleting admin invite" });
  }
};

/**
 * POST /admin/sign-in/check { email, password, walletAddress }: whether the connected wallet can open
 * the account. Answers only for a correct password, like the Studio's /hub/sign-in/check.
 */
export const checkAdminSignInWallet = async (req: GlobalRequest, res: GlobalResponse) => {
	try {
		const { email, password, walletAddress } = req.body ?? {};
		const found = await admin.findOne({ email: String(email ?? "").trim() });
		if (!found?.password || !(await bcrypt.compare(String(password ?? ""), found.password))) {
			res.status(BAD_REQUEST).json({ status: "unknown" });
			return;
		}
		if (!walletAddress) { res.status(OK).json({ status: "walletRequired" }); return; }
		const linked = found.linkedWallet;
		if (!linked || linked.toLowerCase() === String(walletAddress).toLowerCase()) { res.status(OK).json({ status: "ok" }); return; }
		res.status(OK).json({ status: "wrongWallet", error: "Switch to the wallet linked to this account to sign in." });
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "couldn't check the wallet" });
	}
};

export const adminLogin = async (req: GlobalRequest, res: GlobalResponse) => {
	try {
		const { email, password }: { email: string; password: string } = req.body;

		const adminExists = await admin.findOne({ email });
		if (!adminExists) {
			res.status(BAD_REQUEST).json({ error: "invalid credentials" });
			return;
		}

		const passwordCorrect = await bcrypt.compare(password, adminExists.password ?? "");
		if (!passwordCorrect) {
			res.status(BAD_REQUEST).json({ error: "invalid credentials" });
			return;
    }

		// Wallet-locked sign-in, as in the Studio: the wallet proven by its token (one signature when it
		// connected) must be the one linked to the account. The first wallet used is linked.
		const walletAddress = await walletFromToken(req.body?.walletToken);
		const linked = adminExists.linkedWallet ?? null;
		if (!walletAddress) {
			res.status(FORBIDDEN).json({ error: linked ? "Connect the wallet linked to this account to sign in." : "Connect your wallet to sign in.", walletRequired: true });
			return;
		}
		if (linked && walletAddress.toLowerCase() !== linked.toLowerCase()) {
			res.status(FORBIDDEN).json({ error: "Switch to the wallet linked to this account to sign in.", wrongWallet: true });
			return;
		}
		if (!linked) {
			if (await admin.exists({ _id: { $ne: adminExists._id }, linkedWallet: walletAddress.toLowerCase() })) {
				res.status(FORBIDDEN).json({ error: "This wallet is already linked to another admin. Connect your own wallet.", wrongWallet: true });
				return;
			}
			adminExists.linkedWallet = walletAddress.toLowerCase();
			await adminExists.save();
		}

		// 2-step verification, as in the Studio: the session is only issued after a Google Authenticator code
		if (adminExists.twoFactorEnabled) {
			res.status(OK).json({ twoFactorRequired: true, twoFactorToken: JWT.signFor(adminExists._id.toString(), ADMIN_TWO_FACTOR_PURPOSE, "10m") });
			return;
		}

    const { id, accessToken, refreshToken, admin: authAdmin } = buildAdminAuthPayload(adminExists.toObject(), hubSessionTtl(req.body?.remember));

		req.id = id;

		res.cookie("refreshToken", refreshToken, {
			httpOnly: true,
			secure: true,
			maxAge: 30 * 24 * 60 * 60 * 1000,
		});

    // Update admin activity on login
    updateAdminLastActivity(id);
		res.status(OK).json({
      message: "admin logged in",
      accessToken,
      admin: authAdmin,
    });
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching tasks" });
	}
};

export const createAdmin = async (req: GlobalRequest, res: GlobalResponse) => {
	try {
		const { password, email, code, username, name }: {
      username?: string;
      name?: string;
      password: string;
      code: string;
      email: string;
    } = req.body;
    const resolvedUsername = (username || name || "").trim();

		if (!password || !email || !resolvedUsername || !code) {
			res.status(BAD_REQUEST).json({ error: "send the required details" });
			return;
		}

		const semiAdmin = await admin.findOne({ email, verified: false });
		if (!semiAdmin) {
			res.status(NOT_FOUND).json({ error: "email is invalid or admin has been verified. contact master admin if issue persists" });
			return;
		}

		if (code !== semiAdmin.code) {
			res.status(UNAUTHORIZED).json({ error: "code sent is invalid" });
			return;
		}

		// As in Studio sign-up, the wallet proven here is the only one that can sign in to this account
		const walletAddress = await walletFromToken(req.body?.walletToken);
		if (!walletAddress) {
			res.status(UNAUTHORIZED).json({ error: "Connect and verify your wallet to finish setting up your account.", walletRequired: true });
			return;
		}
		if (await admin.exists({ _id: { $ne: semiAdmin._id }, linkedWallet: walletAddress.toLowerCase() })) {
			res.status(BAD_REQUEST).json({ error: "This wallet is already linked to another admin. Connect your own wallet.", wrongWallet: true });
			return;
		}

		const hashedPassword = await hashPassword(password);

		semiAdmin.verified = true;
		semiAdmin.password = hashedPassword;
		semiAdmin.username = resolvedUsername;
		semiAdmin.code = "";
		semiAdmin.linkedWallet = walletAddress.toLowerCase();

    await semiAdmin.save();

    const { id, accessToken, refreshToken, admin: authAdmin } = buildAdminAuthPayload(semiAdmin.toObject());

		req.id = id;

		res.cookie("refreshToken", refreshToken, {
			httpOnly: true,
			secure: true,
			maxAge: 30 * 24 * 60 * 60 * 1000,
		});

		res.status(OK).json({
      message: "admin verified",
      accessToken,
      admin: authAdmin,
    });
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching tasks" });
	}
};

export const getAdminQuestDetail = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const id = (req.query.id as string) || (req.body.id as string) || (req.body.questId as string);
    if (!id) {
      res.status(BAD_REQUEST).json({ error: "Quest ID is required" });
      return;
    }

    const found = await quest.findById(id).lean();
    if (!found) {
      res.status(NOT_FOUND).json({ error: "quest not found" });
      return;
    }

    const now = new Date();
    const parseDate = (val: unknown): Date | null => {
      if (!val) return null;
      const d = new Date(val as string | Date);
      return isNaN(d.getTime()) ? null : d;
    };

    const s = parseDate(found.starts_at);
    const e = parseDate(found.ends_at);
    let temporalStatus = found.status ?? "Active";
    if (e && e <= now) temporalStatus = "Ended";
    else if (s && s > now) temporalStatus = "Scheduled";
    else if (found.status !== "Save") temporalStatus = "Active";

    // Mini-quests for single (featured/daily) quests live in their own collection
    // linked by { quest }. Map each into the task shape the dashboard editor expects,
    // returning a `type` string that round-trips through its typeToTag() back to the
    // stored tag so the task renders correctly and can be deleted.
    const tagToType: Record<string, string> = {
      "comment-x": "Comment on our X post",
      "follow-x": "Follow us on X",
      "create-post": "Create a Post",
      "join-discord": "Join Us On Discord",
      "acquire-role-discord": "Acquire a Role (Discord)",
      "send-message-discord": "Send Message in Channel (Discord)",
      portal: "Check Out the Portal Claims",
      relic: "Relic Checker",
      "i-trust": "I Trust",
      "i-collaborated": "I Collaborated",
      "i-interact": "I Interacted",
      "i-follow": "I Follow",
      feedback: "Give Feedback",
      "trust-name": "Own a TNS Name",
    };
    const platformFromCategory = (category?: string) => {
      if (category === "twitter") return "Twitter";
      if (category === "discord") return "Discord";
      return "";
    };

    const miniQuests = await miniQuest.find({ quest: found._id }).lean();
    const questTasks = miniQuests.map((t: any) => ({
      _id: String(t._id),
      type: tagToType[t.tag as string] || "others",
      platform: platformFromCategory(t.category),
      handleOrUrl: t.link || "",
      description: t.text || "",
      evidence: "",
      validation: "Manual Validation",
      verificationMode: t.verificationMode || "",
      roleId: t.roleId || "",
      channelId: t.channelId || "",
      guildId: t.guildId || "",
    }));

    res.status(OK).json({
      quest: {
        _id: String(found._id),
        title: found.title || "",
        description: found.description || found.project_name || "",
        status: temporalStatus,
        category: found.category ?? "seasonal",
        starts_at: found.starts_at ?? null,
        ends_at: found.ends_at ?? null,
        reward: found.reward ?? 0,
        page: (found as any).page ?? "",
        projectCoverImage: found.projectCoverImage || found.project_image || "",
        tasks: questTasks,
      },
    });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching quest detail" });
  }
};

export const getAdminHubQuests = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const adminHub = req.admin?.hub ? String(req.admin.hub) : null;
    if (!adminHub) {
      res.status(BAD_REQUEST).json({ error: "admin has no associated hub" });
      return;
    }

    const quests = await quest
      // Include legacy/global quests (no hub — created before hubs existed) alongside
      // this admin's hub quests, so the old featured/daily quests still show.
      .find({
        status: { $ne: "Deleted" },
        $or: [{ hub: adminHub }, { hub: { $exists: false } }, { hub: null }],
      })
      .sort({ createdAt: -1 })
      .lean();

    const now = new Date();
    const parseDate = (val: unknown): Date | null => {
      if (!val) return null;
      const d = new Date(val as string | Date);
      return isNaN(d.getTime()) ? null : d;
    };

    const getStatus = (q: any) => {
      if (q.status === "Save") return "Save";
      if (q.status === "Deleted") return "Deleted";
      if (q.status === "Ended") return "Ended";
      const s = parseDate(q.starts_at);
      const e = parseDate(q.ends_at);
      if (e && e <= now) return "Ended";
      if (s && s > now) return "Scheduled";
      return "Active";
    };

    const normalized = quests.map((q: any) => ({
      _id: String(q._id),
      title: q.title || "",
      description: q.description || q.project_name || "",
      projectCoverImage: q.projectCoverImage || "",
      category: q.category || "seasonal",
      status: getStatus(q),
      starts_at: q.starts_at ?? null,
      ends_at: q.ends_at ?? null,
      reward: q.reward ?? 0,
      page: q.page ?? "",
    }));

    res.status(OK).json({ quests: normalized });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching admin hub quests" });
  }
};

export const getTasks = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    // Submissions persist `hub` as a string (the hub's ObjectId stringified)
    // â€” see quest.controller.ts:793. Match the admin's resolved hub instead
    // of the historical "nexura-hub" placeholder so multi-hub campaigns'
    // submissions actually surface in the dashboard.
    const adminHub = req.admin?.hub ? String(req.admin.hub) : null;
    if (!adminHub) {
      res.status(BAD_REQUEST).json({ error: "admin has no associated hub" });
      return;
    }

    const rawTasks = await submission
      .find({ hub: adminHub })
      .lean()
      .sort({ createdAt: 1 });

    const pendingTasks = await withSubmissionCategory(rawTasks);

    res.status(OK).json({ message: "submitted tasks fetched", pendingTasks });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching tasks" });
  }
};

export const getXpHistory = async (req: GlobalRequest, res: GlobalResponse) => {
	try {
		// Only the fields the XP History page shows; the full log is large
		const history = await xpLog.find({}, { address: 1, username: 1, amount: 1, status: 1, type: 1, timestamp: 1 }).sort({ timestamp: -1 }).lean();
		res.status(OK).json({ history });
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching xp history" });
	}
};

export const restoreUserStreak = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { address, streak } = req.body;
    if (!address || !streak) {
      res.status(BAD_REQUEST).json({ error: "address and streak is required" });
      return;
    }

    const lowerAddress = address.toLowerCase();

    const streakUser = await user.findOne({ address: lowerAddress });
    if (!streakUser) {
      res.status(NOT_FOUND).json({ error: "user not found" });
      return;
    }

    const today = startOfDayUTC();

    const todaysDate = today.toISOString().split("T")[0] as string;

    streakUser.lastSignInDate = todaysDate;
    streakUser.streak = streak;

    if (streakUser.longestStreak < streakUser.streak) {
      streakUser.longestStreak = streak;
    }

    await streakUser.save();

    res.status(OK).json({ message: "streak restored" });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error restoring xp streak" });
  }
}

export const searchUserXpHistory = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { address, username } = req.query;
    if (!address && !username) {
      res.status(BAD_REQUEST).json({ error: "address or username query parameter is required" });
      return;
    }

    let query: any = {};
    if (address) {
      query.address = String(address).trim().toLowerCase();
    }
    if (username) {
      query.username = { $regex: String(username).trim().slice(0, 64).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    }

    const history = await xpLog.find(query).sort({ timestamp: -1 }).limit(100).lean();

    res.status(OK).json({ history });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error searching user xp history" });
  }
}

export const getBannedUsers = async (req: GlobalRequest, res: GlobalResponse) => {
	try {
		const bannedUsers = (await bannedUser.find().sort({ createdAt: -1 }).lean()).map((entry) => ({
      ...entry,
      bannedAt: deriveBanTimestamp(entry),
    }));

		res.status(OK).json({ message: "banned users fetched", bannedUsers });
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching tasks" });
	}
};

export const forgotAdminPassword = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { email, clientUrl }: { email?: string; clientUrl?: string } = req.body;
    if (!email) {
      res.status(BAD_REQUEST).json({ error: "email is required" });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      res.status(BAD_REQUEST).json({ error: "send a valid admin email" });
      return;
    }

    const adminExists = await admin.findOne({ email: normalizedEmail, verified: true }).lean();
    if (!adminExists) {
      res.status(NOT_FOUND).json({ error: "email associated with admin is invalid or does not exist" });
      return;
    }

    // A reset-only token: it can't be used as a session, and a session token can't reset a password
    const token = JWT.signFor(adminExists._id.toString(), "admin-reset", "10m");
    await sendAdminResetEmail(normalizedEmail, token, clientUrl);

    res.status(OK).json({ message: "password reset email sent!" });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "Error sending admin password reset email" });
  }
};

export const resetAdminPassword = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { token, password } = req.body as { token?: string; password?: string };

    if (!token || !password) {
      res.status(BAD_REQUEST).json({ error: "send token and password" });
      return;
    }

    const accessTokenUsed = await REDIS.get(`admin-reset-access-token:${token}`);
    if (accessTokenUsed) {
      res.status(BAD_REQUEST).json({ error: "access token already used, request a new one to change your password" });
      return;
    }

    let id: string;
    let issuedAt: number;
    try {
      ({ id, issuedAt } = await JWT.verifyFor(token, "admin-reset"));
    } catch {
      res.status(BAD_REQUEST).json({ error: "this reset link is invalid or has expired, request a new one" });
      return;
    }
    const adminExists = await admin.findOne({ _id: id, verified: true });

    if (!adminExists) {
      res.status(BAD_REQUEST).json({ error: "id associated with admin is invalid" });
      return;
    }

    // Works once: after a password change, links issued before it no longer do (even if Redis is down)
    const changedAt = (adminExists as any).passwordChangedAt ? new Date((adminExists as any).passwordChangedAt).getTime() : 0;
    if (changedAt && issuedAt < changedAt) {
      res.status(BAD_REQUEST).json({ error: "access token already used, request a new one to change your password" });
      return;
    }

    adminExists.password = await hashPassword(password);
    // Signs out every other session
    (adminExists as any).passwordChangedAt = new Date(Math.max(passwordChangeMark().getTime(), issuedAt + 1000));
    await adminExists.save();

    await REDIS.set({ key: `admin-reset-access-token:${token}`, data: { token }, ttl: 10 * 60 });

    // No session here: signing in still needs the linked wallet and the 2FA code
    res.status(OK).json({ message: "admin password reset successful! sign in with your new password", signInRequired: true });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "Error resetting admin password" });
  }
};

export const getUserSummary = async (_req: GlobalRequest, res: GlobalResponse) => {
	try {
		const totalUsers = await user.countDocuments();
		res.status(OK).json({ message: "user summary fetched", totalUsers });
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching user summary" });
	}
};

export const getAdminLeaderboard = async (req: GlobalRequest, res: GlobalResponse) => {
	try {
		const page = parsePositiveInt(req.query.page, 1);
		const limit = normalizeLeaderboardLimit(req.query.limit);
		const skip = (page - 1) * limit;

		const totalUsers = await user.countDocuments();
		const totalPages = totalUsers === 0 ? 1 : Math.ceil(totalUsers / limit);

		const items = await user
			.find()
			.sort({ xp: -1, trustClaimed: -1, _id: 1 })
			.select("_id address username profilePic eventsWon createdAt lessonsCompleted xp level questsCompleted campaignsCompleted noOfMints")
			.lean();

		const leaderboardItems = items.map((entry, index) => ({
			...entry,
			rank: index + 1,
		}));

		res.status(OK).json({
			message: "admin leaderboard fetched",
			items: leaderboardItems,
			totalUsers,
			totalPages,
			page,
			limit,
		});
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching admin leaderboard" });
	}
};

export const banCreator = async (req: GlobalRequest, res: GlobalResponse) => {
	try {
		const { creatorId }: { creatorId: string } = req.body;

		if (!creatorId) {
			res.status(BAD_REQUEST).json({ error: "creator id is required" });
			return;
		}

		// Try to find the creator as a user-hub first, then as a project hub
		let ownerId: string | null = null;
		let ownerAddress: string | null = null;

		// Check user-hubs
		const userHubDoc = await userHub.findById(creatorId).lean();
		if (userHubDoc) {
			// Find the user-hub admin
			const uha = await userHubAdmin.findOne({ hub: creatorId }).lean();
			if (uha) {
				ownerId = uha._id.toString();
				ownerAddress = uha.email; // use email as identifier for non-wallet accounts
			}
		}

		// Check project hubs
		if (!ownerId) {
			const hubDoc = await hub.findById(creatorId).lean();
			if (hubDoc) {
				// Find the hub admin
				const ha = await hubAdmin.findOne({ hub: creatorId }).lean();
				if (ha) {
					ownerId = ha._id.toString();
					ownerAddress = ha.email || "";
				}
			}
		}

		if (!ownerId) {
			res.status(NOT_FOUND).json({ error: "creator not found" });
			return;
		}

		// Skip if already banned
		const alreadyBanned = await bannedUser.findOne({ userId: ownerId }).lean();
		if (alreadyBanned) {
			res.status(BAD_REQUEST).json({ error: "creator is already banned" });
			return;
		}

		await (bannedUser as any).create({ userId: ownerId, walletAddress: ownerAddress });
		res.status(OK).json({ message: "creator banned" });
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error banning creator" });
	}
};

export const unbanCreator = async (req: GlobalRequest, res: GlobalResponse) => {
	try {
		const { creatorId }: { creatorId: string } = req.body;

		if (!creatorId) {
			res.status(BAD_REQUEST).json({ error: "creator id is required" });
			return;
		}

		// Resolve creator to ownerId (same logic as banCreator)
		let ownerId: string | null = null;

		const userHubDoc = await userHub.findById(creatorId).lean();
		if (userHubDoc) {
			const uha = await userHubAdmin.findOne({ hub: creatorId }).lean();
			if (uha) ownerId = uha._id.toString();
		}

		if (!ownerId) {
			const hubDoc = await hub.findById(creatorId).lean();
			if (hubDoc) {
				const ha = await hubAdmin.findOne({ hub: creatorId }).lean();
				if (ha) ownerId = ha._id.toString();
			}
		}

		if (!ownerId) {
			// Try direct lookup in bannedUser
			ownerId = creatorId;
		}

		const banned = await bannedUser.findOne({ userId: ownerId }).lean();
		if (!banned) {
			res.status(BAD_REQUEST).json({ error: "creator is not banned" });
			return;
		}

		await bannedUser.findOneAndDelete({ userId: ownerId });
		res.status(OK).json({ message: "creator unbanned" });
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error unbanning creator" });
	}
};

export const getBannedCreators = async (_req: GlobalRequest, res: GlobalResponse) => {
	try {
		const banned = await bannedUser.find({}).sort({ createdAt: -1 }).lean();
		const adminIds = banned.map(b => b.userId);

		// Resolve admin IDs to hub IDs for frontend comparison
		const [userHubAdmins, projectHubAdmins] = await Promise.all([
			userHubAdmin.find({ _id: { $in: adminIds } }).select("hub").lean(),
			hubAdmin.find({ _id: { $in: adminIds } }).select("hub").lean(),
		]);

		const hubIds = new Set<string>();
		for (const a of userHubAdmins) { if (a.hub) hubIds.add(String(a.hub)); }
		for (const a of projectHubAdmins) { if (a.hub) hubIds.add(String(a.hub)); }

		res.status(OK).json({ bannedCreatorIds: [...hubIds] });
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching banned creators" });
	}
};

export const unBanUser = async (req: GlobalRequest, res: GlobalResponse) => {
	try {
		const { userId }: { userId: string } = req.body;

		const bannedUserExists = await bannedUser.findById(userId).lean();
		if (!bannedUserExists) {
			res.status(BAD_REQUEST).json({ error: "banned user does not exist" });
			return;
		}

		await bannedUser.findByIdAndDelete(userId);
		await submission.updateMany({ user: bannedUserExists.userId }, { status: "pending" });

		res.status(OK).json({ message: "user unbanned" });
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching tasks" });
	}
};

export const manageAdmin = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    if (req.role !== "superadmin") {
      res.status(UNAUTHORIZED).json({ error: "only superadmin can manage other admins" });
      return;
    }

    const { action, adminId, adminName, newRole }: {
      action: "update_role" | "demote" | "revoke";
      adminId?: string;
      adminName?: string;
      newRole?: string;
    } = req.body;

    if (!action) {
      res.status(BAD_REQUEST).json({ error: "action is required" });
      return;
    }

    // Find target admin by ID or username
    const targetAdmin = adminId
      ? await admin.findById(adminId)
      : adminName
      ? await admin.findOne({ username: adminName })
      : null;

    if (!targetAdmin) {
      res.status(NOT_FOUND).json({ error: "admin not found" });
      return;
    }

    // Prevent acting on yourself regardless of how the target was identified
    if (targetAdmin._id.toString() === req.id) {
      res.status(BAD_REQUEST).json({ error: "you cannot manage your own account" });
      return;
    }

    if (action === "update_role") {
      const allowed = ["superadmin", "admin"];
      if (!newRole || !allowed.includes(newRole)) {
        res.status(BAD_REQUEST).json({ error: `newRole must be one of: ${allowed.join(", ")}` });
        return;
      }

      targetAdmin.role = newRole as "superadmin" | "admin";
      await targetAdmin.save();

      res.status(OK).json({ message: `admin role updated to ${newRole}` });
      return;
    }

    if (action === "demote") {
      targetAdmin.role = "admin";
      await targetAdmin.save();

      res.status(OK).json({ message: "admin demoted to admin role" });
      return;
    }

    if (action === "revoke") {
      await admin.findByIdAndDelete(targetAdmin._id);

      res.status(OK).json({ message: "admin access revoked" });
      return;
    }

    res.status(BAD_REQUEST).json({ error: "unknown action" });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error managing admin" });
  }
};

export const markTask = async (req: GlobalRequest, res: GlobalResponse) => {
	try {
		const { id, action }: { id: string; action: string } = req.body;

		const adminExists = await admin.findById(req.id);
		if (!adminExists) {
			res.status(BAD_REQUEST).json({ error: "id associated with admin is invalid" });
			return;
		}

		const submissionToBeVerified = await submission.findById(id);

		if (!submissionToBeVerified) {
			res.status(NOT_FOUND).json({ error: "task does not exist" });
			return
		}

		let model;

		if (submissionToBeVerified.page === "quest") {
			model = await miniQuestCompleted.findOne({ _id: submissionToBeVerified.questCompleted, status: { $in: ["pending", "retry"] } });
			if (!model) {
				res.status(NOT_FOUND).json({ error: "mini quest already completed or is invalid" });
				return
			}

		} else if (submissionToBeVerified.page === "ecosystem") {
			model = await ecosystemQuestCompleted.findOne({ _id: submissionToBeVerified.questCompleted, status: { $in: ["pending", "retry"] } });
			if (!model) {
				res.status(NOT_FOUND).json({ error: "ecosystem quest already completed or is invalid" });
				return
			}
		} else {
			model = await campaignQuestCompleted.findOne({ _id: submissionToBeVerified.questCompleted, status: { $in: ["pending", "retry"] } });
			if (!model) {
				res.status(NOT_FOUND).json({ error: "campaign quest already completed or is invalid" });
				return
			}
		}

		if (action !== "accept") {
			submissionToBeVerified.status = "retry";
			submissionToBeVerified.validatedBy = adminExists.username;
			model.status = "retry";
		} else {
			submissionToBeVerified.status = "done";
			submissionToBeVerified.validatedBy = adminExists.username;
			// Approval makes the task CLAIMABLE, not done — the user must press
			// "Claim XP" to actually collect the reward (xp is awarded on claim).
			model.status = "approved";
			model.done = false;
		}

		await submissionToBeVerified.save();
		await model.save();

		res.status(OK).json({ message: "submission marked" });
	} catch (error) {
		logger.error(error);
		res.status(INTERNAL_SERVER_ERROR).json({ error: "error marking submission" });
	}
}

const getSystemHubIds = async () => {
  const [sysHubs, sysUserHubs, platformAdmins] = await Promise.all([
    hub.find({ systemKey: ADMIN_CAMPAIGN_SYSTEM_KEY }).select("_id").lean(),
    userHub.find({ systemKey: ADMIN_CAMPAIGN_SYSTEM_KEY }).select("_id").lean(),
    admin.find({}).select("email username").lean(),
  ]);
  const adminEmails = platformAdmins.map(a => a.email).filter(Boolean);
  const adminUsernames = platformAdmins.map(a => a.username).filter(Boolean);

  // Find hub admins whose email matches a platform admin
  const adminHubAdmins = await hubAdmin.find({ email: { $in: adminEmails } }).select("hub").lean();
  const adminUserHubAdmins = await userHubAdmin.find({ email: { $in: adminEmails } }).select("hub").lean();

  return {
    systemHubIds: sysHubs.map(h => h._id),
    systemUserHubIds: sysUserHubs.map(h => h._id),
    adminManagedHubIds: adminHubAdmins.map(h => h.hub).filter(Boolean),
    adminManagedUserHubIds: adminUserHubAdmins.map(h => h.hub).filter(Boolean),
    adminEmails,
    adminUsernames,
  };
};

export const getStudioCampaigns = async (_req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { systemHubIds, adminManagedHubIds } = await getSystemHubIds();
    const excludeHubs = [...systemHubIds, ...adminManagedHubIds];

    const campaigns = await (campaignModel as any)
      .find({ status: { $ne: "Deleted" }, deletedAt: null, hub: { $nin: excludeHubs } })
      .populate({ path: "hub", select: "name logo" })
      .sort({ createdAt: -1 })
      .lean();

    const normalized = campaigns.map((c: any) => ({
      _id: String(c._id),
      title: c.title || c.description || "",
      projectName: c.project_name || "",
      status: c.status || "â€”",
      starts_at: c.starts_at ?? null,
      ends_at: c.ends_at ?? null,
      reward: {
        xp: Number(c.reward?.xp ?? 0),
        pool: Number(c.reward?.pool ?? 0),
        trustTokens: Number(c.reward?.trustTokens ?? 0),
      },
      participants: Number(c.participants ?? 0),
      creator: {
        id: c.hub?._id ? String(c.hub._id) : "",
        name: c.hub?.name || c.project_name || "Unknown",
        logo: c.hub?.logo || c.project_image || "",
      },
      createdAt: c.createdAt ?? null,
    }));

    res.status(OK).json({ studioCampaigns: normalized });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching studio campaigns" });
  }
};

export const deleteStudioCampaign = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
    if (!id) {
      res.status(BAD_REQUEST).json({ error: "campaign id is required" });
      return;
    }

    const updated = await campaignModel.findByIdAndUpdate(
      id,
      { status: "Deleted", deletedAt: new Date() },
      { returnDocument: "after" }
    );

    if (!updated) {
      res.status(NOT_FOUND).json({ error: "campaign not found" });
      return;
    }

    res.status(NO_CONTENT).send();
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error deleting studio campaign" });
  }
};

export const getDeletedStudioCampaigns = async (_req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { systemHubIds, adminManagedHubIds } = await getSystemHubIds();
    const excludeHubs = [...systemHubIds, ...adminManagedHubIds];

    const campaigns = await (campaignModel as any)
      .find({ status: "Deleted", hub: { $nin: excludeHubs } })
      .populate({ path: "hub", select: "name logo" })
      .sort({ deletedAt: -1, createdAt: -1 })
      .lean();

    const normalized = campaigns.map((c: any) => ({
      _id: String(c._id),
      title: c.title || c.description || "",
      projectName: c.project_name || "",
      status: c.status || "â€”",
      starts_at: c.starts_at ?? null,
      ends_at: c.ends_at ?? null,
      reward: {
        xp: Number(c.reward?.xp ?? 0),
        pool: Number(c.reward?.pool ?? 0),
        trustTokens: Number(c.reward?.trustTokens ?? 0),
      },
      participants: Number(c.participants ?? 0),
      creator: {
        id: c.hub?._id ? String(c.hub._id) : "",
        name: c.hub?.name || c.project_name || "Unknown",
        logo: c.hub?.logo || c.project_image || "",
      },
      createdAt: c.createdAt ?? null,
      deletedAt: c.deletedAt ?? null,
    }));

    res.status(OK).json({ deletedCampaigns: normalized });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching deleted campaigns" });
  }
};

export const restoreStudioCampaign = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
    if (!id) {
      res.status(BAD_REQUEST).json({ error: "campaign id is required" });
      return;
    }

    const campaignToRestore = await campaignModel.findById(id);
    if (!campaignToRestore) {
      res.status(NOT_FOUND).json({ error: "campaign not found" });
      return;
    }

    const now = new Date();
    const startsAtStr = String(campaignToRestore.starts_at || "");
    const endsAtStr = String(campaignToRestore.ends_at || "");
    const startsAt = startsAtStr ? new Date(startsAtStr) : null;
    const endsAt = endsAtStr ? new Date(endsAtStr) : null;

    let targetStatus = "Active";
    if (endsAt && !isNaN(endsAt.getTime()) && endsAt <= now) {
      targetStatus = "Ended";
    } else if (startsAt && !isNaN(startsAt.getTime()) && startsAt > now) {
      targetStatus = "Scheduled";
    }

    // Use findByIdAndUpdate to avoid validation errors on existing invalid documents
    const updated = await campaignModel.findByIdAndUpdate(
      id,
      { 
        status: targetStatus, 
        $unset: { deletedAt: "" } 
      },
      { returnDocument: "after" }
    );

    if (!updated) {
      res.status(NOT_FOUND).json({ error: "campaign not found" });
      return;
    }

    res.status(OK).json({ message: "campaign restored successfully" });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error restoring campaign" });
  }
};

export const permanentlyDeleteStudioCampaign = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
    if (!id) {
      res.status(BAD_REQUEST).json({ error: "campaign id is required" });
      return;
    }

    const result = await campaignModel.findByIdAndDelete(id);
    if (!result) {
      res.status(NOT_FOUND).json({ error: "campaign not found" });
      return;
    }

    res.status(NO_CONTENT).send();
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error permanently deleting campaign" });
  }
};

export const getStudioQuests = async (_req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { systemUserHubIds, adminManagedUserHubIds } = await getSystemHubIds();
    const excludeHubs = [...systemUserHubIds, ...adminManagedUserHubIds];

    const quests = await (quest as any)
      .find({ creatorModel: { $in: ["project", "user"] }, status: { $ne: "Deleted" }, hub: { $nin: excludeHubs } })
      .populate({ path: "hub", select: "name logo" })
      .sort({ createdAt: -1 })
      .lean();

    const normalized = quests.map((q: any) => ({
      _id: String(q._id),
      title: q.title || "",
      projectName: q.project_name || q.hub?.name || "",
      status: q.status || "â€”",
      starts_at: q.starts_at ?? null,
      ends_at: q.ends_at ?? null,
      reward: { xp: Number(q.reward ?? 0) },
      creator: {
        id: q.creator?._id ? String(q.creator._id) : (q.hub?._id ? String(q.hub._id) : ""),
        name: q.hub?.name || q.creator?.name || q.project_name || "Unknown",
        logo: q.hub?.logo || q.creator?.logo || q.project_image || "",
      },
      createdAt: q.createdAt ?? null,
    }));

    res.status(OK).json({ studioQuests: normalized });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching studio quests" });
  }
};

export const getStudioLessons = async (_req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { systemHubIds, systemUserHubIds, adminManagedHubIds, adminManagedUserHubIds } = await getSystemHubIds();
    const allSystemHubIds = [...systemHubIds, ...adminManagedHubIds];
    const allSystemUserHubIds = [...systemUserHubIds, ...adminManagedUserHubIds];
    const adminNames = (await admin.find({}).select("email username").lean()).map(a => [a.email, a.username].filter(Boolean) as string[]).flat();

    const lessonsList = await lesson
      .find({
        deletedAt: null,
        creatorModel: { $nin: ["admin"] },
      })
      .populate({ path: "creator", select: "name logo" })
      .sort({ createdAt: -1 })
      .lean();

    // Post-filter to remove system hub lessons and admin-created content
    const filtered = lessonsList.filter((l: any) => {
      const creatorId = l.creator?._id ? String(l.creator._id) : String(l.creator || "");
      if (l.creatorModel === "admin") return false;
      if (l.creatorModel === "project" && allSystemHubIds.some(id => String(id) === creatorId)) return false;
      if (l.creatorModel === "user-hubs" && allSystemUserHubIds.some(id => String(id) === creatorId)) return false;
      if (adminNames.some(name => name === l.creatorName || name === l.creator?.name)) return false;
      // Exclude orphaned lessons with no creator info (likely admin test leftovers)
      if (!l.creatorName && !l.creator?._id) return false;
      return true;
    });

    const normalized = filtered.map((l: any) => ({
      _id: String(l._id),
      title: l.title || "",
      projectName: l.creator?.name || (l.creatorModel === "user-hubs" ? "User Hub" : l.creatorModel === "users" ? "User" : "Hub"),
      status: l.status === "published" ? "Active" : "Save",
      reward: { xp: Number(l.reward ?? 0) },
      creator: {
        id: l.creator?._id ? String(l.creator._id) : (l.creator || ""),
        name: l.creator?.name || l.creatorName || "Unknown",
        logo: l.creator?.logo || l.profileImage || "",
      },
      createdAt: l.createdAt ?? null,
    }));

    res.status(OK).json({ studioLessons: normalized });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching studio lessons" });
  }
};

// ── Studio Quests: Delete / Restore / Permanent Delete ──

export const deleteStudioQuest = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
    if (!id) {
      res.status(BAD_REQUEST).json({ error: "quest id is required" });
      return;
    }

    const updated = await quest.findByIdAndUpdate(
      id,
      { status: "Deleted", deletedAt: new Date() },
      { returnDocument: "after" }
    );

    if (!updated) {
      res.status(NOT_FOUND).json({ error: "quest not found" });
      return;
    }

    res.status(NO_CONTENT).send();
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error deleting studio quest" });
  }
};

export const getDeletedStudioQuests = async (_req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { systemUserHubIds, adminManagedUserHubIds } = await getSystemHubIds();
    const excludeHubs = [...systemUserHubIds, ...adminManagedUserHubIds];

    const quests = await (quest as any)
      .find({ status: "Deleted", hub: { $nin: excludeHubs } })
      .populate({ path: "hub", select: "name logo" })
      .sort({ deletedAt: -1, createdAt: -1 })
      .lean();

    const normalized = quests.map((q: any) => ({
      _id: String(q._id),
      title: q.title || "",
      projectName: q.project_name || q.hub?.name || "",
      status: q.status || "—",
      starts_at: q.starts_at ?? null,
      ends_at: q.ends_at ?? null,
      reward: { xp: Number(q.reward ?? 0) },
      creator: {
        id: q.creator?._id ? String(q.creator._id) : (q.hub?._id ? String(q.hub._id) : ""),
        name: q.hub?.name || q.creator?.name || q.project_name || "Unknown",
        logo: q.hub?.logo || q.creator?.logo || q.project_image || "",
      },
      createdAt: q.createdAt ?? null,
      deletedAt: q.deletedAt ?? null,
    }));

    res.status(OK).json({ deletedQuests: normalized });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching deleted quests" });
  }
};

export const restoreStudioQuest = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
    if (!id) {
      res.status(BAD_REQUEST).json({ error: "quest id is required" });
      return;
    }

    const questToRestore = await quest.findById(id);
    if (!questToRestore) {
      res.status(NOT_FOUND).json({ error: "quest not found" });
      return;
    }

    const now = new Date();
    const startsAt = questToRestore.starts_at ? new Date(questToRestore.starts_at) : null;
    const endsAt = questToRestore.ends_at ? new Date(questToRestore.ends_at) : null;

    let targetStatus = "Active";
    if (endsAt && !isNaN(endsAt.getTime()) && endsAt <= now) {
      targetStatus = "Ended";
    } else if (startsAt && !isNaN(startsAt.getTime()) && startsAt > now) {
      targetStatus = "Scheduled";
    }

    const updated = await quest.findByIdAndUpdate(
      id,
      { status: targetStatus, deletedAt: null },
      { returnDocument: "after" }
    );

    if (!updated) {
      res.status(NOT_FOUND).json({ error: "quest not found" });
      return;
    }

    res.status(NO_CONTENT).send();
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error restoring quest" });
  }
};

export const permanentlyDeleteStudioQuest = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
    if (!id) {
      res.status(BAD_REQUEST).json({ error: "quest id is required" });
      return;
    }

    const result = await quest.findByIdAndDelete(id);
    if (!result) {
      res.status(NOT_FOUND).json({ error: "quest not found" });
      return;
    }

    // Also remove associated mini-quests
    await miniQuest.deleteMany({ quest: id });

    res.status(NO_CONTENT).send();
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error permanently deleting quest" });
  }
};

// ── Studio Lessons: Delete / Restore / Permanent Delete ──

export const deleteStudioLesson = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
    if (!id) {
      res.status(BAD_REQUEST).json({ error: "lesson id is required" });
      return;
    }

    const updated = await lesson.findByIdAndUpdate(
      id,
      { deletedAt: new Date() },
      { returnDocument: "after" }
    );

    if (!updated) {
      res.status(NOT_FOUND).json({ error: "lesson not found" });
      return;
    }

    res.status(NO_CONTENT).send();
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error deleting studio lesson" });
  }
};

export const getDeletedStudioLessons = async (_req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { systemHubIds, systemUserHubIds, adminManagedHubIds, adminManagedUserHubIds } = await getSystemHubIds();
    const allSystemHubIds = [...systemHubIds, ...adminManagedHubIds];
    const allSystemUserHubIds = [...systemUserHubIds, ...adminManagedUserHubIds];
    const adminNames = (await admin.find({}).select("email username").lean()).map(a => [a.email, a.username].filter(Boolean) as string[]).flat();

    const lessonsList = await lesson
      .find({ deletedAt: { $ne: null } })
      .populate({ path: "creator", select: "name logo" })
      .sort({ deletedAt: -1, createdAt: -1 })
      .lean();

    // Post-filter to remove system hub and admin lessons
    const filtered = lessonsList.filter((l: any) => {
      const creatorId = l.creator?._id ? String(l.creator._id) : String(l.creator || "");
      if (l.creatorModel === "admin") return false;
      if (l.creatorModel === "project" && allSystemHubIds.some(id => String(id) === creatorId)) return false;
      if (l.creatorModel === "user-hubs" && allSystemUserHubIds.some(id => String(id) === creatorId)) return false;
      if (adminNames.some(name => name === l.creatorName || name === l.creator?.name)) return false;
      if (!l.creatorName && !l.creator?._id) return false;
      return true;
    });

    const normalized = filtered.map((l: any) => ({
      _id: String(l._id),
      title: l.title || "",
      projectName: l.creator?.name || "Unknown",
      status: "Deleted",
      reward: { xp: Number(l.reward ?? 0) },
      creator: {
        id: l.creator?._id ? String(l.creator._id) : (l.creator || ""),
        name: l.creator?.name || l.creatorName || "Unknown",
        logo: l.creator?.logo || l.profileImage || "",
      },
      createdAt: l.createdAt ?? null,
      deletedAt: l.deletedAt ?? null,
    }));

    res.status(OK).json({ deletedLessons: normalized });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error fetching deleted lessons" });
  }
};

export const restoreStudioLesson = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
    if (!id) {
      res.status(BAD_REQUEST).json({ error: "lesson id is required" });
      return;
    }

    const updated = await lesson.findByIdAndUpdate(
      id,
      { deletedAt: null },
      { returnDocument: "after" }
    );

    if (!updated) {
      res.status(NOT_FOUND).json({ error: "lesson not found" });
      return;
    }

    res.status(NO_CONTENT).send();
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error restoring lesson" });
  }
};

export const permanentlyDeleteStudioLesson = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
    if (!id) {
      res.status(BAD_REQUEST).json({ error: "lesson id is required" });
      return;
    }

    const result = await lesson.findByIdAndDelete(id);
    if (!result) {
      res.status(NOT_FOUND).json({ error: "lesson not found" });
      return;
    }

    // Also remove associated mini-lessons
    await miniLesson.deleteMany({ lesson: id });

    res.status(NO_CONTENT).send();
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "error permanently deleting lesson" });
  }
};

export const publishAdminQuest = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const id = (req.query.id as string) || (req.body.id as string) || (req.body.questId as string);
    if (!id) {
      res.status(BAD_REQUEST).json({ error: "Quest ID is required" });
      return;
    }

    const adminHub = req.admin?.hub ? String(req.admin.hub) : null;
    if (!adminHub) {
      res.status(BAD_REQUEST).json({ error: "Admin has no associated hub" });
      return;
    }

    const questDoc = await quest.findById(id);
    if (!questDoc) {
      res.status(NOT_FOUND).json({ error: "Quest not found" });
      return;
    }

    if (String(questDoc.creator) !== adminHub) {
      res.status(FORBIDDEN).json({ error: "You are not allowed to publish this quest" });
      return;
    }

    const { status } = req.body || {};
    if (status === "Ended") {
      questDoc.status = "Ended";
      await questDoc.save();
      res.status(OK).json({ message: "Quest closed successfully!" });
      return;
    }

    if (questDoc.status !== "Save") {
      res.status(BAD_REQUEST).json({ error: "Quest is not in draft status" });
      return;
    }

    const now = new Date();
    let newStatus: "Active" | "Scheduled";

    if (!questDoc.starts_at || new Date(questDoc.starts_at) <= now) {
      newStatus = "Active";
    } else {
      newStatus = "Scheduled";
    }

    if (questDoc.ends_at && new Date(questDoc.ends_at) <= now) {
      res.status(BAD_REQUEST).json({ error: "Cannot publish a quest that has already ended" });
      return;
    }

    questDoc.status = newStatus;
    await questDoc.save();

    res.status(OK).json({ message: "Quest published successfully!" });
  } catch (error: any) {
    logger.error("Error publishing quest: " + error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "Error publishing quest" });
  }
};

// Ecosystem Dapps
export const createEcosystemDapp = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { name, description, category, websiteUrl, reward } = req.body;
    const logoFile = req.file;

    if (!name || !websiteUrl) {
      res.status(BAD_REQUEST).json({ error: "Name and website URL are required." });
      return;
    }

    // Logo can come from file upload OR from a URL string (backward compat)
    let logoValue = "";
    if (logoFile) {
      logoValue = await uploadImg({
        file: logoFile.buffer,
        filename: logoFile.originalname || "logo.png",
        folder: "ecosystem-dapps",
      });
    } else if (req.body.logo && typeof req.body.logo === "string" && req.body.logo.trim()) {
      logoValue = String(req.body.logo).trim();
    } else {
      res.status(BAD_REQUEST).json({ error: "Logo image or logo URL is required." });
      return;
    }

    await ecosystemQuest.create({
      name: String(name).trim(),
      description: String(description || "").trim(),
      logo: logoValue,
      websiteUrl: String(websiteUrl).trim(),
      reward: Number(reward) || 0,
      category: category || "quests",
    });
    res.status(OK).json({ message: "Ecosystem dapp created.", logo: logoValue });
  } catch (error: any) {
    logger.error(error?.message || error);
    console.error("[createEcosystemDapp]", error?.message || error);
    if (error?.code === 11000) {
      res.status(BAD_REQUEST).json({ error: "A dapp with this name already exists." });
      return;
    }
    res.status(INTERNAL_SERVER_ERROR).json({ error: "Error creating ecosystem dapp" });
  }
};

export const getEcosystemDapps = async (_req: GlobalRequest, res: GlobalResponse) => {
  try {
    const dapps = await ecosystemQuest.find().sort({ createdAt: -1 }).lean();
    res.status(OK).json({ dapps });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "Error fetching ecosystem dapps" });
  }
};

export const updateEcosystemDapp = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { id } = req.query as unknown as { id: string };
    if (!id) {
      res.status(BAD_REQUEST).json({ error: "Dapp id is required." });
      return;
    }

    const existing = await ecosystemQuest.findById(id);
    if (!existing) {
      res.status(NOT_FOUND).json({ error: "Dapp not found." });
      return;
    }

    const { name, description, category, websiteUrl, reward, logo: logoBody } = req.body;
    const logoFile = req.file;

    // Update fields if provided
    if (name !== undefined) existing.name = String(name).trim();
    if (description !== undefined) existing.description = String(description).trim();
    if (category !== undefined) existing.category = category;
    if (websiteUrl !== undefined) existing.websiteUrl = String(websiteUrl).trim();
    if (reward !== undefined) existing.reward = Number(reward) || 0;

    // Update logo if provided (file takes priority, then URL string)
    if (logoFile) {
      existing.logo = await uploadImg({
        file: logoFile.buffer,
        filename: logoFile.originalname || "logo.png",
        folder: "ecosystem-dapps",
      });
    } else if (logoBody && typeof logoBody === "string" && logoBody.trim()) {
      existing.logo = String(logoBody).trim();
    }

    await existing.save();
    res.status(OK).json({ message: "Ecosystem dapp updated.", logo: existing.logo });
  } catch (error: any) {
    logger.error(error?.message || error);
    console.error("[updateEcosystemDapp]", error?.message || error);
    if (error?.code === 11000) {
      res.status(BAD_REQUEST).json({ error: "A dapp with this name already exists." });
      return;
    }
    res.status(INTERNAL_SERVER_ERROR).json({ error: "Error updating ecosystem dapp" });
  }
};

export const deleteEcosystemDapp = async (req: GlobalRequest, res: GlobalResponse) => {
  try {
    const { id } = req.query as unknown as { id: string };
    if (!id) {
      res.status(BAD_REQUEST).json({ error: "Dapp id is required." });
      return;
    }
    const exists = await ecosystemQuest.exists({ _id: id }).lean();
    if (!exists) {
      res.status(NOT_FOUND).json({ error: "Dapp not found." });
      return;
    }
    await ecosystemQuest.findByIdAndDelete(id);
    res.status(OK).json({ message: "Ecosystem dapp deleted." });
  } catch (error) {
    logger.error(error);
    res.status(INTERNAL_SERVER_ERROR).json({ error: "Error deleting ecosystem dapp" });
  }
};
