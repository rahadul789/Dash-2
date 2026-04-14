import { StatusCodes } from "http-status-codes"
import type { SortOrder } from "mongoose"

import { AppError } from "../../common/utils/app-error"
import { OwnerModel, PayoutMethodModel, RestaurantModel } from "../auth/auth.model"
import { createOtpSession } from "../auth/auth.service"
import { LedgerEntryModel, PayoutBatchModel, RestaurantMetricsModel } from "./finance.model"
import { OrderModel } from "./operational.model"

type DashboardPreset =
  | "today"
  | "yesterday"
  | "last7Days"
  | "last30Days"
  | "thisWeek"
  | "thisMonth"
  | "custom"

function getDashboardRange(params?: {
  preset?: DashboardPreset
  from?: string
  to?: string
}) {
  const now = new Date()
  const endOfToday = new Date(now)
  endOfToday.setHours(23, 59, 59, 999)

  const startOfDate = (date: Date) => {
    const next = new Date(date)
    next.setHours(0, 0, 0, 0)
    return next
  }

  const endOfDate = (date: Date) => {
    const next = new Date(date)
    next.setHours(23, 59, 59, 999)
    return next
  }

  if (params?.preset === "custom" && params.from) {
    return {
      start: startOfDate(new Date(params.from)),
      end: endOfDate(new Date(params.to ?? params.from))
    }
  }

  switch (params?.preset) {
    case "yesterday": {
      const yesterday = new Date(now)
      yesterday.setDate(now.getDate() - 1)
      return { start: startOfDate(yesterday), end: endOfDate(yesterday) }
    }
    case "last7Days": {
      const start = new Date(now)
      start.setDate(now.getDate() - 6)
      return { start: startOfDate(start), end: endOfToday }
    }
    case "last30Days": {
      const start = new Date(now)
      start.setDate(now.getDate() - 29)
      return { start: startOfDate(start), end: endOfToday }
    }
    case "thisWeek": {
      const start = new Date(now)
      const day = start.getDay()
      const diff = day === 0 ? 6 : day - 1
      start.setDate(start.getDate() - diff)
      return { start: startOfDate(start), end: endOfToday }
    }
    case "thisMonth": {
      const start = new Date(now.getFullYear(), now.getMonth(), 1)
      return { start: startOfDate(start), end: endOfToday }
    }
    case "today":
    default:
      return { start: startOfDate(now), end: endOfToday }
  }
}

async function getOwnerFinanceContext(ownerId: string) {
  const owner = await OwnerModel.findById(ownerId)

  if (!owner) {
    throw new AppError(StatusCodes.NOT_FOUND, "OWNER_NOT_FOUND", "Owner not found")
  }

  if (!owner.activeRestaurantId || owner.restaurantLifecycleStatus !== "approved") {
    throw new AppError(
      StatusCodes.FORBIDDEN,
      "RESTAURANT_NOT_READY",
      "Financial data is only available after restaurant approval"
    )
  }

  const restaurant = await RestaurantModel.findById(owner.activeRestaurantId)

  if (!restaurant) {
    throw new AppError(StatusCodes.NOT_FOUND, "RESTAURANT_NOT_FOUND", "Restaurant not found")
  }

  return {
    owner,
    restaurant,
    restaurantId: restaurant.id
  }
}

async function getLedgerSummary(restaurantId: string) {
  const [pendingAggregate, availableAggregate, paidOutAggregate] = await Promise.all([
    LedgerEntryModel.aggregate([
      { $match: { restaurantId, settlementStatus: "pending" } },
      { $group: { _id: null, total: { $sum: "$netAmount" } } }
    ]),
    LedgerEntryModel.aggregate([
      { $match: { restaurantId, settlementStatus: "available" } },
      { $group: { _id: null, total: { $sum: "$netAmount" } } }
    ]),
    LedgerEntryModel.aggregate([
      { $match: { restaurantId, settlementStatus: "paid_out" } },
      { $group: { _id: null, total: { $sum: "$netAmount" } } }
    ])
  ])

  return {
    pendingBalance: pendingAggregate[0]?.total ?? 0,
    availableBalance: availableAggregate[0]?.total ?? 0,
    paidOutBalance: Math.abs(paidOutAggregate[0]?.total ?? 0)
  }
}

