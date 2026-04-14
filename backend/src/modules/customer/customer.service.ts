import crypto from "node:crypto"

import { StatusCodes } from "http-status-codes"

import { AppError } from "../../common/utils/app-error"
import { createOtpSession } from "../auth/auth.service"
import {
  compareOtpCode,
  comparePassword,
  hashPassword,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken
} from "../auth/auth.utils"
import { OtpSessionModel, RestaurantModel } from "../auth/auth.model"
import { LedgerEntryModel } from "../owner/finance.model"
import { createOwnerNotification } from "../owner/operational.service"
import { ReviewModel } from "../owner/experience.model"
import {
  CategoryModel,
  MenuItemModel,
  OrderModel
} from "../owner/operational.model"
import {
  CustomerModel,
  CustomerRefreshTokenSessionModel,
  RestaurantCollectionModel,
  VoucherModel,
  VoucherRedemptionModel
} from "./customer.model"

const CUSTOMER_REFRESH_EXPIRY_DAYS = 30

function buildCustomerAuthPayload(params: {
  customerId: string
  fullName: string
  phone?: string
  email?: string
  profileImage?: { url?: string; publicId?: string }
  refreshToken: string
}) {
  return {
    accessToken: signAccessToken({
      subject: params.customerId,
      role: "customer"
    }),
    refreshToken: params.refreshToken,
    customer: {
      id: params.customerId,
      fullName: params.fullName,
      phone: params.phone ?? "",
      email: params.email ?? "",
      profileImage: params.profileImage ?? { url: "", publicId: "" }
    }
  }
}

async function createCustomerRefreshSession(params: {
  customerId: string
  userAgent?: string
  ipAddress?: string
}) {
  const tokenId = crypto.randomUUID()
  const refreshToken = signRefreshToken({
    subject: params.customerId,
    role: "customer",
    tokenId
  })

  const tokenHash = await hashPassword(refreshToken)

  await CustomerRefreshTokenSessionModel.create({
    customerId: params.customerId,
    tokenId,
    tokenHash,
    userAgent: params.userAgent ?? "",
    ipAddress: params.ipAddress ?? "",
    expiresAt: new Date(Date.now() + CUSTOMER_REFRESH_EXPIRY_DAYS * 24 * 60 * 60 * 1000)
  })

  return refreshToken
}

export async function startCustomerPhoneSignin(phone: string) {
  const otpSession = await createOtpSession({
    phone,
    purpose: "customer_phone_signin",
    referenceId: phone
  })

  return {
    verificationSessionId: otpSession.id,
    expiresInSeconds: 300
  }
}

export async function verifyCustomerPhoneSignin(params: {
  verificationSessionId: string
  otpCode: string
  fullName?: string
  userAgent?: string
  ipAddress?: string
}) {
  const otpSession = await OtpSessionModel.findById(params.verificationSessionId)

  if (!otpSession || otpSession.purpose !== "customer_phone_signin") {
    throw new AppError(StatusCodes.NOT_FOUND, "OTP_SESSION_NOT_FOUND", "Verification session not found")
  }

  if (otpSession.status !== "pending") {
    throw new AppError(StatusCodes.BAD_REQUEST, "OTP_NOT_ACTIVE", "OTP session is not active")
  }

  if (otpSession.expiresAt.getTime() < Date.now()) {
    otpSession.status = "expired"
    await otpSession.save()
    throw new AppError(StatusCodes.BAD_REQUEST, "OTP_EXPIRED", "OTP has expired")
  }

  const isOtpValid = await compareOtpCode(params.otpCode, otpSession.otpCodeHash)

  if (!isOtpValid) {
    throw new AppError(StatusCodes.BAD_REQUEST, "INVALID_OTP", "Invalid OTP code")
  }

  let customer = await CustomerModel.findOne({ phone: otpSession.phone })

  if (!customer) {
    customer = await CustomerModel.create({
      fullName: params.fullName?.trim() || "Foodbela Customer",
      phone: otpSession.phone,
      authProviders: ["phone"]
    })
  } else if (!customer.authProviders.includes("phone")) {
    customer.authProviders = [...customer.authProviders, "phone"]
    await customer.save()
  }

  customer.lastLoginAt = new Date()
  await customer.save()

  otpSession.status = "consumed"
  otpSession.verifiedAt = new Date()
  await otpSession.save()

  const refreshToken = await createCustomerRefreshSession({
    customerId: customer.id,
    userAgent: params.userAgent,
    ipAddress: params.ipAddress
  })

  return buildCustomerAuthPayload({
    customerId: customer.id,
    fullName: customer.fullName,
    phone: customer.phone,
    email: customer.email,
    profileImage: customer.profileImage,
    refreshToken
  })
}

