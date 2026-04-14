import { StatusCodes } from "http-status-codes"

import { AppError } from "../../common/utils/app-error"
import { AdminModel } from "./admin.model"
import { SupportCaseModel } from "../owner/experience.model"
import { createOwnerNotification } from "../owner/operational.service"

export async function listSupportCases(status?: "open" | "in_progress" | "resolved" | "closed") {
  const query: Record<string, unknown> = {}
  if (status) {
    query.status = status
  }
  return SupportCaseModel.find(query).sort({ createdAt: -1 })
}

export async function replySupportCase(params: {
  supportCaseId: string
  adminId: string
  message: string
  status?: "open" | "in_progress" | "resolved" | "closed"
}) {
  const supportCase = await SupportCaseModel.findById(params.supportCaseId)

  if (!supportCase) {
    throw new AppError(StatusCodes.NOT_FOUND, "SUPPORT_CASE_NOT_FOUND", "Support case not found")
  }

  const admin = await AdminModel.findById(params.adminId)
  const adminName = admin?.fullName ?? "Support Team"
  const replyMessage = params.message.trim()
  const currentReplies =
    (supportCase.get("replies") as unknown as Array<Record<string, unknown>> | undefined) ?? []
  supportCase.set("replies", [
    ...currentReplies,
    {
      message: replyMessage,
      adminId: params.adminId,
      adminName,
      createdAt: new Date()
    }
  ])

  if (params.status) {
    supportCase.status = params.status
  }

  if (!supportCase.assignedAdminId) {
    supportCase.assignedAdminId = params.adminId
  }

  await supportCase.save()

  await createOwnerNotification({
    ownerId: supportCase.ownerId.toString(),
    restaurantId: supportCase.restaurantId.toString(),
    type: "support",
    eventType: "support.updated",
    entityType: "support_case",
    entityId: supportCase.id,
    title: "Support reply received",
    description: replyMessage.slice(0, 140),
    actionPath: `/support?caseId=${supportCase.id}`
  })

  return supportCase
}