async function buildMetricsSummary(restaurantId: string) {
  const metrics = await RestaurantMetricsModel.findOne({ restaurantId })

  if (metrics) {
    return metrics
  }

  const [totalOrders, totalDeliveredOrders, totalCancelledOrders, deliveredRevenueAggregate] =
    await Promise.all([
      OrderModel.countDocuments({ restaurantId }),
      OrderModel.countDocuments({ restaurantId, status: "Delivered" }),
      OrderModel.countDocuments({
        restaurantId,
        status: { $in: ["Cancelled", "Rejected"] }
      }),
      OrderModel.aggregate([
        { $match: { restaurantId, status: "Delivered" } },
        { $group: { _id: null, total: { $sum: "$pricing.total" } } }
      ])
    ])

  const totalRevenue = deliveredRevenueAggregate[0]?.total ?? 0
  const totalNetEarnings = (
    await LedgerEntryModel.aggregate([
      {
        $match: {
          restaurantId,
          entryType: { $in: ["earning", "adjustment", "refund"] }
        }
      },
      { $group: { _id: null, total: { $sum: "$netAmount" } } }
    ])
  )[0]?.total ?? 0

  const metricsDoc = await RestaurantMetricsModel.create({
    restaurantId,
    totalOrders,
    totalDeliveredOrders,
    totalCancelledOrders,
    totalRevenue,
    totalNetEarnings,
    averageOrderValue: totalDeliveredOrders > 0 ? totalRevenue / totalDeliveredOrders : 0,
    averagePreparationTimeMinutes: 0,
    averageRating: 0,
    reviewCount: 0,
    repeatCustomerCount: 0,
    lastAggregatedAt: new Date()
  })

  return metricsDoc
}

function getListRange(params?: {
  preset?: string
  from?: string
  to?: string
}) {
  const now = new Date()
  const startOfDay = (date: Date) => {
    const next = new Date(date)
    next.setHours(0, 0, 0, 0)
    return next
  }
  const endOfDay = (date: Date) => {
    const next = new Date(date)
    next.setHours(23, 59, 59, 999)
    return next
  }

  switch (params?.preset) {
    case "today":
      return { start: startOfDay(now), end: endOfDay(now) }
    case "yesterday": {
      const yesterday = new Date(now)
      yesterday.setDate(now.getDate() - 1)
      return { start: startOfDay(yesterday), end: endOfDay(yesterday) }
    }
    case "last7Days": {
      const start = new Date(now)
      start.setDate(now.getDate() - 6)
      return { start: startOfDay(start), end: endOfDay(now) }
    }
    case "last30Days": {
      const start = new Date(now)
      start.setDate(now.getDate() - 29)
      return { start: startOfDay(start), end: endOfDay(now) }
    }
    case "custom":
      if (params?.from) {
        return {
          start: startOfDay(new Date(params.from)),
          end: endOfDay(new Date(params.to ?? params.from))
        }
      }
      return null
    default:
      return null
  }
}

export async function getPayoutSummary(ownerId: string) {
  const { restaurantId } = await getOwnerFinanceContext(ownerId)
  const [ledgerSummary, latestBatch, payoutMethod] = await Promise.all([
    getLedgerSummary(restaurantId),
    PayoutBatchModel.findOne({ restaurantId }).sort({ createdAt: -1 }),
    PayoutMethodModel.findOne({ restaurantId })
  ])

  return {
    ...ledgerSummary,
    lastPayout: latestBatch,
    payoutMethod
  }
}

export async function listPayoutHistory(ownerId: string) {
  return listPayoutHistoryWithFilters({ ownerId })
}

export async function listPayoutTransactions(ownerId: string) {
  return listPayoutTransactionsWithFilters({ ownerId })
}

export async function listPayoutHistoryWithFilters(params: {
  ownerId: string
  search?: string
  status?: string
  sortBy?: string
  preset?: string
  from?: string
  to?: string
  page?: number
  pageSize?: number
}) {
  const { restaurantId } = await getOwnerFinanceContext(params.ownerId)
  const query: Record<string, unknown> = { restaurantId }
  const range = getListRange(params)

  if (params.status && params.status !== "all") query.status = params.status
  if (range) {
    query.createdAt = { $gte: range.start, $lte: range.end }
  }
  if (params.search) {
    query.$or = [
      { batchReference: { $regex: params.search, $options: "i" } },
      { failureReason: { $regex: params.search, $options: "i" } }
    ]
  }

  const sort: Record<string, SortOrder> =
    params.sortBy === "oldest"
      ? { createdAt: 1 }
      : params.sortBy === "highestNet"
        ? { amount: -1, createdAt: -1 }
        : { createdAt: -1 }
  const page = Math.max(1, params.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20))

  const [items, total] = await Promise.all([
    PayoutBatchModel.find(query).sort(sort).skip((page - 1) * pageSize).limit(pageSize),
    PayoutBatchModel.countDocuments(query)
  ])

  return { items, total }
}

