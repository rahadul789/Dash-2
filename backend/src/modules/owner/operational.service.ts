import { StatusCodes } from "http-status-codes"
import mongoose from "mongoose"
import type { SortOrder } from "mongoose"

import { emitSocketEvent } from "../../config/socket"
import { slugify } from "../../common/utils/slugify"
import { AppError } from "../../common/utils/app-error"
import { OwnerModel } from "../auth/auth.model"
import {
  CategoryModel,
  MenuItemModel,
  NotificationModel,
  OrderModel
} from "./operational.model"

const liveStatuses = new Set(["New", "Accepted", "Preparing", "ReadyForPickup", "PickedUp"])
const historyStatuses = new Set(["Delivered", "Rejected", "Cancelled"])

const ownerOrderTransitions: Record<string, string[]> = {
  New: ["Accepted", "Rejected"],
  Accepted: ["Preparing"],
  Preparing: ["ReadyForPickup"]
}

const systemOrderTransitions: Record<string, string[]> = {
  ReadyForPickup: ["PickedUp", "Cancelled"],
  PickedUp: ["Delivered"],
  Accepted: ["Cancelled"],
  Preparing: ["Cancelled"]
}

function getOrderActionTitle(nextStatus: string) {
  switch (nextStatus) {
    case "Accepted":
      return "Order accepted"
    case "Preparing":
      return "Order is being prepared"
    case "ReadyForPickup":
      return "Order is ready for pickup"
    case "PickedUp":
      return "Order picked up by rider"
    case "Delivered":
      return "Order delivered"
    case "Rejected":
      return "Order rejected"
    case "Cancelled":
      return "Order cancelled"
    default:
      return "Order updated"
  }
}

export async function getOwnerRestaurantContext(ownerId: string) {
  const owner = await OwnerModel.findById(ownerId)

  if (!owner) {
    throw new AppError(StatusCodes.NOT_FOUND, "OWNER_NOT_FOUND", "Owner not found")
  }

  if (!owner.activeRestaurantId || owner.restaurantLifecycleStatus !== "approved") {
    throw new AppError(
      StatusCodes.FORBIDDEN,
      "RESTAURANT_NOT_READY",
      "Restaurant operational data is only available after approval"
    )
  }

  return {
    owner,
    restaurantId: owner.activeRestaurantId.toString()
  }
}

export async function createOwnerNotification(params: {
  ownerId: string
  restaurantId: string
  type: "order" | "payout" | "system" | "promotion" | "support" | "review"
  eventType: string
  entityType: string
  entityId: string
  title: string
  description: string
  actionPath: string
}) {
  const notification = await NotificationModel.create({
    ownerId: params.ownerId,
    restaurantId: params.restaurantId,
    type: params.type,
    eventType: params.eventType,
    entityType: params.entityType,
    entityId: params.entityId,
    title: params.title,
    description: params.description,
    actionPath: params.actionPath
  })

  emitSocketEvent(`owner:${params.ownerId}`, "notification.created", notification.toObject())

  return notification
}

export async function listCategories(ownerId: string) {
  return listCategoriesWithFilters({ ownerId })
}

export async function listCategoriesWithFilters(params: {
  ownerId: string
  search?: string
  status?: string
  sortBy?: string
  page?: number
  pageSize?: number
}) {
  const { restaurantId } = await getOwnerRestaurantContext(params.ownerId)
  const matchStage: Record<string, unknown> = {
    restaurantId: new mongoose.Types.ObjectId(restaurantId)
  }

  if (params.status && params.status !== "all") {
    matchStage.status = params.status === "Hidden" ? "archived" : params.status
  }

  if (params.search) {
    matchStage.$or = [
      { name: { $regex: params.search, $options: "i" } },
      { slug: { $regex: params.search, $options: "i" } },
      { description: { $regex: params.search, $options: "i" } }
    ]
  }

  const sortStage: Record<string, 1 | -1> =
    params.sortBy === "nameAsc"
      ? { name: 1 }
      : params.sortBy === "nameDesc"
        ? { name: -1 }
        : params.sortBy === "newestUpdated"
          ? { updatedAt: -1 }
          : params.sortBy === "oldestCreated"
            ? { createdAt: 1 }
            : params.sortBy === "mostItems"
              ? { totalItems: -1, displayOrder: 1 }
              : { displayOrder: 1, createdAt: 1 }
  const page = Math.max(1, params.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20))

  const [items, total] = await Promise.all([
    CategoryModel.aggregate([
      { $match: matchStage },
      {
        $lookup: {
          from: "menuitems",
          let: { categoryId: "$_id" },
          pipeline: [
            { $match: { $expr: { $eq: ["$categoryId", "$$categoryId"] } } },
            { $count: "count" }
          ],
          as: "menuItemStats"
        }
      },
      {
        $addFields: {
          totalItems: {
            $ifNull: [{ $arrayElemAt: ["$menuItemStats.count", 0] }, 0]
          }
        }
      },
      { $sort: sortStage },
      { $skip: (page - 1) * pageSize },
      { $limit: pageSize },
      { $project: { menuItemStats: 0 } }
    ]),
    CategoryModel.countDocuments(matchStage)
  ])

  return { items, total }
}

