import { Router } from "express"

import { requireAuth, requireRole } from "../../common/middleware/auth"
import { postAdminOrderTransition } from "./operations.controller"

export const adminOperationsRouter = Router()

adminOperationsRouter.use(requireAuth, requireRole("admin"))

adminOperationsRouter.post("/orders/:orderId/transition", postAdminOrderTransition)
