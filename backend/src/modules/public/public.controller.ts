import type { Request, Response } from "express"

import { sendSuccess } from "../../common/utils/api-response"
import { getPlatformContent } from "./content.service"

export async function getPlatformContentPayload(_req: Request, res: Response) {
  const data = await getPlatformContent()
  return sendSuccess(res, {
    data,
  })
}
