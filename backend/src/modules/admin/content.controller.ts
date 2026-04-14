import type { Response } from "express"

import { asyncHandler } from "../../common/utils/async-handler"
import { sendSuccess } from "../../common/utils/api-response"
import type { AuthenticatedRequest } from "../../common/middleware/auth"
import {
  getAdminEditablePlatformContent,
  rollbackPlatformContent,
  updatePlatformContent,
} from "../public/content.service"

export const getAdminPlatformContent = asyncHandler(
  async (_req: AuthenticatedRequest, res: Response) => {
    const data = await getAdminEditablePlatformContent()
    return sendSuccess(res, { data })
  }
)

export const putAdminPlatformContent = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const data = await updatePlatformContent({
      content: req.body,
      adminId: req.user?.id ?? "system-admin",
    })

    return sendSuccess(res, {
      message: "Platform content updated successfully",
      data,
    })
  }
)

export const postAdminPlatformContentRollback = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const updatedAt =
      typeof req.body?.updatedAt === "string" ? req.body.updatedAt.trim() : ""

    const data = await rollbackPlatformContent({
      updatedAt,
      adminId: req.user?.id ?? "system-admin",
    })

    return sendSuccess(res, {
      message: "Platform content restored successfully",
      data,
    })
  }
)
