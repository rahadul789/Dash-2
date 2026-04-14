import { StatusCodes } from "http-status-codes"

import { AppError } from "../../common/utils/app-error"
import { VoucherModel } from "../customer/customer.model"
import { CategoryModel, MenuItemModel } from "../owner/operational.model"
import { OwnerModel } from "../auth/auth.model"
import { RestaurantModel } from "../auth/auth.model"

async function getOwnerRestaurant(ownerId: string) {
  const owner = await OwnerModel.findById(ownerId)

  if (!owner || !owner.activeRestaurantId || owner.restaurantLifecycleStatus !== "approved") {
    throw new AppError(
      StatusCodes.FORBIDDEN,
      "RESTAURANT_NOT_READY",
      "Restaurant must be approved before managing promotions"
    )
  }

  const restaurant = await RestaurantModel.findById(owner.activeRestaurantId)

  if (!restaurant) {
    throw new AppError(StatusCodes.NOT_FOUND, "RESTAURANT_NOT_FOUND", "Restaurant not found")
  }

  return restaurant
}

async function validateVoucherTargets(params: {
  restaurantId: string
  applicability: "all" | "categories" | "items"
  categoryIds?: string[]
  itemIds?: string[]
}) {
  if (params.applicability === "categories" && params.categoryIds?.length) {
    const categoriesCount = await CategoryModel.countDocuments({
      _id: { $in: params.categoryIds },
      restaurantId: params.restaurantId
    })

    if (categoriesCount !== params.categoryIds.length) {
      throw new AppError(
        StatusCodes.BAD_REQUEST,
        "INVALID_CATEGORY_TARGETS",
        "One or more selected categories are invalid"
      )
    }
  }

  if (params.applicability === "items" && params.itemIds?.length) {
    const itemsCount = await MenuItemModel.countDocuments({
      _id: { $in: params.itemIds },
      restaurantId: params.restaurantId
    })

    if (itemsCount !== params.itemIds.length) {
      throw new AppError(
        StatusCodes.BAD_REQUEST,
        "INVALID_ITEM_TARGETS",
        "One or more selected menu items are invalid"
      )
    }
  }
}

export async function listOwnerVouchers(ownerId: string) {
  return listOwnerVouchersWithFilters({ ownerId })
}

export async function listOwnerVouchersWithFilters(params: {
  ownerId: string
  search?: string
  lifecycle?: string
  mode?: string
  type?: string
  sortBy?: string
  page?: number
  pageSize?: number
}) {
  const restaurant = await getOwnerRestaurant(params.ownerId)
  const query: Record<string, unknown> = { restaurantId: restaurant.id }
  const now = new Date()

  if (params.mode && params.mode !== "all") query.mode = params.mode
  if (params.type && params.type !== "all") {
    query.type = params.type === "free-delivery" ? "free_delivery" : params.type
  }
  if (params.search) {
    query.$or = [
      { name: { $regex: params.search, $options: "i" } },
      { code: { $regex: params.search, $options: "i" } }
    ]
  }

  if (params.lifecycle && params.lifecycle !== "all") {
    if (params.lifecycle === "Draft") {
      query.status = "Draft"
    } else if (params.lifecycle === "Active") {
      query.status = "Active"
      query.startsAt = { $lte: now }
      query.endsAt = { $gte: now }
    } else if (params.lifecycle === "Scheduled") {
      query.status = "Active"
      query.startsAt = { $gt: now }
    } else if (params.lifecycle === "Expired") {
      query.endsAt = { $lt: now }
    }
  }

  const sort: Record<string, 1 | -1> =
    params.sortBy === "highestUses"
      ? { maxTotalUses: -1, updatedAt: -1 }
      : params.sortBy === "highestDiscount"
        ? { discountValue: -1, updatedAt: -1 }
        : params.sortBy === "endingSoon"
          ? { endsAt: 1, updatedAt: -1 }
          : { updatedAt: -1 }
  const page = Math.max(1, params.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20))
  const [items, total] = await Promise.all([
    VoucherModel.find(query).sort(sort).skip((page - 1) * pageSize).limit(pageSize),
    VoucherModel.countDocuments(query)
  ])

  return { items, total }
}