export async function signinCustomerWithGoogle(params: {
  googleSub: string
  email: string
  fullName: string
  profileImage?: { url?: string; publicId?: string }
  userAgent?: string
  ipAddress?: string
}) {
  let customer = await CustomerModel.findOne({ googleSub: params.googleSub })

  if (!customer) {
    customer = await CustomerModel.create({
      googleSub: params.googleSub,
      email: params.email,
      fullName: params.fullName,
      profileImage: params.profileImage ?? { url: "", publicId: "" },
      authProviders: ["google"]
    })
  } else {
    customer.email = params.email
    customer.fullName = params.fullName
    customer.profileImage = {
      ...(customer.profileImage ?? { url: "", publicId: "" }),
      ...(params.profileImage ?? {})
    }
    if (!customer.authProviders.includes("google")) {
      customer.authProviders = [...customer.authProviders, "google"]
    }
    await customer.save()
  }

  customer.lastLoginAt = new Date()
  await customer.save()

  const refreshToken = await createCustomerRefreshSession({
    customerId: customer.id,
    userAgent: params.userAgent,
    ipAddress: params.ipAddress
  })

  return buildCustomerAuthPayload({
    customerId: customer.id,
    fullName: customer.fullName,
    phone: customer.phone,
    email: customer.email,
    profileImage: customer.profileImage,
    refreshToken
  })
}

export async function refreshCustomerSession(params: {
  refreshToken: string
  userAgent?: string
  ipAddress?: string
}) {
  const payload = verifyRefreshToken(params.refreshToken)

  if (!payload.tokenId) {
    throw new AppError(StatusCodes.UNAUTHORIZED, "INVALID_REFRESH_TOKEN", "Invalid refresh token")
  }

  const session = await CustomerRefreshTokenSessionModel.findOne({
    tokenId: payload.tokenId,
    customerId: payload.sub
  })

  if (!session || session.revokedAt) {
    throw new AppError(StatusCodes.UNAUTHORIZED, "SESSION_REVOKED", "Refresh session is not active")
  }

  if (session.expiresAt.getTime() < Date.now()) {
    throw new AppError(StatusCodes.UNAUTHORIZED, "SESSION_EXPIRED", "Refresh session has expired")
  }

  const isValid = await comparePassword(params.refreshToken, session.tokenHash)

  if (!isValid) {
    throw new AppError(StatusCodes.UNAUTHORIZED, "INVALID_REFRESH_TOKEN", "Invalid refresh token")
  }

  const customer = await CustomerModel.findById(payload.sub)

  if (!customer) {
    throw new AppError(StatusCodes.NOT_FOUND, "CUSTOMER_NOT_FOUND", "Customer not found")
  }

  session.revokedAt = new Date()
  await session.save()

  const refreshToken = await createCustomerRefreshSession({
    customerId: customer.id,
    userAgent: params.userAgent,
    ipAddress: params.ipAddress
  })

  return buildCustomerAuthPayload({
    customerId: customer.id,
    fullName: customer.fullName,
    phone: customer.phone,
    email: customer.email,
    profileImage: customer.profileImage,
    refreshToken
  })
}

export async function logoutCustomerSession(refreshToken: string) {
  const payload = verifyRefreshToken(refreshToken)

  if (!payload.tokenId) {
    return { revoked: true }
  }

  await CustomerRefreshTokenSessionModel.findOneAndUpdate(
    { tokenId: payload.tokenId, customerId: payload.sub, revokedAt: null },
    { revokedAt: new Date() }
  )

  return { revoked: true }
}

function getVisibleRestaurantQuery() {
  return {
    "runtime.isVisible": true,
    "runtime.isOnline": true
  }
}

export async function listDiscoverableRestaurants(params?: {
  search?: string
  collectionKey?: string
}) {
  const query: Record<string, unknown> = getVisibleRestaurantQuery()

  if (params?.search) {
    query.name = { $regex: params.search, $options: "i" }
  }

  if (params?.collectionKey) {
    const collection = await RestaurantCollectionModel.findOne({
      key: params.collectionKey,
      isActive: true
    })

    if (!collection) {
      return []
    }

    query._id = { $in: collection.restaurantIds }
  }

  return RestaurantModel.find(query).sort({ "discovery.featuredSortOrder": 1, createdAt: -1 })
}

