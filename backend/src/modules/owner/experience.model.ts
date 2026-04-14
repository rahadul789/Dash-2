import mongoose, { Schema } from "mongoose"

const reviewReplySchema = new Schema(
  {
    message: { type: String, default: "" },
    createdAt: { type: Date, default: null },
    updatedAt: { type: Date, default: null }
  },
  { _id: false }
)

const reviewSchema = new Schema(
  {
    restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
    customerId: { type: String, default: "" },
    orderId: { type: Schema.Types.ObjectId, ref: "Order", default: null },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, default: "" },
    ownerReply: { type: reviewReplySchema, default: () => ({}) },
    moderationStatus: {
      type: String,
      enum: ["visible", "hidden", "flagged"],
      default: "visible"
    },
    isHidden: { type: Boolean, default: false }
  },
  { timestamps: true }
)

reviewSchema.index({ restaurantId: 1, createdAt: -1 })

const supportCaseSchema = new Schema(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: "Owner", required: true },
    restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
    kind: { type: String, enum: ["report", "question"], default: "report" },
    subject: { type: String, required: true, trim: true },
    categoryId: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ["open", "in_progress", "resolved", "closed"],
      default: "open"
    },
    priority: { type: String, enum: ["low", "medium", "high"], default: "medium" },
    assignedAdminId: { type: String, default: "" },
    attachments: [
      {
        url: { type: String, default: "" },
        publicId: { type: String, default: "" },
        fileName: { type: String, default: "" },
        fileType: { type: String, default: "" }
      }
    ],
    replies: [
      {
        message: { type: String, default: "" },
        adminId: { type: String, default: "" },
        adminName: { type: String, default: "" },
        createdAt: { type: Date, default: Date.now }
      }
    ]
  },
  { timestamps: true }
)

supportCaseSchema.index({ ownerId: 1, createdAt: -1 })

export const ReviewModel = mongoose.model("Review", reviewSchema)
export const SupportCaseModel = mongoose.model("SupportCase", supportCaseSchema)
