import type { Request, Response } from "express"
import { StatusCodes } from "http-status-codes"
import { z } from "zod"

import { asyncHandler } from "../../common/utils/async-handler"
import { sendSuccess } from "../../common/utils/api-response"
import {
  cancelCustomerOrder,
  createCustomerReview,
  getCustomerDiscoveryHome,
  getCustomerOrderDetails,
  getCustomerRestaurantDetails,
  listCustomerOrders,
  listDiscoverableRestaurants,
  logoutCustomerSession,
  placeCustomerOrder,
  quoteCustomerCart,
  refreshCustomerSession,
  signinCustomerWithGoogle,
  startCustomerPhoneSignin,
  verifyCustomerPhoneSignin
} from "./customer.service"

const customerPhoneStartSchema = z.object({
  phone: z.string().regex(/^01\d{9}$/)
})

const customerPhoneVerifySchema = z.object({
  verificationSessionId: z.string().min(1),
  otpCode: z.string().length(6),
  fullName: z.string().optional()
})

const customerGoogleSigninSchema = z.object({
  googleSub: z.string().min(1),
  email: z.string().email(),
  fullName: z.string().min(1),
  profileImage: z
    .object({
      url: z.string().optional(),
      publicId: z.string().optional()
    })
    .optional()
})

const refreshSchema = z.object({
  refreshToken: z.string().min(1)
})

const logoutSchema = z.object({
  refreshToken: z.string().min(1)
})

const discoveryListQuerySchema = z.object({
  search: z.string().optional(),
  collectionKey: z.string().optional()
})

const cartItemSchema = z.object({
  itemId: z.string().min(1),
  quantity: z.number().int().positive(),
  selectedVariantOptions: z
    .array(
      z.object({
        groupName: z.string(),
        optionLabel: z.string()
      })
    )
    .optional(),
  selectedAddOnOptions: z
    .array(
      z.object({
        groupName: z.string(),
        optionLabel: z.string()
      })
    )
    .optional()
})

const cartQuoteSchema = z.object({
  restaurantId: z.string().min(1),
  items: z.array(cartItemSchema).min(1),
  voucherCode: z.string().optional()
})

const placeOrderSchema = z.object({
  restaurantId: z.string().min(1),
  items: z.array(cartItemSchema).min(1),
  voucherCode: z.string().optional(),
  paymentMethod: z.string().min(1),
  note: z.string().optional(),
  deliveryAddress: z.object({
    label: z.string().min(1),
    addressLine: z.string().min(1),
    latitude: z.number().nullable().optional(),
    longitude: z.number().nullable().optional()
  })
})

const cancelOrderSchema = z.object({
  reason: z.string().optional()
})

const createReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().optional()
})

function getStringValue(value: unknown) {
  if (typeof value === "string") return value
  if (Array.isArray(value)) {
    const firstValue = value[0]
    return typeof firstValue === "string" ? firstValue : ""
  }
  return ""
}

export const startCustomerPhoneAuth = asyncHandler(async (req: Request, res: Response) => {
  const payload = customerPhoneStartSchema.parse(req.body)
  const data = await startCustomerPhoneSignin(payload.phone)

  return sendSuccess(res, {
    statusCode: StatusCodes.ACCEPTED,
    message: "Customer OTP sent successfully",
    data
  })
})

export const verifyCustomerPhoneAuth = asyncHandler(async (req: Request, res: Response) => {
  const payload = customerPhoneVerifySchema.parse(req.body)
  const data = await verifyCustomerPhoneSignin({
    ...payload,
    userAgent: req.headers["user-agent"],
    ipAddress: req.ip
  })

  return sendSuccess(res, {
    message: "Customer signed in successfully",
    data
  })
})

export const signinCustomerGoogle = asyncHandler(async (req: Request, res: Response) => {
  const payload = customerGoogleSigninSchema.parse(req.body)
  const data = await signinCustomerWithGoogle({
    ...payload,
    userAgent: req.headers["user-agent"],
    ipAddress: req.ip
  })

  return sendSuccess(res, {
    message: "Customer signed in with Google successfully",
    data
  })
})

export const refreshCustomerAuth = asyncHandler(async (req: Request, res: Response) => {
  const payload = refreshSchema.parse(req.body)
  const data = await refreshCustomerSession({
    refreshToken: payload.refreshToken,
    userAgent: req.headers["user-agent"],
    ipAddress: req.ip
  })

  return sendSuccess(res, {
    message: "Customer session refreshed successfully",
    data
  })
})

export const logoutCustomerAuth = asyncHandler(async (req: Request, res: Response) => {
  const payload = logoutSchema.parse(req.body)
  const data = await logoutCustomerSession(payload.refreshToken)

  return sendSuccess(res, {
    message: "Customer signed out successfully",
    data
  })
})

export const getCustomerDiscovery = asyncHandler(async (req: Request, res: Response) => {
  const query = discoveryListQuerySchema.parse({
    search: getStringValue(req.query.search) || undefined,
    collectionKey: getStringValue(req.query.collectionKey) || undefined
  })
  const data = await listDiscoverableRestaurants(query)

  return sendSuccess(res, { data })
})

export const getCustomerDiscoveryHomePage = asyncHandler(
  async (_req: Request, res: Response) => {
    const data = await getCustomerDiscoveryHome()
    return sendSuccess(res, { data })
  }
)

export const getCustomerRestaurant = asyncHandler(async (req: Request, res: Response) => {
  const data = await getCustomerRestaurantDetails(getStringValue(req.params.restaurantId))
  return sendSuccess(res, { data })
})

export const postCustomerCartQuote = asyncHandler(async (req: Request, res: Response) => {
  const payload = cartQuoteSchema.parse(req.body)
  const data = await quoteCustomerCart(payload)

  return sendSuccess(res, {
    message: "Cart quote calculated successfully",
    data
  })
})

export const postCustomerOrder = asyncHandler(async (req: Request, res: Response) => {
  const payload = placeOrderSchema.parse(req.body)
  const data = await placeCustomerOrder({
    customerId: req.user?.id ?? "",
    ...payload
  })

  return sendSuccess(res, {
    statusCode: StatusCodes.CREATED,
    message: "Order placed successfully",
    data
  })
})

export const getCustomerOrders = asyncHandler(async (req: Request, res: Response) => {
  const data = await listCustomerOrders(req.user?.id ?? "")
  return sendSuccess(res, { data })
})

export const getCustomerOrder = asyncHandler(async (req: Request, res: Response) => {
  const data = await getCustomerOrderDetails({
    customerId: req.user?.id ?? "",
    orderId: getStringValue(req.params.orderId)
  })
  return sendSuccess(res, { data })
})

export const postCustomerOrderCancel = asyncHandler(async (req: Request, res: Response) => {
  const payload = cancelOrderSchema.parse(req.body)
  const data = await cancelCustomerOrder({
    customerId: req.user?.id ?? "",
    orderId: getStringValue(req.params.orderId),
    reason: payload.reason
  })

  return sendSuccess(res, {
    message: "Order cancelled successfully",
    data
  })
})

export const postCustomerReview = asyncHandler(async (req: Request, res: Response) => {
  const payload = createReviewSchema.parse(req.body)
  const data = await createCustomerReview({
    customerId: req.user?.id ?? "",
    orderId: getStringValue(req.params.orderId),
    rating: payload.rating,
    comment: payload.comment
  })

  return sendSuccess(res, {
    statusCode: StatusCodes.CREATED,
    message: "Review submitted successfully",
    data
  })
})
