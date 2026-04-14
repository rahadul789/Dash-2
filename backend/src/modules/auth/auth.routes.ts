import { Router } from "express"

import {
  forgotPassword,
  ownerLogout,
  ownerSignin,
  ownerSignup,
  refreshOwnerAuthSession,
  resetOwnerPassword,
  sendOtp,
  verifyOtp
} from "./auth.controller"

export const authRouter = Router()

authRouter.post("/owner/signup", ownerSignup)
authRouter.post("/owner/signin", ownerSignin)
authRouter.post("/owner/refresh", refreshOwnerAuthSession)
authRouter.post("/owner/logout", ownerLogout)
authRouter.post("/otp/send", sendOtp)
authRouter.post("/otp/verify", verifyOtp)
authRouter.post("/password/forgot", forgotPassword)
authRouter.post("/password/reset", resetOwnerPassword)
