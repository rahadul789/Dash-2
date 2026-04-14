import { Router } from "express"

import { requireAuth, requireRole } from "../../common/middleware/auth"
import { postMediaUploadSignature } from "../owner/business.controller"

export const mediaRouter = Router()

mediaRouter.use(requireAuth, requireRole("owner", "admin"))

mediaRouter.post("/upload-signature", postMediaUploadSignature)