export async function createCategory(params: {
  ownerId: string
  name: string
  description?: string
}) {
  const { restaurantId } = await getOwnerRestaurantContext(params.ownerId)

  const category = await CategoryModel.create({
    restaurantId,
    name: params.name,
    slug: slugify(params.name),
    description: params.description ?? ""
  })

  return category
}

export async function updateCategory(params: {
  ownerId: string
  categoryId: string
  name?: string
  description?: string
  status?: "active" | "archived"
  displayOrder?: number
}) {
  const { restaurantId } = await getOwnerRestaurantContext(params.ownerId)
  const category = await CategoryModel.findOne({ _id: params.categoryId, restaurantId })

  if (!category) {
    throw new AppError(StatusCodes.NOT_FOUND, "CATEGORY_NOT_FOUND", "Category not found")
  }

  if (params.name !== undefined) {
    category.name = params.name
    category.slug = slugify(params.name)
  }

  if (params.description !== undefined) {
    category.description = params.description
  }

  if (params.status !== undefined) {
    category.status = params.status
  }

  if (params.displayOrder !== undefined) {
    category.displayOrder = params.displayOrder
  }

  await category.save()
  return category
}

export async function archiveCategory(params: { ownerId: string; categoryId: string }) {
  return updateCategory({
    ownerId: params.ownerId,
    categoryId: params.categoryId,
    status: "archived"
  })
}

export async function deleteCategoryPermanently(params: {
  ownerId: string
  categoryId: string
}) {
  const { restaurantId } = await getOwnerRestaurantContext(params.ownerId)
  const category = await CategoryModel.findOne({ _id: params.categoryId, restaurantId })

  if (!category) {
    throw new AppError(StatusCodes.NOT_FOUND, "CATEGORY_NOT_FOUND", "Category not found")
  }

  await MenuItemModel.deleteMany({ restaurantId, categoryId: params.categoryId })
  await CategoryModel.deleteOne({ _id: params.categoryId, restaurantId })

  return { deleted: true }
}

export async function listMenuItems(ownerId: string) {
  return listMenuItemsWithFilters({ ownerId })
}

export async function listMenuItemsWithFilters(params: {
  ownerId: string
  search?: string
  status?: string
  categoryId?: string
  popularFilter?: string
  sortBy?: string
  page?: number
  pageSize?: number
}) {
  const { restaurantId } = await getOwnerRestaurantContext(params.ownerId)
  const query: Record<string, unknown> = { restaurantId }

  if (params.status && params.status !== "all") {
    query.status = params.status === "Hidden" ? "archived" : params.status
  }

  if (params.categoryId && params.categoryId !== "all") {
    query.categoryId = params.categoryId
  }

  if (params.popularFilter === "popular") {
    query.isPopular = true
  } else if (params.popularFilter === "regular") {
    query.isPopular = false
  }

  if (params.search) {
    query.$or = [
      { name: { $regex: params.search, $options: "i" } },
      { slug: { $regex: params.search, $options: "i" } },
      { description: { $regex: params.search, $options: "i" } }
    ]
  }

  const sort: Record<string, SortOrder> =
    params.sortBy === "nameAsc"
      ? { name: 1 }
      : params.sortBy === "nameDesc"
        ? { name: -1 }
        : params.sortBy === "priceHigh"
          ? { basePrice: -1, updatedAt: -1 }
          : params.sortBy === "priceLow"
            ? { basePrice: 1, updatedAt: -1 }
            : { updatedAt: -1 }
  const page = Math.max(1, params.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20))
  const [items, total] = await Promise.all([
    MenuItemModel.find(query).sort(sort).skip((page - 1) * pageSize).limit(pageSize),
    MenuItemModel.countDocuments(query)
  ])

  return { items, total }
}

