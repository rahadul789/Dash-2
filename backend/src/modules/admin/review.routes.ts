import { Router } from "express"

import { requireAuth, requireRole } from "../../common/middleware/auth"
import {
  approveAdminReview,
  getAdminReviewCases,
  rejectAdminReview,
  startAdminReview
} from "./review.controller"

export const adminReviewRouter = Router()

adminReviewRouter.use(requireAuth, requireRole("admin"))

adminReviewRouter.get("/review-cases", getAdminReviewCases)
adminReviewRouter.post("/review-cases/:reviewCaseId/start-review", startAdminReview)
adminReviewRouter.post("/review-cases/:reviewCaseId/reject", rejectAdminReview)
adminReviewRouter.post("/review-cases/:reviewCaseId/approve", approveAdminReview)
