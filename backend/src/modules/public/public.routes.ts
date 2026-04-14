import { Router } from "express"

import { getPlatformContentPayload } from "./public.controller"

export const publicRouter = Router()

publicRouter.get("/content", getPlatformContentPayload)
