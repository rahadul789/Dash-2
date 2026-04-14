import mongoose, { Schema } from "mongoose"

const customerSchema = new Schema(
  {
    fullName: { type: String, default: "" },
    phone: { type: String, default: "", unique: true, sparse: true },
    email: { type: String, default: "", trim: true },
    googleSub: { type: String, default: "", unique: true, sparse: true },
    profileImage: {
      type: new Schema(
        {
          url: { type: String, default: "" },
          publicId: { type: String, default: "" }
        },
        { _id: false }
      ),
      default: () => ({})
    },
    authProviders: { type: [String], default: [] },
    status: {
      type: String,
      enum: ["active", "suspended", "locked"],
      default: "active"
    },
    lastLoginAt: { type: Date, default: null }
  },
  { timestamps: true }
)

const customerRefreshTokenSessionSchema = new Schema(
  {
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
    tokenId: { type: String, required: true, unique: true },
    tokenHash: { type: String, required: true },
    userAgent: { type: String, default: "" },
    ipAddress: { type: String, default: "" },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null }
  },
  { timestamps: true }
)

customerRefreshTokenSessionSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 60 * 60 * 24 * 45 }
)

const voucherSchema = new Schema(
  {
    restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
    createdByType: { type: String, enum: ["owner", "admin", "system"], required: true },
    createdById: { type: String, required: true },
    fundedBy: { type: String, enum: ["owner", "platform", "shared"], required: true },
    stackingRule: { type: String, enum: ["exclusive", "stackable"], default: "exclusive" },
    priority: { type: Number, default: 0 },
    mode: { type: String, enum: ["auto", "coupon"], required: true },
    type: { type: String, enum: ["flat", "percentage", "free_delivery"], required: true },
    name: { type: String, required: true },
    code: { type: String, default: "" },
    discountValue: { type: Number, default: 0 },
    minimumOrderAmount: { type: Number, default: 0 },
    maxTotalUses: { type: Number, default: 0 },
    maxUsesPerUser: { type: Number, default: 0 },
    allowRepeatUsage: { type: Boolean, default: false },
    status: { type: String, enum: ["Draft", "Active"], default: "Draft" },
    applicability: { type: String, enum: ["all", "categories", "items"], default: "all" },
    categoryIds: { type: [Schema.Types.ObjectId], default: [] },
    itemIds: { type: [Schema.Types.ObjectId], default: [] },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true }
  },
  { timestamps: true }
)

voucherSchema.index(
  { restaurantId: 1, code: 1 },
  { unique: true, partialFilterExpression: { code: { $type: "string", $ne: "" } } }
)

const restaurantCollectionSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    type: { type: String, enum: ["static", "dynamic"], required: true },
    criteria: { type: Schema.Types.Mixed, default: {} },
    restaurantIds: { type: [Schema.Types.ObjectId], default: [] },
    sortOrders: {
      type: [
        new Schema(
          {
            restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
            order: { type: Number, required: true }
          },
          { _id: false }
        )
      ],
      default: []
    },
    isActive: { type: Boolean, default: true }
  },
  { timestamps: true }
)

const voucherRedemptionSchema = new Schema(
  {
    orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
    restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
    voucherId: { type: Schema.Types.ObjectId, ref: "Voucher", required: true },
    voucherSnapshot: { type: Schema.Types.Mixed, required: true },
    discountBreakdown: { type: Schema.Types.Mixed, default: {} },
    appliedAt: { type: Date, default: Date.now }
  },
  { timestamps: true }
)

export const CustomerModel = mongoose.model("Customer", customerSchema)
export const CustomerRefreshTokenSessionModel = mongoose.model(
  "CustomerRefreshTokenSession",
  customerRefreshTokenSessionSchema
)
export const VoucherModel = mongoose.model("Voucher", voucherSchema)
export const RestaurantCollectionModel = mongoose.model(
  "RestaurantCollection",
  restaurantCollectionSchema
)
export const VoucherRedemptionModel = mongoose.model(
  "VoucherRedemption",
  voucherRedemptionSchema
)