export async function createMenuItem(params: {
  ownerId: string
  categoryId: string
  name: string
  description?: string
  status: "active" | "archived"
  availability: "available" | "unavailable"
  kind: "simple" | "variant"
  basePrice: number
  variants?: unknown[]
  addOnGroups?: unknown[]
  isPopular?: boolean
}) {
  const { restaurantId } = await getOwnerRestaurantContext(params.ownerId)
  const category = await CategoryModel.findOne({
    _id: params.categoryId,
    restaurantId,
    status: "active"
  })

  if (!category) {
    throw new AppError(StatusCodes.BAD_REQUEST, "INVALID_CATEGORY", "Category is not available")
  }

  const menuItem = await MenuItemModel.create({
    restaurantId,
    categoryId: params.categoryId,
    name: params.name,
    slug: slugify(params.name),
    description: params.description ?? "",
    status: params.status,
    availability: params.availability,
    kind: params.kind,
    basePrice: params.basePrice,
    variants: params.variants ?? [],
    addOnGroups: params.addOnGroups ?? [],
    isPopular: params.isPopular ?? false
  })

  return menuItem
}

export async function updateMenuItem(params: {
  ownerId: string
  itemId: string
  categoryId?: string
  name?: string
  description?: string
  status?: "active" | "archived"
  availability?: "available" | "unavailable"
  kind?: "simple" | "variant"
  basePrice?: number
  variants?: unknown[]
  addOnGroups?: unknown[]
  isPopular?: boolean
}) {
  const { restaurantId } = await getOwnerRestaurantContext(params.ownerId)
  const menuItem = await MenuItemModel.findOne({ _id: params.itemId, restaurantId })

  if (!menuItem) {
    throw new AppError(StatusCodes.NOT_FOUND, "MENU_ITEM_NOT_FOUND", "Menu item not found")
  }

  if (params.categoryId !== undefined) {
    const category = await CategoryModel.findOne({
      _id: params.categoryId,
      restaurantId,
      status: "active"
    })

    if (!category) {
      throw new AppError(StatusCodes.BAD_REQUEST, "INVALID_CATEGORY", "Category is not available")
    }

    menuItem.categoryId = category._id
  }

  if (params.name !== undefined) {
    menuItem.name = params.name
    menuItem.slug = slugify(params.name)
  }

  if (params.description !== undefined) menuItem.description = params.description
  if (params.status !== undefined) menuItem.status = params.status
  if (params.availability !== undefined) menuItem.availability = params.availability
  if (params.kind !== undefined) menuItem.kind = params.kind
  if (params.basePrice !== undefined) menuItem.basePrice = params.basePrice
  if (params.variants !== undefined) {
    menuItem.set("variants", params.variants)
  }
  if (params.addOnGroups !== undefined) {
    menuItem.set("addOnGroups", params.addOnGroups)
  }
  if (params.isPopular !== undefined) menuItem.isPopular = params.isPopular

  await menuItem.save()
  return menuItem
}

export async function archiveMenuItem(params: { ownerId: string; itemId: string }) {
  return updateMenuItem({
    ownerId: params.ownerId,
    itemId: params.itemId,
    status: "archived"
  })
}

export async function deleteMenuItemPermanently(params: { ownerId: string; itemId: string }) {
  const { restaurantId } = await getOwnerRestaurantContext(params.ownerId)
  const menuItem = await MenuItemModel.findOne({ _id: params.itemId, restaurantId })

  if (!menuItem) {
    throw new AppError(StatusCodes.NOT_FOUND, "MENU_ITEM_NOT_FOUND", "Menu item not found")
  }

  await MenuItemModel.deleteOne({ _id: params.itemId, restaurantId })

  return { deleted: true }
}

