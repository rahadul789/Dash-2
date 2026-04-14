import { Router } from "express"

import {
  postAdminBootstrap,
  postAdminLogout,
  postAdminRefresh,
  postAdminSignin
} from "./admin.controller"

export const adminAuthRouter = Router()

adminAuthRouter.post("/bootstrap", postAdminBootstrap)
adminAuthRouter.post("/signin", postAdminSignin)
adminAuthRouter.post("/refresh", postAdminRefresh)
adminAuthRouter.post("/logout", postAdminLogout)