export async function getCustomerDiscoveryHome() {
  const [featuredCollection, featuredRestaurants, activeOffers] = await Promise.all([
    RestaurantCollectionModel.findOne({ key: "featured_restaurants", isActive: true }),
    listDiscoverableRestaurants({ collectionKey: "featured_restaurants" }),
    VoucherModel.find({
      status: "Active",
      startsAt: { $lte: new Date() },
      endsAt: { $gte: new Date() }
    }).limit(20)
  ])

  const featuredIds = new Set(featuredCollection?.restaurantIds.map((id) => id.toString()) ?? [])
  const restaurantIdsWithOffers = [...new Set(activeOffers.map((offer) => offer.restaurantId.toString()))]

  const offerRestaurants = restaurantIdsWithOffers.length
    ? await RestaurantModel.find({
        ...getVisibleRestaurantQuery(),
        _id: { $in: restaurantIdsWithOffers }
      })
    : []

  return {
    featuredRestaurants: featuredRestaurants.filter((restaurant) => featuredIds.has(restaurant.id)),
    restaurantsWithOffers: offerRestaurants,
    activeOffers
  }
}

export async function getCustomerRestaurantDetails(restaurantId: string) {
  const restaurant = await RestaurantModel.findOne({
    _id: restaurantId,
    ...getVisibleRestaurantQuery()
  })

  if (!restaurant) {
    throw new AppError(StatusCodes.NOT_FOUND, "RESTAURANT_NOT_FOUND", "Restaurant not found")
  }

  const [categories, menuItems, activeOffers] = await Promise.all([
    CategoryModel.find({ restaurantId: restaurant._id, status: "active" }).sort({ displayOrder: 1 }),
    MenuItemModel.find({
      restaurantId: restaurant._id,
      status: "active",
      availability: "available"
    }).sort({ createdAt: -1 }),
    VoucherModel.find({
      restaurantId: restaurant._id,
      status: "Active",
      startsAt: { $lte: new Date() },
      endsAt: { $gte: new Date() }
    }).sort({ priority: -1 })
  ])

  return {
    restaurant,
    categories,
    menuItems,
    activeOffers
  }
}

type CartInputItem = {
  itemId: string
  quantity: number
  selectedVariantOptions?: Array<{ groupName: string; optionLabel: string }>
  selectedAddOnOptions?: Array<{ groupName: string; optionLabel: string }>
}

function ensureCustomerIdentity(customerId?: string) {
  if (!customerId) {
    throw new AppError(StatusCodes.UNAUTHORIZED, "UNAUTHORIZED", "Customer authentication required")
  }

  return customerId
}

async function getCustomerById(customerId: string) {
  const customer = await CustomerModel.findById(customerId)

  if (!customer) {
    throw new AppError(StatusCodes.NOT_FOUND, "CUSTOMER_NOT_FOUND", "Customer not found")
  }

  return customer
}

function resolveSelectedVariantPrice(
  variants: Array<{
    name?: string
    options?: Array<{ label?: string; priceDelta?: number }>
  }>,
  selectedVariantOptions?: Array<{ groupName: string; optionLabel: string }>
) {
  if (!selectedVariantOptions?.length) return 0

  return selectedVariantOptions.reduce((total, selectedOption) => {
    const group = variants.find((variant) => variant.name === selectedOption.groupName)
    const option = group?.options?.find((item) => item.label === selectedOption.optionLabel)
    return total + (option?.priceDelta ?? 0)
  }, 0)
}

function resolveSelectedAddOnPrice(
  addOnGroups: Array<{
    name?: string
    options?: Array<{ label?: string; price?: number }>
  }>,
  selectedAddOnOptions?: Array<{ groupName: string; optionLabel: string }>
) {
  if (!selectedAddOnOptions?.length) return 0

  return selectedAddOnOptions.reduce((total, selectedOption) => {
    const group = addOnGroups.find((addOnGroup) => addOnGroup.name === selectedOption.groupName)
    const option = group?.options?.find((item) => item.label === selectedOption.optionLabel)
    return total + (option?.price ?? 0)
  }, 0)
}

