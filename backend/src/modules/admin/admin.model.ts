import mongoose, { Schema } from "mongoose"

const adminSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ["admin", "support", "ops"],
      default: "admin"
    },
    status: {
      type: String,
      enum: ["active", "suspended", "locked"],
      default: "active"
    },
    lastLoginAt: { type: Date, default: null }
  },
  { timestamps: true }
)

const adminRefreshTokenSessionSchema = new Schema(
  {
    adminId: { type: Schema.Types.ObjectId, ref: "Admin", required: true },
    tokenId: { type: String, required: true, unique: true },
    tokenHash: { type: String, required: true },
    userAgent: { type: String, default: "" },
    ipAddress: { type: String, default: "" },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null }
  },
  { timestamps: true }
)

adminRefreshTokenSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 45 })

export const AdminModel = mongoose.model("Admin", adminSchema)
export const AdminRefreshTokenSessionModel = mongoose.model(
  "AdminRefreshTokenSession",
  adminRefreshTokenSessionSchema
)
