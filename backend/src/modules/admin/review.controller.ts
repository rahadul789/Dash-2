import type { Response } from "express"
import { z } from "zod"

import type { AuthenticatedRequest } from "../../common/middleware/auth"
import { asyncHandler } from "../../common/utils/async-handler"
import { sendSuccess } from "../../common/utils/api-response"
import {
  approveReviewCase,
  listReviewCases,
  moveReviewCaseToUnderReview,
  rejectReviewCase
} from "./review.service"

const listReviewCasesQuerySchema = z.object({
  status: z.enum(["submitted", "under_review", "approved", "rejected"]).optional()
})

const rejectReviewCaseSchema = z.object({
  reviewNote: z.string().min(1),
  reviewIssues: z.array(
    z.object({
      section: z.string().min(1),
      title: z.string().min(1),
      fields: z.array(z.string()).optional(),
      note: z.string().optional()
    })
  )
})

function getAdminId(req: AuthenticatedRequest) {
  return req.user?.id ?? "system-admin"
}

function getStringParam(value: unknown) {
  if (typeof value === "string") {
    return value
  }

  if (Array.isArray(value)) {
    const firstValue = value[0]
    return typeof firstValue === "string" ? firstValue : ""
  }

  return ""
}

export const getAdminReviewCases = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const query = listReviewCasesQuerySchema.parse({
      status: getStringParam(req.query.status)
    })
    const reviewCases = await listReviewCases(query.status)

    return sendSuccess(res, {
      data: reviewCases
    })
  }
)

export const startAdminReview = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const result = await moveReviewCaseToUnderReview(
    getStringParam(req.params.reviewCaseId),
    getAdminId(req)
  )

  return sendSuccess(res, {
    message: "Review moved to under review",
    data: result
  })
})

export const rejectAdminReview = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const payload = rejectReviewCaseSchema.parse(req.body)
  const result = await rejectReviewCase({
    reviewCaseId: getStringParam(req.params.reviewCaseId),
    adminId: getAdminId(req),
    reviewNote: payload.reviewNote,
    reviewIssues: payload.reviewIssues
  })

  return sendSuccess(res, {
    message: "Review rejected successfully",
    data: result
  })
})

export const approveAdminReview = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const result = await approveReviewCase(getStringParam(req.params.reviewCaseId), getAdminId(req))

  return sendSuccess(res, {
    message: "Review approved and restaurant published successfully",
    data: result
  })
})
