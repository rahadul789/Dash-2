import type { Response } from "express"
import { z } from "zod"

import type { AuthenticatedRequest } from "../../common/middleware/auth"
import { asyncHandler } from "../../common/utils/async-handler"
import { sendSuccess } from "../../common/utils/api-response"
import { transitionOrderBySystem } from "../owner/operational.service"

const adminOrderTransitionSchema = z.object({
  nextStatus: z.enum(["PickedUp", "Delivered", "Cancelled"]),
  actor: z.enum(["rider", "system", "admin"]),
  note: z.string().optional()
})

function getStringParam(value: unknown) {
  if (typeof value === "string") return value
  if (Array.isArray(value)) {
    const firstValue = value[0]
    return typeof firstValue === "string" ? firstValue : ""
  }
  return ""
}

export const postAdminOrderTransition = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const payload = adminOrderTransitionSchema.parse(req.body)
    const data = await transitionOrderBySystem({
      orderId: getStringParam(req.params.orderId),
      nextStatus: payload.nextStatus,
      actor: payload.actor,
      note: payload.note
    })

    return sendSuccess(res, {
      message: "Order transitioned successfully",
      data
    })
  }
)