async function resolveActiveVoucher(params: {
  restaurantId: string
  voucherCode?: string
  subtotal: number
  customerId?: string
}) {
  const now = new Date()
  const activeVouchers = await VoucherModel.find({
    restaurantId: params.restaurantId,
    status: "Active",
    startsAt: { $lte: now },
    endsAt: { $gte: now }
  }).sort({ priority: -1, createdAt: 1 })

  const eligibleVouchers = []

  for (const voucher of activeVouchers) {
    if (voucher.minimumOrderAmount > params.subtotal) {
      continue
    }

    if (voucher.maxTotalUses > 0) {
      const totalUses = await VoucherRedemptionModel.countDocuments({ voucherId: voucher._id })
      if (totalUses >= voucher.maxTotalUses) {
        continue
      }
    }

    if (params.customerId && voucher.maxUsesPerUser > 0) {
      const customerUses = await VoucherRedemptionModel.countDocuments({
        voucherId: voucher._id,
        "voucherSnapshot.customerId": params.customerId
      })
      if (customerUses >= voucher.maxUsesPerUser) {
        continue
      }
    }

    eligibleVouchers.push(voucher)
  }

  const autoVoucher = eligibleVouchers.find((voucher) => voucher.mode === "auto") ?? null

  if (!params.voucherCode) {
    return autoVoucher ? [autoVoucher] : []
  }

  const couponVoucher = eligibleVouchers.find(
    (voucher) => voucher.mode === "coupon" && voucher.code === params.voucherCode
  )

  if (!couponVoucher) {
    throw new AppError(StatusCodes.BAD_REQUEST, "VOUCHER_NOT_FOUND", "Voucher code is invalid")
  }

  if (!autoVoucher) {
    return [couponVoucher]
  }

  if (autoVoucher.stackingRule === "stackable" && couponVoucher.stackingRule === "stackable") {
    return [autoVoucher, couponVoucher].sort((a, b) => b.priority - a.priority)
  }

  return [autoVoucher, couponVoucher].sort((a, b) => b.priority - a.priority).slice(0, 1)
}

function calculateVoucherDiscount(params: {
  voucher: {
    type?: string
    discountValue?: number
  }
  subtotal: number
  deliveryFee: number
}) {
  if (params.voucher.type === "flat") {
    return Math.min(params.voucher.discountValue ?? 0, params.subtotal)
  }

  if (params.voucher.type === "percentage") {
    const rawDiscount = ((params.voucher.discountValue ?? 0) / 100) * params.subtotal
    return Math.min(rawDiscount, params.subtotal)
  }

  if (params.voucher.type === "free_delivery") {
    return Math.min(params.deliveryFee, params.deliveryFee)
  }

  return 0
}

function summarizeAppliedVouchers(
  vouchers: Array<{
    id: string
    code?: string
    name: string
    type: string
    mode: string
  }>
) {
  return vouchers.map((voucher) => ({
    id: voucher.id,
    code: voucher.code,
    name: voucher.name,
    type: voucher.type,
    mode: voucher.mode
  }))
}

