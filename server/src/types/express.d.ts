import type { NextFunction, Request, Response } from "express";
import { Address } from "viem";
import nodemailer from "nodemailer";

declare global {
	interface GlobalRequest extends Request {
    id?: string;
    role?: string;
    adminName?: string;
    admin?: any;
    isPlatformAdmin?: boolean;
    token?: string;
    campaignCreator?: any;
    user?: any;
    paymentTxHash?: string;
  }

  interface ICreateCampaign {
	project_name: string;
	reward: IReward;
	starts_at: Date;
	project_image: string;
	projectCoverImage: string;
	creator: string;
	ends_at: Date;
	title: string;
	description: string;
  }

  interface ICreateQuest {
	project_name: string;
	reward: IReward;
	starts_at: Date;
	project_image: string;
	projectCoverImage: string;
	creator: string;
	ends_at: Date;
	title: string;
	description: string;
  }

  type Unit =
      | "Years"
      | "Year"
      | "Yrs"
      | "Yr"
      | "Y"
      | "Weeks"
      | "Week"
      | "W"
      | "Days"
      | "Day"
      | "D"
      | "Hours"
      | "Hour"
      | "Hrs"
      | "Hr"
      | "H"
      | "Minutes"
      | "Minute"
      | "Mins"
      | "Min"
      | "M"
      | "Seconds"
      | "Second"
      | "Secs"
      | "Sec"
      | "s"
      | "Milliseconds"
      | "Millisecond"
      | "Msecs"
      | "Msec"
      | "Ms";

  type UnitAnyCase = Unit | Uppercase<Unit> | Lowercase<Unit>;

  type StringValue =
      | `${number}`
      | `${number}${UnitAnyCase}`
      | `${number} ${UnitAnyCase}`;

	type GlobalResponse = Response;

	type GlobalNextFunction = NextFunction;

	type GlobalAddress = Address;

	interface UploadImgParams {
		file: Buffer;
		filename?: string;
		folder: string;
		maxSize?: number;
	}

	// Nodemailer 10 ships its own types and no longer exports SendMailOptions from the package root
	type NodemailerSendOptions = Parameters<ReturnType<typeof nodemailer.createTransport>["sendMail"]>[0];
	interface MailOptions extends NodemailerSendOptions {
		template?: string;
		context?: {
			[key: string]: any;
		};
	}
}
