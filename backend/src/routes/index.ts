import { Router } from "express"

import { adminAuthRouter } from "../modules/admin/admin.routes"
import { adminContentRouter } from "../modules/admin/content.routes"
import { adminReviewRouter } from "../modules/admin/review.routes"
import { adminOperationsRouter } from "../modules/admin/operations.routes"
import { adminSupportRouter } from "../modules/admin/support.routes"
import { authRouter } from "../modules/auth/auth.routes"
import { customerRouter } from "../modules/customer/customer.routes"
import { healthRouter } from "../modules/health/health.routes"
import { mediaRouter } from "../modules/media/media.routes"
import { ownerRouter } from "../modules/owner/owner.routes"
import { publicRouter } from "../modules/public/public.routes"
import { adminPromotionsRouter, ownerPromotionsRouter } from "../modules/promotions/promotions.routes"

export const apiRouter = Router()

apiRouter.use("/health", healthRouter)
apiRouter.use("/auth", authRouter)
apiRouter.use("/customer", customerRouter)
apiRouter.use("/public", publicRouter)
apiRouter.use("/owner", ownerRouter)
apiRouter.use("/owner", ownerPromotionsRouter)
apiRouter.use("/admin/auth", adminAuthRouter)
apiRouter.use("/admin", adminReviewRouter)
apiRouter.use("/admin", adminOperationsRouter)
apiRouter.use("/admin", adminSupportRouter)
apiRouter.use("/admin", adminContentRouter)
apiRouter.use("/admin", adminPromotionsRouter)
apiRouter.use("/media", mediaRouter)