export async function quoteCustomerCart(params: {
  restaurantId: string
  items: CartInputItem[]
  voucherCode?: string
  customerId?: string
}) {
  const restaurant = await RestaurantModel.findOne({
    _id: params.restaurantId,
    ...getVisibleRestaurantQuery()
  })

  if (!restaurant) {
    throw new AppError(StatusCodes.NOT_FOUND, "RESTAURANT_NOT_FOUND", "Restaurant not found")
  }

  if (!params.items.length) {
    throw new AppError(StatusCodes.BAD_REQUEST, "CART_EMPTY", "Add at least one item to continue")
  }

  const menuItemIds = params.items.map((item) => item.itemId)
  const menuItems = await MenuItemModel.find({
    _id: { $in: menuItemIds },
    restaurantId: restaurant._id,
    status: "active",
    availability: "available"
  })

  const menuItemMap = new Map(menuItems.map((item) => [item.id, item]))

  const resolvedItems = params.items.map((cartItem) => {
    const menuItem = menuItemMap.get(cartItem.itemId)

    if (!menuItem) {
      throw new AppError(
        StatusCodes.BAD_REQUEST,
        "MENU_ITEM_NOT_AVAILABLE",
        "One or more selected items are not available"
      )
    }

    const variantPrice = resolveSelectedVariantPrice(
      menuItem.variants.map((variant) => ({
        name: variant.name,
        options: variant.options.map((option) => ({
          label: option.label,
          priceDelta: option.priceDelta
        }))
      })),
      cartItem.selectedVariantOptions
    )

    const addOnPrice = resolveSelectedAddOnPrice(
      menuItem.addOnGroups.map((group) => ({
        name: group.name,
        options: group.options.map((option) => ({
          label: option.label,
          price: option.price
        }))
      })),
      cartItem.selectedAddOnOptions
    )

    const unitPrice = menuItem.basePrice + variantPrice + addOnPrice
    const lineTotal = unitPrice * cartItem.quantity

    return {
      itemId: menuItem.id,
      name: menuItem.name,
      quantity: cartItem.quantity,
      unitPrice,
      lineTotal,
      selectedVariantOptions: cartItem.selectedVariantOptions ?? [],
      selectedAddOnOptions: cartItem.selectedAddOnOptions ?? []
    }
  })

  const subtotal = resolvedItems.reduce((sum, item) => sum + item.lineTotal, 0)
  const deliveryFee = subtotal >= 500 ? 0 : 40
  const vouchers = await resolveActiveVoucher({
    restaurantId: restaurant.id,
    voucherCode: params.voucherCode,
    subtotal,
    customerId: params.customerId
  })

  const discountAmount = vouchers.reduce((totalDiscount, voucher) => {
    const baseDeliveryFee =
      voucher.type === "free_delivery" ? deliveryFee : 0
    return (
      totalDiscount +
      calculateVoucherDiscount({
        voucher,
        subtotal: Math.max(subtotal - totalDiscount, 0),
        deliveryFee: baseDeliveryFee
      })
    )
  }, 0)

  const total = Math.max(subtotal + deliveryFee - discountAmount, 0)

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name
    },
    items: resolvedItems,
    pricing: {
      subtotal,
      deliveryFee,
      discountAmount,
      total
    },
    appliedVouchers: summarizeAppliedVouchers(
      vouchers.map((voucher) => ({
        id: voucher.id,
        code: voucher.code,
        name: voucher.name,
        type: voucher.type,
        mode: voucher.mode
      }))
    )
  }
}

export async function placeCustomerOrder(params: {
  customerId: string
  restaurantId: string
  items: CartInputItem[]
  voucherCode?: string
  paymentMethod: string
  note?: string
  deliveryAddress: {
    label: string
    addressLine: string
    latitude?: number | null
    longitude?: number | null
  }
}) {
  const customerId = ensureCustomerIdentity(params.customerId)
  const customer = await getCustomerById(customerId)
  const quote = await quoteCustomerCart({
    restaurantId: params.restaurantId,
    items: params.items,
    voucherCode: params.voucherCode,
    customerId
  })

  const restaurant = await RestaurantModel.findById(params.restaurantId)

  if (!restaurant) {
    throw new AppError(StatusCodes.NOT_FOUND, "RESTAURANT_NOT_FOUND", "Restaurant not found")
  }

  const order = await OrderModel.create({
    restaurantId: params.restaurantId,
    customerId: customer.id,
    orderNumber: `FB-${Date.now()}`,
    status: "New",
    paymentMethod: params.paymentMethod,
    paymentStatus: params.paymentMethod.toLowerCase() === "cash" ? "pending" : "paid",
    pricing: quote.pricing,
    customerSnapshot: {
      id: customer.id,
      fullName: customer.fullName,
      phone: customer.phone,
      deliveryAddress: params.deliveryAddress
    },
    itemsSnapshot: quote.items,
    history: [
      {
        status: "New",
        actor: "customer",
        note: params.note ?? "",
        createdAt: new Date()
      }
    ],
    timestamps: {
      placedAt: new Date()
    }
  })

  if (quote.appliedVouchers.length) {
    await Promise.all(
      quote.appliedVouchers.map((voucher) =>
        VoucherRedemptionModel.create({
          orderId: order._id,
          restaurantId: params.restaurantId,
          voucherId: voucher.id,
          voucherSnapshot: {
            ...voucher,
            customerId
          },
          discountBreakdown: {
            discountAmount: quote.pricing.discountAmount
          }
        })
      )
    )
  }

  const subtotal = quote.pricing.subtotal
  const commission = Math.round(subtotal * 0.15)
  const discountCost = quote.pricing.discountAmount
  const deliveryCost = quote.pricing.deliveryFee
  const netAmount = subtotal - commission - discountCost

  await LedgerEntryModel.create({
    restaurantId: params.restaurantId,
    orderId: order._id,
    sourceEntityType: "order",
    sourceEntityId: order.id,
    entryType: "earning",
    grossAmount: subtotal,
    commission,
    discountCost,
    deliveryCost,
    netAmount,
    settlementStatus: "pending",
    availableAt: null
  })

  await createOwnerNotification({
    ownerId: restaurant.ownerId.toString(),
    restaurantId: restaurant.id,
    type: "order",
    eventType: "order.created",
    entityType: "order",
    entityId: order.id,
    title: "New order received",
    description: `Order ${order.orderNumber} has been placed.`,
    actionPath: `/orders?orderId=${order.id}`
  })

  return {
    order,
    quote
  }
}