export async function listPayoutTransactionsWithFilters(params: {
  ownerId: string
  search?: string
  type?: string
  sortBy?: string
  preset?: string
  from?: string
  to?: string
  page?: number
  pageSize?: number
}) {
  const { restaurantId } = await getOwnerFinanceContext(params.ownerId)
  const query: Record<string, unknown> = { restaurantId }
  const range = getListRange(params)

  if (params.type && params.type !== "all") query.entryType = params.type
  if (range) {
    query.createdAt = { $gte: range.start, $lte: range.end }
  }
  if (params.search) {
    query.$or = [
      { orderId: { $regex: params.search, $options: "i" } },
      { payoutBatchId: { $regex: params.search, $options: "i" } }
    ]
  }

  const sort: Record<string, SortOrder> =
    params.sortBy === "oldest"
      ? { createdAt: 1 }
      : params.sortBy === "highestNet"
        ? { netAmount: -1, createdAt: -1 }
        : { createdAt: -1 }
  const page = Math.max(1, params.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20))

  const [items, total] = await Promise.all([
    LedgerEntryModel.find(query).sort(sort).skip((page - 1) * pageSize).limit(pageSize),
    LedgerEntryModel.countDocuments(query)
  ])

  return { items, total }
}

export async function updatePayoutMethod(params: {
  ownerId: string
  type: "bkash" | "bank"
  accountName: string
  accountNumber: string
  bankName?: string
  branchName?: string
}) {
  const { owner, restaurantId } = await getOwnerFinanceContext(params.ownerId)

  if (params.type === "bkash") {
    const isSameAsOwnerPhone = params.accountNumber === owner.phone

    const payoutMethod = await PayoutMethodModel.findOneAndUpdate(
      { restaurantId },
      {
        restaurantId,
        type: params.type,
        accountName: params.accountName,
        accountNumber: isSameAsOwnerPhone ? params.accountNumber : "",
        bankName: "",
        branchName: "",
        isVerified: isSameAsOwnerPhone,
        pendingAccountNumber: isSameAsOwnerPhone ? null : params.accountNumber,
        verificationSource: isSameAsOwnerPhone ? "owner_phone" : null,
        verifiedAt: isSameAsOwnerPhone ? new Date() : null
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    )

    if (!isSameAsOwnerPhone) {
      const otpSession = await createOtpSession({
        ownerId: owner.id,
        phone: params.accountNumber,
        purpose: "owner_payout_verify",
        referenceId: payoutMethod.id
      })

      return {
        payoutMethod,
        verificationSessionId: otpSession.id
      }
    }

    return {
      payoutMethod,
      verificationSessionId: null
    }
  }

  const payoutMethod = await PayoutMethodModel.findOneAndUpdate(
    { restaurantId },
    {
      restaurantId,
      type: params.type,
      accountName: params.accountName,
      accountNumber: params.accountNumber,
      bankName: params.bankName ?? "",
      branchName: params.branchName ?? "",
      isVerified: true,
      pendingAccountNumber: null,
      verificationSource: "manual_bank",
      verifiedAt: new Date()
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  )

  return {
    payoutMethod,
    verificationSessionId: null
  }
}

export async function requestPayout(params: {
  ownerId: string
  amount: number
}) {
  const { restaurantId } = await getOwnerFinanceContext(params.ownerId)
  const [ledgerSummary, payoutMethod] = await Promise.all([
    getLedgerSummary(restaurantId),
    PayoutMethodModel.findOne({ restaurantId })
  ])

  if (!payoutMethod) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "PAYOUT_METHOD_REQUIRED",
      "Configure a payout method before requesting payout"
    )
  }

  if (!payoutMethod.isVerified) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "PAYOUT_METHOD_NOT_VERIFIED",
      "Verify the payout method before requesting payout"
    )
  }

  if (params.amount <= 0 || params.amount > ledgerSummary.availableBalance) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "INVALID_PAYOUT_AMOUNT",
      "Requested amount exceeds available balance"
    )
  }

  const payoutBatch = await PayoutBatchModel.create({
    restaurantId,
    methodId: payoutMethod._id,
    amount: params.amount,
    status: "pending",
    batchReference: `PO-${Date.now()}`,
    requestedAt: new Date()
  })

  await LedgerEntryModel.create({
    restaurantId,
    payoutBatchId: payoutBatch._id,
    sourceEntityType: "payout_batch",
    sourceEntityId: payoutBatch.id,
    entryType: "payout",
    netAmount: -params.amount,
    settlementStatus: "paid_out",
    availableAt: new Date()
  })

  return payoutBatch
}

