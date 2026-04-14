import { z } from "zod"
import type { Request, Response } from "express"

import { asyncHandler } from "../../common/utils/async-handler"
import { sendSuccess } from "../../common/utils/api-response"
import { replySupportCase, listSupportCases } from "./support.service"
import type { AuthenticatedRequest } from "../../common/middleware/auth"

const supportReplySchema = z.object({
  message: z.string().trim().min(1, "Message is required"),
  status: z.enum(["open", "in_progress", "resolved", "closed"]).optional()
})

function getStringParam(value: unknown) {
  return typeof value === "string" ? value : ""
}

export const getAdminSupportCases = asyncHandler(async (req: Request, res: Response) => {
  const status = req.query.status ? String(req.query.status) : undefined
  const data = await listSupportCases(
    status && ["open", "in_progress", "resolved", "closed"].includes(status)
      ? (status as "open" | "in_progress" | "resolved" | "closed")
      : undefined
  )
  return sendSuccess(res, { data })
})

export const postAdminSupportReply = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const payload = supportReplySchema.parse(req.body)
  const data = await replySupportCase({
    supportCaseId: getStringParam(req.params.supportCaseId),
    adminId: req.user?.id ?? "system-admin",
    message: payload.message,
    status: payload.status
  })
  return sendSuccess(res, { message: "Support reply sent successfully", data })
})
