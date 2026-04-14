import type { Request, Response } from "express"

import { sendSuccess } from "../../common/utils/api-response"

export function getHealth(_req: Request, res: Response) {
  return sendSuccess(res, {
    message: "Backend is healthy",
    data: {
      status: "ok",
      timestamp: new Date().toISOString()
    }
  })
}