export async function getDashboardSummary(params: {
  ownerId: string
  preset?: DashboardPreset
  from?: string
  to?: string
}) {
  const { restaurant, restaurantId } = await getOwnerFinanceContext(params.ownerId)
  const range = getDashboardRange(params)

  const [
    filteredOrders,
    deliveredOrdersInRange,
    previousOrders,
    previousDeliveredOrders,
    netAggregate,
    previousNetAggregate,
    activeOrders,
    previousActiveOrders,
    latestPayout
  ] = await Promise.all([
    OrderModel.find({
      restaurantId,
      createdAt: { $gte: range.start, $lte: range.end }
    }),
    OrderModel.find({
      restaurantId,
      status: "Delivered",
      createdAt: { $gte: range.start, $lte: range.end }
    }),
    OrderModel.find({
      restaurantId,
      createdAt: {
        $gte: new Date(range.start.getTime() - (range.end.getTime() - range.start.getTime() + 1)),
        $lt: range.start
      }
    }),
    OrderModel.find({
      restaurantId,
      status: "Delivered",
      createdAt: {
        $gte: new Date(range.start.getTime() - (range.end.getTime() - range.start.getTime() + 1)),
        $lt: range.start
      }
    }),
    LedgerEntryModel.aggregate([
      {
        $match: {
          restaurantId,
          entryType: "earning",
          createdAt: { $gte: range.start, $lte: range.end }
        }
      },
      { $group: { _id: null, total: { $sum: "$netAmount" } } }
    ]),
    LedgerEntryModel.aggregate([
      {
        $match: {
          restaurantId,
          entryType: "earning",
          createdAt: {
            $gte: new Date(range.start.getTime() - (range.end.getTime() - range.start.getTime() + 1)),
            $lt: range.start
          }
        }
      },
      { $group: { _id: null, total: { $sum: "$netAmount" } } }
    ]),
    OrderModel.countDocuments({
      restaurantId,
      status: { $in: ["New", "Accepted", "Preparing", "ReadyForPickup", "PickedUp"] }
    }),
    OrderModel.countDocuments({
      restaurantId,
      status: { $in: ["New", "Accepted", "Preparing", "ReadyForPickup", "PickedUp"] },
      createdAt: {
        $gte: new Date(range.start.getTime() - (range.end.getTime() - range.start.getTime() + 1)),
        $lt: range.start
      }
    }),
    PayoutBatchModel.findOne({ restaurantId, status: "completed" }).sort({ createdAt: -1 })
  ])

  const filteredRevenue = filteredOrders.reduce(
    (sum, order) => sum + (order.pricing?.total ?? 0),
    0
  )
  const previousRevenue = previousOrders.reduce(
    (sum, order) => sum + (order.pricing?.total ?? 0),
    0
  )
  const totalOrders = filteredOrders.length
  const completedOrders = deliveredOrdersInRange.length
  const previousCompletedOrders = previousDeliveredOrders.length
  const averageOrderValue = totalOrders > 0 ? filteredRevenue / totalOrders : 0
  const previousAverageOrderValue =
    previousOrders.length > 0 ? previousRevenue / previousOrders.length : 0
  const customerCount = new Set(
    filteredOrders
      .map((order) => order.customerSnapshot?.phone ?? "")
      .filter(Boolean)
  ).size
  const nextEstimatedPayoutAt = latestPayout
    ? new Date(new Date(latestPayout.createdAt).getTime() + 7 * 24 * 60 * 60 * 1000)
    : null

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      isOnline: restaurant.runtime?.isOnline ?? false,
      isVisible: restaurant.runtime?.isVisible ?? false,
      currentOperationalStatus: restaurant.runtime?.currentOperationalStatus ?? "closed"
    },
    filter: {
      preset: params.preset ?? "today",
      from: range.start.toISOString(),
      to: range.end.toISOString()
    },
    metrics: {
      totalOrders,
      previousTotalOrders: previousOrders.length,
      totalRevenue: filteredRevenue,
      previousTotalRevenue: previousRevenue,
      totalNetEarnings: netAggregate[0]?.total ?? 0,
      previousTotalNetEarnings: previousNetAggregate[0]?.total ?? 0,
      averageOrderValue,
      previousAverageOrderValue,
      pendingOrders: activeOrders,
      previousPendingOrders: previousActiveOrders,
      completedOrders,
      previousCompletedOrders,
      uniqueCustomers: customerCount,
      nextEstimatedPayoutAt: nextEstimatedPayoutAt?.toISOString() ?? null
    }
  }
}
