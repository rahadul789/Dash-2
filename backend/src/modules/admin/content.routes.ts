import { Router } from "express"

import { requireAuth, requireRole } from "../../common/middleware/auth"
import {
  getAdminPlatformContent,
  postAdminPlatformContentRollback,
  putAdminPlatformContent,
} from "./content.controller"

export const adminContentRouter = Router()

adminContentRouter.use(requireAuth, requireRole("admin"))
adminContentRouter.get("/platform-content", getAdminPlatformContent)
adminContentRouter.put("/platform-content", putAdminPlatformContent)
adminContentRouter.post("/platform-content/rollback", postAdminPlatformContentRollback)