export async function createOwnerVoucher(params: {
  ownerId: string
  fundedBy: "owner" | "platform" | "shared"
  stackingRule: "exclusive" | "stackable"
  priority?: number
  mode: "auto" | "coupon"
  type: "flat" | "percentage" | "free_delivery"
  name: string
  code?: string
  discountValue?: number
  minimumOrderAmount?: number
  maxTotalUses?: number
  maxUsesPerUser?: number
  allowRepeatUsage?: boolean
  status?: "Draft" | "Active"
  applicability?: "all" | "categories" | "items"
  categoryIds?: string[]
  itemIds?: string[]
  startsAt: string
  endsAt: string
}) {
  const restaurant = await getOwnerRestaurant(params.ownerId)
  const applicability = params.applicability ?? "all"
  await validateVoucherTargets({
    restaurantId: restaurant.id,
    applicability,
    categoryIds: params.categoryIds,
    itemIds: params.itemIds
  })

  return VoucherModel.create({
    restaurantId: restaurant.id,
    createdByType: "owner",
    createdById: params.ownerId,
    fundedBy: params.fundedBy,
    stackingRule: params.stackingRule,
    priority: params.priority ?? 0,
    mode: params.mode,
    type: params.type,
    name: params.name,
    code: params.mode === "coupon" ? params.code ?? "" : "",
    discountValue: params.discountValue ?? 0,
    minimumOrderAmount: params.minimumOrderAmount ?? 0,
    maxTotalUses: params.maxTotalUses ?? 0,
    maxUsesPerUser: params.maxUsesPerUser ?? 0,
    allowRepeatUsage: params.allowRepeatUsage ?? false,
    status: params.status ?? "Draft",
    applicability,
    categoryIds: applicability === "categories" ? params.categoryIds ?? [] : [],
    itemIds: applicability === "items" ? params.itemIds ?? [] : [],
    startsAt: new Date(params.startsAt),
    endsAt: new Date(params.endsAt)
  })
}

export async function updateOwnerVoucher(params: {
  ownerId: string
  voucherId: string
  fundedBy?: "owner" | "platform" | "shared"
  stackingRule?: "exclusive" | "stackable"
  priority?: number
  mode?: "auto" | "coupon"
  type?: "flat" | "percentage" | "free_delivery"
  name?: string
  code?: string
  discountValue?: number
  minimumOrderAmount?: number
  maxTotalUses?: number
  maxUsesPerUser?: number
  allowRepeatUsage?: boolean
  status?: "Draft" | "Active"
  applicability?: "all" | "categories" | "items"
  categoryIds?: string[]
  itemIds?: string[]
  startsAt?: string
  endsAt?: string
}) {
  const restaurant = await getOwnerRestaurant(params.ownerId)
  const voucher = await VoucherModel.findOne({
    _id: params.voucherId,
    restaurantId: restaurant.id
  })

  if (!voucher) {
    throw new AppError(StatusCodes.NOT_FOUND, "VOUCHER_NOT_FOUND", "Voucher not found")
  }

  const applicability = params.applicability ?? voucher.applicability
  await validateVoucherTargets({
    restaurantId: restaurant.id,
    applicability,
    categoryIds: params.categoryIds,
    itemIds: params.itemIds
  })

  if (params.fundedBy !== undefined) voucher.fundedBy = params.fundedBy
  if (params.stackingRule !== undefined) voucher.stackingRule = params.stackingRule
  if (params.priority !== undefined) voucher.priority = params.priority
  if (params.mode !== undefined) voucher.mode = params.mode
  if (params.type !== undefined) voucher.type = params.type
  if (params.name !== undefined) voucher.name = params.name
  if (params.code !== undefined) voucher.code = voucher.mode === "coupon" ? params.code : ""
  if (params.discountValue !== undefined) voucher.discountValue = params.discountValue
  if (params.minimumOrderAmount !== undefined)
    voucher.minimumOrderAmount = params.minimumOrderAmount
  if (params.maxTotalUses !== undefined) voucher.maxTotalUses = params.maxTotalUses
  if (params.maxUsesPerUser !== undefined) voucher.maxUsesPerUser = params.maxUsesPerUser
  if (params.allowRepeatUsage !== undefined) voucher.allowRepeatUsage = params.allowRepeatUsage
  if (params.status !== undefined) voucher.status = params.status
  voucher.applicability = applicability
  voucher.categoryIds = applicability === "categories" ? (params.categoryIds ?? []) as never[] : []
  voucher.itemIds = applicability === "items" ? (params.itemIds ?? []) as never[] : []
  if (params.startsAt !== undefined) voucher.startsAt = new Date(params.startsAt)
  if (params.endsAt !== undefined) voucher.endsAt = new Date(params.endsAt)

  await voucher.save()
  return voucher
}

export async function listAdminVouchers() {
  return VoucherModel.find().sort({ createdAt: -1 })
}

export async function deleteOwnerVoucher(params: { ownerId: string; voucherId: string }) {
  const restaurant = await getOwnerRestaurant(params.ownerId)
  const voucher = await VoucherModel.findOne({
    _id: params.voucherId,
    restaurantId: restaurant.id
  })

  if (!voucher) {
    throw new AppError(StatusCodes.NOT_FOUND, "VOUCHER_NOT_FOUND", "Voucher not found")
  }

  await VoucherModel.deleteOne({ _id: params.voucherId, restaurantId: restaurant.id })
  return { deleted: true }
}
