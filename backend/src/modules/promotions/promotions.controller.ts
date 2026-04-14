import type { Request, Response } from "express"
import { z } from "zod"

import type { AuthenticatedRequest } from "../../common/middleware/auth"
import { asyncHandler } from "../../common/utils/async-handler"
import { sendSuccess } from "../../common/utils/api-response"
import {
  createOwnerVoucher,
  deleteOwnerVoucher,
  listAdminVouchers,
  listOwnerVouchers,
  listOwnerVouchersWithFilters,
  updateOwnerVoucher
} from "./promotions.service"

const voucherSchema = z.object({
  fundedBy: z.enum(["owner", "platform", "shared"]),
  stackingRule: z.enum(["exclusive", "stackable"]),
  priority: z.number().int().min(0).optional(),
  mode: z.enum(["auto", "coupon"]),
  type: z.enum(["flat", "percentage", "free_delivery"]),
  name: z.string().min(1),
  code: z.string().optional(),
  discountValue: z.number().min(0).optional(),
  minimumOrderAmount: z.number().min(0).optional(),
  maxTotalUses: z.number().int().min(0).optional(),
  maxUsesPerUser: z.number().int().min(0).optional(),
  allowRepeatUsage: z.boolean().optional(),
  status: z.enum(["Draft", "Active"]).optional(),
  applicability: z.enum(["all", "categories", "items"]).optional(),
  categoryIds: z.array(z.string()).optional(),
  itemIds: z.array(z.string()).optional(),
  startsAt: z.string(),
  endsAt: z.string()
})

const ownerVoucherListQuerySchema = z.object({
  search: z.string().optional(),
  lifecycle: z.enum(["all", "Active", "Scheduled", "Expired", "Draft"]).optional(),
  mode: z.enum(["all", "auto", "coupon"]).optional(),
  type: z.enum(["all", "flat", "percentage", "free-delivery"]).optional(),
  sortBy: z.enum(["newestUpdated", "highestUses", "highestDiscount", "endingSoon"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional()
})

function getOwnerId(req: AuthenticatedRequest) {
  return req.user?.id ?? ""
}

function getStringParam(value: unknown) {
  if (typeof value === "string") return value
  if (Array.isArray(value)) {
    const firstValue = value[0]
    return typeof firstValue === "string" ? firstValue : ""
  }
  return ""
}

export const getOwnerVouchers = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const query = ownerVoucherListQuerySchema.parse({
    search: getStringParam(req.query.search) || undefined,
    lifecycle: getStringParam(req.query.lifecycle) || undefined,
    mode: getStringParam(req.query.mode) || undefined,
    type: getStringParam(req.query.type) || undefined,
    sortBy: getStringParam(req.query.sortBy) || undefined,
    page: getStringParam(req.query.page) || undefined,
    pageSize: getStringParam(req.query.pageSize) || undefined
  })
  const data =
    query.search || query.lifecycle || query.mode || query.type || query.sortBy || query.page || query.pageSize
      ? await listOwnerVouchersWithFilters({
          ownerId: getOwnerId(req),
          ...query
        })
      : await listOwnerVouchers(getOwnerId(req))
  return sendSuccess(res, { data })
})

export const postOwnerVoucher = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const payload = voucherSchema.parse(req.body)
  const data = await createOwnerVoucher({
    ownerId: getOwnerId(req),
    ...payload
  })
  return sendSuccess(res, { message: "Voucher created successfully", data })
})

export const patchOwnerVoucher = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const payload = voucherSchema.partial().parse(req.body)
  const data = await updateOwnerVoucher({
    ownerId: getOwnerId(req),
    voucherId: getStringParam(req.params.voucherId),
    ...payload
  })
  return sendSuccess(res, { message: "Voucher updated successfully", data })
})

export const getAdminVouchers = asyncHandler(async (_req: Request, res: Response) => {
  const data = await listAdminVouchers()
  return sendSuccess(res, { data })
})

export const deleteOwnerVoucherById = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const data = await deleteOwnerVoucher({
      ownerId: getOwnerId(req),
      voucherId: getStringParam(req.params.voucherId)
    })
    return sendSuccess(res, { message: "Voucher deleted successfully", data })
  }
)
