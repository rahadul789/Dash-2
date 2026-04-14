import { Router } from "express"

import { requireAuth, requireRole } from "../../common/middleware/auth"
import { getAdminSupportCases, postAdminSupportReply } from "./support.controller"

export const adminSupportRouter = Router()

adminSupportRouter.use(requireAuth, requireRole("admin"))
adminSupportRouter.get("/support-cases", getAdminSupportCases)
adminSupportRouter.post("/support-cases/:supportCaseId/reply", postAdminSupportReply)
