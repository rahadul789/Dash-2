import { Router } from "express"

import { requireAuth, requireRole } from "../../common/middleware/auth"
import {
  deleteOwnerVoucherById,
  getAdminVouchers,
  getOwnerVouchers,
  patchOwnerVoucher,
  postOwnerVoucher
} from "./promotions.controller"

export const ownerPromotionsRouter = Router()
export const adminPromotionsRouter = Router()

ownerPromotionsRouter.use(requireAuth, requireRole("owner"))
ownerPromotionsRouter.get("/vouchers", getOwnerVouchers)
ownerPromotionsRouter.post("/vouchers", postOwnerVoucher)
ownerPromotionsRouter.patch("/vouchers/:voucherId", patchOwnerVoucher)
ownerPromotionsRouter.delete("/vouchers/:voucherId", deleteOwnerVoucherById)

adminPromotionsRouter.use(requireAuth, requireRole("admin"))
adminPromotionsRouter.get("/vouchers", getAdminVouchers)