export async function listCustomerOrders(customerId: string) {
  const safeCustomerId = ensureCustomerIdentity(customerId)
  return OrderModel.find({ customerId: safeCustomerId }).sort({ createdAt: -1 })
}

export async function getCustomerOrderDetails(params: { customerId: string; orderId: string }) {
  const safeCustomerId = ensureCustomerIdentity(params.customerId)
  const order = await OrderModel.findOne({ _id: params.orderId, customerId: safeCustomerId })

  if (!order) {
    throw new AppError(StatusCodes.NOT_FOUND, "ORDER_NOT_FOUND", "Order not found")
  }

  return order
}

export async function cancelCustomerOrder(params: {
  customerId: string
  orderId: string
  reason?: string
}) {
  const safeCustomerId = ensureCustomerIdentity(params.customerId)
  const order = await OrderModel.findOne({ _id: params.orderId, customerId: safeCustomerId })

  if (!order) {
    throw new AppError(StatusCodes.NOT_FOUND, "ORDER_NOT_FOUND", "Order not found")
  }

  if (!["New", "Accepted"].includes(order.status)) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "ORDER_CANCELLATION_NOT_ALLOWED",
      "This order can no longer be cancelled"
    )
  }

  order.status = "Cancelled"
  order.cancelledBy = "customer"
  order.terminalReason = params.reason ?? "customer_cancelled"
  order.history.push({
    status: "Cancelled",
    actor: "customer",
    note: params.reason ?? "",
    createdAt: new Date()
  })
  order.timestamps = {
    ...order.timestamps,
    cancelledAt: new Date()
  }

  await order.save()

  const restaurant = await RestaurantModel.findById(order.restaurantId)
  if (restaurant) {
    await createOwnerNotification({
      ownerId: restaurant.ownerId.toString(),
      restaurantId: restaurant.id,
      type: "order",
      eventType: "order.updated",
      entityType: "order",
      entityId: order.id,
      title: "Order cancelled by customer",
      description: `Order ${order.orderNumber} was cancelled by the customer.`,
      actionPath: `/orders?orderId=${order.id}`
    })
  }

  return order
}

export async function createCustomerReview(params: {
  customerId: string
  orderId: string
  rating: number
  comment?: string
}) {
  const safeCustomerId = ensureCustomerIdentity(params.customerId)
  const order = await OrderModel.findOne({
    _id: params.orderId,
    customerId: safeCustomerId,
    status: "Delivered"
  })

  if (!order) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "REVIEW_NOT_ALLOWED",
      "Reviews can only be added to delivered orders"
    )
  }

  const existingReview = await ReviewModel.findOne({
    orderId: order._id,
    customerId: safeCustomerId
  })

  if (existingReview) {
    throw new AppError(
      StatusCodes.CONFLICT,
      "REVIEW_ALREADY_EXISTS",
      "A review has already been submitted for this order"
    )
  }

  const review = await ReviewModel.create({
    restaurantId: order.restaurantId,
    customerId: safeCustomerId,
    orderId: order._id,
    rating: params.rating,
    comment: params.comment ?? ""
  })

  const restaurant = await RestaurantModel.findById(order.restaurantId)
  if (restaurant) {
    await createOwnerNotification({
      ownerId: restaurant.ownerId.toString(),
      restaurantId: restaurant.id,
      type: "review",
      eventType: "review.created",
      entityType: "review",
      entityId: review.id,
      title: "New customer review",
      description: `A ${params.rating}-star review was added for order ${order.orderNumber}.`,
      actionPath: `/reviews?reviewId=${review.id}`
    })
  }

  return review
}
