import mongoose from "mongoose";

const serverSchema = new mongoose.Schema({
  servers: [{
    id: {
      type: String,
      required: true,
    },
    name: {
      type: String,
      required: true,
    }
  }],
  // The Studio admin who first opened this Discord connection; nobody else can read or use it
  owner: { type: String },
}, { timestamps: true });

export const server = mongoose.model("servers", serverSchema);
