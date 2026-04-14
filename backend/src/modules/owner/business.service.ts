import crypto from "node:crypto"

import { StatusCodes } from "http-status-codes"
import type { SortOrder } from "mongoose"

import { env } from "../../config/env"
import { emitSocketEvent } from "../../config/socket"
import { AppError } from "../../common/utils/app-error"
import {
  OpeningHoursModel,
  OwnerModel,
  RestaurantModel
} from "../auth/auth.model"
import { createOwnerNotification } from "./operational.service"
import { ReviewModel, SupportCaseModel } from "./experience.model"

function getReviewDateRange(params?: {
  datePreset?: string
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

  switch (params?.datePreset) {
    case "today":
      return { start: startOfDay(now), end: endOfDay(now) }
    case "last7Days": {
      const start = new Date(now)
      start.setDate(now.getDate() - 6)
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

async function getOwnerBusinessContext(ownerId: string) {
  const owner = await OwnerModel.findById(ownerId)

  if (!owner) {
    throw new AppError(StatusCodes.NOT_FOUND, "OWNER_NOT_FOUND", "Owner not found")
  }

  if (!owner.activeRestaurantId || owner.restaurantLifecycleStatus !== "approved") {
    throw new AppError(
      StatusCodes.FORBIDDEN,
      "RESTAURANT_NOT_READY",
      "This business feature is only available after restaurant approval"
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

export async function getStoreSettings(ownerId: string) {
  const { restaurant } = await getOwnerBusinessContext(ownerId)
  return restaurant
}

export async function updateStoreSettings(params: {
  ownerId: string
  name?: string
  description?: string
  cuisineTypes?: string[]
  tags?: string[]
  logo?: { url?: string; publicId?: string }
  coverImage?: { url?: string; publicId?: string }
  address?: string
  city?: string
  latitude?: number | null
  longitude?: number | null
  notifications?: {
    newOrder?: boolean
    cancellation?: boolean
    payouts?: boolean
    support?: boolean
  }
}) {
  const { restaurant } = await getOwnerBusinessContext(params.ownerId)

  if (params.name !== undefined) restaurant.name = params.name
  if (params.description !== undefined) restaurant.description = params.description
  if (params.cuisineTypes !== undefined) restaurant.cuisineTypes = params.cuisineTypes
  if (params.tags !== undefined) restaurant.tags = params.tags

  if (params.logo !== undefined) {
    restaurant.logo = {
      ...(restaurant.logo ?? { url: "", publicId: "" }),
      ...params.logo
    }
  }

  if (params.coverImage !== undefined) {
    restaurant.coverImage = {
      ...(restaurant.coverImage ?? { url: "", publicId: "" }),
      ...params.coverImage
    }
  }

  if (params.address !== undefined || params.city !== undefined) {
    restaurant.address = {
      ...(restaurant.address ?? { address: "", city: "Netrokona" }),
      ...(params.address !== undefined ? { address: params.address } : {}),
      ...(params.city !== undefined ? { city: params.city } : {})
    }
  }

  if (
    params.latitude !== undefined ||
    params.longitude !== undefined
  ) {
    restaurant.location = {
      ...(restaurant.location ?? { latitude: null, longitude: null }),
      ...(params.latitude !== undefined ? { latitude: params.latitude } : {}),
      ...(params.longitude !== undefined ? { longitude: params.longitude } : {})
    }
  }

  if (params.notifications !== undefined) {
    const currentNotifications =
      ((restaurant.settings as { notifications?: Record<string, boolean> } | undefined)
        ?.notifications ?? {
        newOrder: true,
        cancellation: true,
        payouts: true,
        support: true
      })

    restaurant.settings = {
      ...(restaurant.settings ?? {}),
      notifications: {
        newOrder: params.notifications.newOrder ?? currentNotifications.newOrder ?? true,
        cancellation: params.notifications.cancellation ?? currentNotifications.cancellation ?? true,
        payouts: params.notifications.payouts ?? currentNotifications.payouts ?? true,
        support: params.notifications.support ?? currentNotifications.support ?? true
      }
    }
  }

  await restaurant.save()
  return restaurant
}

export async function updateRestaurantStatus(params: {
  ownerId: string
  isOnline: boolean
}) {
  const { restaurant, restaurantId } = await getOwnerBusinessContext(params.ownerId)

  restaurant.runtime = {
    ...(restaurant.runtime ?? {}),
    isOnline: params.isOnline,
    currentOperationalStatus: params.isOnline ? "open" : "closed"
  }

  await restaurant.save()

  emitSocketEvent(`restaurant:${restaurantId}`, "store.updated", {
    restaurantId,
    type: "status_updated",
    isOnline: params.isOnline
  })

  return restaurant
}

export async function getOpeningHours(ownerId: string) {
  const { restaurantId } = await getOwnerBusinessContext(ownerId)

  let openingHours = await OpeningHoursModel.findOne({ restaurantId })

  if (!openingHours) {
    openingHours = await OpeningHoursModel.create({
      restaurantId,
      timezone: "Asia/Dhaka",
      weeklySchedule: [],
      exceptions: []
    })
  }

  return openingHours
}

export async function updateOpeningHours(params: {
  ownerId: string
  timezone?: string
  weeklySchedule?: unknown[]
  exceptions?: unknown[]
  temporaryClosure?: {
    isPaused?: boolean
    mode?: string | null
    resumeAt?: string | null
    reason?: string
  }
}) {
  const { restaurant, restaurantId } = await getOwnerBusinessContext(params.ownerId)
  const openingHours = await getOpeningHours(params.ownerId)

  if (params.timezone !== undefined) openingHours.timezone = params.timezone
  if (params.weeklySchedule !== undefined) openingHours.weeklySchedule = params.weeklySchedule as never[]
  if (params.exceptions !== undefined) openingHours.exceptions = params.exceptions as never[]
  if (params.temporaryClosure !== undefined) {
    openingHours.temporaryClosure = {
      ...(openingHours.temporaryClosure ?? {}),
      ...params.temporaryClosure,
      ...(params.temporaryClosure.resumeAt
        ? { resumeAt: new Date(params.temporaryClosure.resumeAt) }
        : {})
    }
  }

  await openingHours.save()

  restaurant.runtime = {
    ...(restaurant.runtime ?? {}),
    currentOperationalStatus:
      (openingHours.temporaryClosure as { isPaused?: boolean } | undefined)?.isPaused
        ? "temporarily_closed"
        : restaurant.runtime?.currentOperationalStatus ?? "closed"
  }
  await restaurant.save()

  emitSocketEvent(`restaurant:${restaurantId}`, "store.updated", {
    restaurantId,
    type: "opening_hours_updated"
  })

  return openingHours
}

export async function listReviews(ownerId: string) {
  return listReviewsWithFilters({ ownerId })
}

export async function listReviewsWithFilters(params: {
  ownerId: string
  search?: string
  rating?: string
  datePreset?: string
  from?: string
  to?: string
  commentFilter?: string
  replyFilter?: string
  sortBy?: string
  showNewOnly?: boolean
  page?: number
  pageSize?: number
}) {
  const { restaurantId } = await getOwnerBusinessContext(params.ownerId)
  const query: Record<string, unknown> = { restaurantId }
  const dateRange = getReviewDateRange(params)

  if (params.rating && params.rating !== "all") {
    query.rating = Number(params.rating)
  }

  if (dateRange) {
    query.createdAt = { $gte: dateRange.start, $lte: dateRange.end }
  }

  if (params.commentFilter === "with-comments") {
    query.comment = { $regex: "\\S", $options: "i" }
  }

  if (params.replyFilter === "replied") {
    query["ownerReply.message"] = { $regex: "\\S", $options: "i" }
  }

  if (params.showNewOnly) {
    query.status = "new"
  }

  const andFilters: Record<string, unknown>[] = []

  if (params.commentFilter === "without-comments") {
    andFilters.push({
      $or: [{ comment: { $exists: false } }, { comment: "" }]
    })
  }

  if (params.replyFilter === "not-replied") {
    andFilters.push({
      $or: [
        { "ownerReply.message": { $exists: false } },
        { "ownerReply.message": "" }
      ]
    })
  }

  if (params.search) {
    andFilters.push({
      $or: [
        { "customerSnapshot.fullName": { $regex: params.search, $options: "i" } },
        { comment: { $regex: params.search, $options: "i" } },
        { orderId: { $regex: params.search, $options: "i" } }
      ]
    })
  }

  if (andFilters.length > 0) {
    query.$and = andFilters
  }

  const sort: Record<string, SortOrder> =
    params.sortBy === "highest"
      ? { rating: -1, createdAt: -1 }
      : params.sortBy === "lowest"
        ? { rating: 1, createdAt: -1 }
        : { createdAt: -1 }
  const page = Math.max(1, params.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20))
  const [items, total] = await Promise.all([
    ReviewModel.find(query).sort(sort).skip((page - 1) * pageSize).limit(pageSize),
    ReviewModel.countDocuments(query)
  ])

  return { items, total }
}

export async function replyToReview(params: {
  ownerId: string
  reviewId: string
  message: string
}) {
  const { owner, restaurantId } = await getOwnerBusinessContext(params.ownerId)
  const review = await ReviewModel.findOne({ _id: params.reviewId, restaurantId })

  if (!review) {
    throw new AppError(StatusCodes.NOT_FOUND, "REVIEW_NOT_FOUND", "Review not found")
  }

  const nextMessage = params.message.trim()

  if (!nextMessage) {
    review.ownerReply = {
      message: "",
      createdAt: null,
      updatedAt: null
    }
    await review.save()
    return review
  }

  review.ownerReply = {
    message: nextMessage,
    createdAt: review.ownerReply?.createdAt ?? new Date(),
    updatedAt: new Date()
  }

  await review.save()

  await createOwnerNotification({
    ownerId: owner.id,
    restaurantId,
    type: "review",
    eventType: "review.updated",
    entityType: "review",
    entityId: review.id,
    title: "Review reply updated",
    description: "Your reply to a customer review has been saved.",
    actionPath: `/reviews?review=${review.id}`
  })

  return review
}

export async function listSupportCases(ownerId: string) {
  return listSupportCasesWithFilters({ ownerId })
}

export async function listSupportCasesWithFilters(params: {
  ownerId: string
  search?: string
  categoryId?: string
  status?: string
  sortBy?: string
  page?: number
  pageSize?: number
}) {
  const owner = await OwnerModel.findById(params.ownerId)

  if (!owner) {
    throw new AppError(StatusCodes.NOT_FOUND, "OWNER_NOT_FOUND", "Owner not found")
  }

  const query: Record<string, unknown> = { ownerId: owner._id }

  if (params.categoryId && params.categoryId !== "all") {
    query.categoryId = params.categoryId
  }

  if (params.status && params.status !== "all") {
    query.status = params.status
  }

  if (params.search) {
    query.$or = [
      { subject: { $regex: params.search, $options: "i" } },
      { message: { $regex: params.search, $options: "i" } },
      { categoryId: { $regex: params.search, $options: "i" } }
    ]
  }

  const sort: Record<string, SortOrder> =
    params.sortBy === "oldest"
      ? { createdAt: 1 }
      : params.sortBy === "updated"
        ? { updatedAt: -1, createdAt: -1 }
        : { createdAt: -1 }
  const page = Math.max(1, params.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20))
  const [items, total] = await Promise.all([
    SupportCaseModel.find(query).sort(sort).skip((page - 1) * pageSize).limit(pageSize),
    SupportCaseModel.countDocuments(query)
  ])

  return { items, total }
}

export async function createSupportCase(params: {
  ownerId: string
  kind: "report" | "question"
  subject: string
  categoryId: string
  message: string
  priority?: "low" | "medium" | "high"
  attachments?: Array<{
    url?: string
    publicId?: string
    fileName?: string
    fileType?: string
  }>
}) {
  const { owner, restaurantId } = await getOwnerBusinessContext(params.ownerId)

  const supportCase = await SupportCaseModel.create({
    ownerId: owner.id,
    restaurantId,
    kind: params.kind,
    subject: params.subject,
    categoryId: params.categoryId,
    message: params.message,
    priority: params.priority ?? "medium",
    attachments:
      params.attachments?.map((attachment) => ({
        url: attachment.url ?? "",
        publicId: attachment.publicId ?? "",
        fileName: attachment.fileName ?? "",
        fileType: attachment.fileType ?? ""
      })) ?? []
  })

  return supportCase
}

export function createUploadSignature(params: {
  folder: string
  resourceType?: string
}) {
  const timestamp = Math.floor(Date.now() / 1000)
  const resourceType = params.resourceType ?? "image"
  // Cloudinary signs upload params like folder/timestamp. `resource_type` is part
  // of the endpoint path, so including it in the signature causes mismatches.
  const signatureBase = `folder=${params.folder}&timestamp=${timestamp}${env.CLOUDINARY_API_SECRET}`
  const signature = crypto.createHash("sha1").update(signatureBase).digest("hex")

  return {
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    folder: params.folder,
    timestamp,
    signature,
    apiKey: env.CLOUDINARY_API_KEY,
    resourceType
  }
}
