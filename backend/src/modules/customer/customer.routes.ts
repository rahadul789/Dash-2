import { Router } from "express"

import { requireAuth, requireRole } from "../../common/middleware/auth"
import {
  getCustomerOrder,
  getCustomerOrders,
  getCustomerDiscovery,
  getCustomerDiscoveryHomePage,
  getCustomerRestaurant,
  logoutCustomerAuth,
  postCustomerCartQuote,
  postCustomerOrder,
  postCustomerOrderCancel,
  postCustomerReview,
  refreshCustomerAuth,
  signinCustomerGoogle,
  startCustomerPhoneAuth,
  verifyCustomerPhoneAuth
} from "./customer.controller"

export const customerRouter = Router()

customerRouter.post("/auth/phone/start", startCustomerPhoneAuth)
customerRouter.post("/auth/phone/verify", verifyCustomerPhoneAuth)
customerRouter.post("/auth/google", signinCustomerGoogle)
customerRouter.post("/auth/refresh", refreshCustomerAuth)
customerRouter.post("/auth/logout", logoutCustomerAuth)
customerRouter.get("/discovery/home", getCustomerDiscoveryHomePage)
customerRouter.get("/restaurants", getCustomerDiscovery)
customerRouter.get("/restaurants/:restaurantId", getCustomerRestaurant)
customerRouter.post("/cart/quote", postCustomerCartQuote)
customerRouter.get("/orders", requireAuth, requireRole("customer"), getCustomerOrders)
customerRouter.get("/orders/:orderId", requireAuth, requireRole("customer"), getCustomerOrder)
customerRouter.post("/orders", requireAuth, requireRole("customer"), postCustomerOrder)
customerRouter.post(
  "/orders/:orderId/cancel",
  requireAuth,
  requireRole("customer"),
  postCustomerOrderCancel
)
customerRouter.post(
  "/orders/:orderId/review",
  requireAuth,
  requireRole("customer"),
  postCustomerReview
)
