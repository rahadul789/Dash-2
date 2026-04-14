import { adminRequest } from "./api"
import { clearAdminSession, setAdminSession } from "./admin-session"

export type ReviewIssue = {
  section: string
  title: string
  fields?: string[]
  note?: string
}

export type ReviewCase = {
  _id: string
  ownerId: string
  draftId: string
  restaurantId: string | null
  status: "submitted" | "under_review" | "approved" | "rejected"
  submittedSnapshot: Record<string, unknown>
  reviewNote: string
  reviewIssues: ReviewIssue[]
  reviewedByAdminId: string | null
  submittedAt: string
  reviewedAt: string | null
  createdAt: string
  updatedAt: string
}

export type SupportCaseStatus = "open" | "in_progress" | "resolved" | "closed"
export type SupportCasePriority = "low" | "medium" | "high"

export type SupportCaseReply = {
  message: string
  adminId?: string
  adminName?: string
  createdAt: string
}

export type SupportCase = {
  _id: string
  ownerId: string
  restaurantId: string
  kind: "report" | "question"
  subject: string
  categoryId: string
  message: string
  status: SupportCaseStatus
  priority: SupportCasePriority
  replies?: SupportCaseReply[]
  createdAt: string
  updatedAt: string
}

export type PlatformContent = {
  branding: {
    platformName: string
    tagline: string
  }
  supportContact: {
    email: string
    phone: string
    supportHours: string
    reportLabel: string
    directHelpNote: string
  }
  helpCenter: {
    categories: Array<{
      id: string
      name: string
      description: string
      iconKey: string
    }>
    articles: Array<{
      id: string
      categoryId: string
      title: string
      excerpt: string
      readTime: string
      sections: Array<{
        title: string
        paragraphs?: string[]
        bullets?: string[]
        steps?: string[]
      }>
    }>
    faqs: Array<{
      id: string
      categoryId: string
      question: string
      answer: string
    }>
  }
  legal: {
    privacyPolicy: {
      title: string
      label: string
      description: string
      lastUpdated: string
      effectiveDate: string
      overviewTitle: string
      overviewDescription: string
      trustTitle: string
      trustDescription: string
      sections: Array<{
        id: string
        title: string
        body: string[]
      }>
    }
    termsAndConditions: {
      title: string
      label: string
      description: string
      noticeTitle: string
      noticeDescription: string
      sections: Array<{
        id: string
        title: string
        body: string[]
      }>
    }
  }
}

export type PlatformContentEditorResponse = {
  content: PlatformContent
  meta: {
    updatedAt: string | null
    updatedByAdminId: string | null
    updatedByAdminName: string
  }
  history: Array<{
    updatedAt: string
    updatedByAdminId: string | null
    updatedByAdminName: string
    changedSections: string[]
  }>
}

export async function bootstrapAdmin() {
  return adminRequest<{ id: string; email: string }>("/admin/auth/bootstrap", {
    method: "POST",
    skipAuth: true
  })
}

export async function signinAdmin(email: string, password: string) {
  const response = await adminRequest<{
    accessToken: string
    refreshToken: string
    admin: {
      id: string
      fullName: string
      email: string
      role: "admin"
    }
  }>("/admin/auth/signin", {
    method: "POST",
    skipAuth: true,
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({ email, password })
  })

  setAdminSession(response.data)
  return response.data
}

export async function logoutAdmin(refreshToken: string) {
  const response = await adminRequest<{ revoked: boolean }>("/admin/auth/logout", {
    method: "POST",
    skipAuth: true,
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({ refreshToken })
  })

  clearAdminSession()
  return response.data
}

export async function listReviewCases(status?: ReviewCase["status"]) {
  const query = status ? `?status=${status}` : ""
  const response = await adminRequest<ReviewCase[]>(`/admin/review-cases${query}`)
  return response.data
}

export async function startReviewCase(reviewCaseId: string) {
  const response = await adminRequest<ReviewCase>(`/admin/review-cases/${reviewCaseId}/start-review`, {
    method: "POST"
  })
  return response.data
}

export async function approveReviewCase(reviewCaseId: string) {
  const response = await adminRequest<{ reviewCase: ReviewCase }>(
    `/admin/review-cases/${reviewCaseId}/approve`,
    {
      method: "POST"
    }
  )
  return response.data
}

export async function rejectReviewCase(params: {
  reviewCaseId: string
  reviewNote: string
  reviewIssues: ReviewIssue[]
}) {
  const response = await adminRequest<ReviewCase>(
    `/admin/review-cases/${params.reviewCaseId}/reject`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        reviewNote: params.reviewNote,
        reviewIssues: params.reviewIssues
      })
    }
  )
  return response.data
}

export async function listSupportCases(status?: SupportCaseStatus) {
  const query = status ? `?status=${status}` : ""
  const response = await adminRequest<SupportCase[]>(`/admin/support-cases${query}`)
  return response.data
}

export async function replySupportCase(params: {
  supportCaseId: string
  message: string
  status?: SupportCaseStatus
}) {
  const response = await adminRequest<SupportCase>(
    `/admin/support-cases/${params.supportCaseId}/reply`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        message: params.message,
        status: params.status
      })
    }
  )
  return response.data
}

export async function getPlatformContent() {
  const response = await adminRequest<PlatformContentEditorResponse>("/admin/platform-content")
  return response.data
}

export async function updatePlatformContent(content: PlatformContent) {
  const response = await adminRequest<PlatformContentEditorResponse>("/admin/platform-content", {
    method: "PUT",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(content)
  })
  return response.data
}

export async function rollbackPlatformContent(updatedAt: string) {
  const response = await adminRequest<PlatformContentEditorResponse>(
    "/admin/platform-content/rollback",
    {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({ updatedAt })
    }
  )
  return response.data
}
