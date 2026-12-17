import mongoose from "mongoose";

const devAccessLogSchema = new mongoose.Schema({
  action: { type: String, enum: ["added", "updated", "removed"], required: true },
  address: { type: String, required: true, lowercase: true, trim: true },
  label: { type: String, default: "" },
  email: { type: String, default: "" },
  features: { type: mongoose.Schema.Types.Mixed, default: "all" },
  changes: { type: [String], default: [] },
  by: { type: String, default: "" },
}, { timestamps: { createdAt: true, updatedAt: false } });

devAccessLogSchema.index({ createdAt: -1 });

export const devAccessLog = mongoose.model("dev-access-log", devAccessLogSchema);