export async function listOrders(params: {
  ownerId: string
  tab?: "live" | "history"
  status?: string
  search?: string
  paymentMethod?: string
  sortBy?: string
  preset?: string
  from?: string
  to?: string
  page?: number
  pageSize?: number
}) {
  const { restaurantId } = await getOwnerRestaurantContext(params.ownerId)
  const query: Record<string, unknown> = { restaurantId }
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

  if (params.tab === "live") {
    query.status = { $in: [...liveStatuses] }
  }

  if (params.tab === "history") {
    query.status = { $in: [...historyStatuses] }
  }

  if (params.status) {
    query.status = params.status
  }

  if (params.paymentMethod) {
    query.paymentMethod = params.paymentMethod
  }

  if (params.search) {
    query.$or = [
      { orderNumber: { $regex: params.search, $options: "i" } },
      { "customerSnapshot.fullName": { $regex: params.search, $options: "i" } },
      { "customerSnapshot.phone": { $regex: params.search, $options: "i" } }
    ]
  }

  let range: { start: Date; end: Date } | null = null
  switch (params.preset) {
    case "today":
      range = { start: startOfDay(now), end: endOfDay(now) }
      break
    case "yesterday": {
      const yesterday = new Date(now)
      yesterday.setDate(now.getDate() - 1)
      range = { start: startOfDay(yesterday), end: endOfDay(yesterday) }
      break
    }
    case "last7Days": {
      const start = new Date(now)
      start.setDate(now.getDate() - 6)
      range = { start: startOfDay(start), end: endOfDay(now) }
      break
    }
    case "last30Days": {
      const start = new Date(now)
      start.setDate(now.getDate() - 29)
      range = { start: startOfDay(start), end: endOfDay(now) }
      break
    }
    case "thisWeek": {
      const start = new Date(now)
      start.setDate(now.getDate() - now.getDay())
      range = { start: startOfDay(start), end: endOfDay(now) }
      break
    }
    case "thisMonth": {
      const start = new Date(now.getFullYear(), now.getMonth(), 1)
      range = { start: startOfDay(start), end: endOfDay(now) }
      break
    }
    case "custom":
      if (params.from) {
        range = {
          start: startOfDay(new Date(params.from)),
          end: endOfDay(new Date(params.to ?? params.from))
        }
      }
      break
    default:
      break
  }

  if (range) {
    query.createdAt = { $gte: range.start, $lte: range.end }
  }

  const sort: Record<string, SortOrder> =
    params.sortBy === "oldest"
      ? { createdAt: 1 }
      : params.sortBy === "highestValue"
        ? { "pricing.total": -1, createdAt: -1 }
        : { createdAt: -1 }
  const page = Math.max(1, params.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20))

  const [items, total] = await Promise.all([
    OrderModel.find(query).sort(sort).skip((page - 1) * pageSize).limit(pageSize),
    OrderModel.countDocuments(query)
  ])

  return { items, total }
}

export async function getOrderById(params: { ownerId: string; orderId: string }) {
  const { restaurantId } = await getOwnerRestaurantContext(params.ownerId)
  const order = await OrderModel.findOne({ _id: params.orderId, restaurantId })

  if (!order) {
    throw new AppError(StatusCodes.NOT_FOUND, "ORDER_NOT_FOUND", "Order not found")
  }

  return order
}

export async function transitionOrder(params: {
  ownerId: string
  orderId: string
  nextStatus: "Accepted" | "Rejected" | "Preparing" | "ReadyForPickup"
  actor: "owner"
  note?: string
}) {
  const { owner, restaurantId } = await getOwnerRestaurantContext(params.ownerId)
  const order = await OrderModel.findOne({ _id: params.orderId, restaurantId })

  if (!order) {
    throw new AppError(StatusCodes.NOT_FOUND, "ORDER_NOT_FOUND", "Order not found")
  }

  const allowedNextStatuses = ownerOrderTransitions[order.status] ?? []

  if (!allowedNextStatuses.includes(params.nextStatus)) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "INVALID_ORDER_TRANSITION",
      `Order cannot move from ${order.status} to ${params.nextStatus}`
    )
  }

  order.status = params.nextStatus
  order.history.push({
    status: params.nextStatus,
    actor: params.actor,
    note: params.note ?? "",
    createdAt: new Date()
  })

  if (params.nextStatus === "Rejected") {
    order.rejectionReason = params.note ?? ""
    order.terminalReason = "owner_rejected"
  }

  order.timestamps = {
    ...order.timestamps,
    [params.nextStatus]: new Date()
  }

  await order.save()

  await createOwnerNotification({
    ownerId: owner.id,
    restaurantId,
    type: "order",
    eventType: "order.updated",
    entityType: "order",
    entityId: order.id,
    title: getOrderActionTitle(params.nextStatus),
    description: `Order ${order.orderNumber} is now ${params.nextStatus}.`,
    actionPath: `/orders?order=${order.id}`
  })

  emitSocketEvent(`owner:${owner.id}`, "order.updated", order.toObject())
  emitSocketEvent(`restaurant:${restaurantId}`, "order.updated", order.toObject())

  return order
}

export async function transitionOrderBySystem(params: {
  orderId: string
  nextStatus: "PickedUp" | "Delivered" | "Cancelled"
  actor: "rider" | "system" | "admin"
  note?: string
}) {
  const order = await OrderModel.findById(params.orderId)

  if (!order) {
    throw new AppError(StatusCodes.NOT_FOUND, "ORDER_NOT_FOUND", "Order not found")
  }

  const allowedNextStatuses = systemOrderTransitions[order.status] ?? []

  if (!allowedNextStatuses.includes(params.nextStatus)) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "INVALID_ORDER_TRANSITION",
      `Order cannot move from ${order.status} to ${params.nextStatus}`
    )
  }

  order.status = params.nextStatus
  order.history.push({
    status: params.nextStatus,
    actor: params.actor,
    note: params.note ?? "",
    createdAt: new Date()
  })

  if (params.nextStatus === "Cancelled") {
    order.cancelledBy = params.actor
    order.terminalReason = params.note ?? "system_cancelled"
  }

  if (params.nextStatus === "Delivered") {
    order.terminalReason = "delivered"
  }

  order.timestamps = {
    ...order.timestamps,
    [params.nextStatus]: new Date()
  }

  await order.save()

  const restaurantOwner = await OwnerModel.findOne({ activeRestaurantId: order.restaurantId })

  if (restaurantOwner) {
    await createOwnerNotification({
      ownerId: restaurantOwner.id,
      restaurantId: order.restaurantId.toString(),
      type: "order",
      eventType: "order.updated",
      entityType: "order",
      entityId: order.id,
      title: getOrderActionTitle(params.nextStatus),
      description: `Order ${order.orderNumber} is now ${params.nextStatus}.`,
      actionPath: `/orders?order=${order.id}`
    })

    emitSocketEvent(`owner:${restaurantOwner.id}`, "order.updated", order.toObject())
  }

  emitSocketEvent(`restaurant:${order.restaurantId.toString()}`, "order.updated", order.toObject())

  return order
}

export async function listNotifications(ownerId: string) {
  return listNotificationsWithFilters({ ownerId })
}

export async function listNotificationsWithFilters(params: {
  ownerId: string
  filter?: string
  search?: string
  page?: number
  pageSize?: number
}) {
  const query: Record<string, unknown> = { ownerId: params.ownerId }

  if (params.filter === "unread") {
    query.isRead = false
  } else if (
    params.filter &&
    ["order", "payout", "system", "promotion", "support", "review"].includes(params.filter)
  ) {
    query.type = params.filter
  }

  if (params.search) {
    query.$or = [
      { title: { $regex: params.search, $options: "i" } },
      { description: { $regex: params.search, $options: "i" } },
      { eventType: { $regex: params.search, $options: "i" } }
    ]
  }

  const page = Math.max(1, params.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20))

  const [items, total, unreadCount] = await Promise.all([
    NotificationModel.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize),
    NotificationModel.countDocuments(query),
    NotificationModel.countDocuments({ ownerId: params.ownerId, isRead: false })
  ])

  return { items, total, unreadCount }
}

export async function markNotificationAsRead(params: { ownerId: string; notificationId: string }) {
  const notification = await NotificationModel.findOneAndUpdate(
    { _id: params.notificationId, ownerId: params.ownerId, isRead: false },
    { isRead: true, readAt: new Date() },
    { new: true }
  )

  if (!notification) {
    throw new AppError(
      StatusCodes.NOT_FOUND,
      "NOTIFICATION_NOT_FOUND",
      "Notification not found or already read"
    )
  }

  return notification
}

export async function markAllNotificationsAsRead(ownerId: string) {
  await NotificationModel.updateMany(
    { ownerId, isRead: false },
    { $set: { isRead: true, readAt: new Date() } }
  )

  return { updated: true }
}
