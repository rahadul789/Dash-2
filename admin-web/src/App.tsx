import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Check,
  CircleAlert,
  CircleCheck,
  CircleEllipsis,
  CircleX,
  FileText,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldX,
  Trash2
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  bootstrapAdmin,
  listReviewCases,
  approveReviewCase,
  rejectReviewCase,
  startReviewCase,
  listSupportCases,
  replySupportCase,
  getPlatformContent,
  logoutAdmin,
  rollbackPlatformContent,
  type PlatformContent,
  type ReviewCase,
  type ReviewIssue,
  type SupportCaseStatus,
  updatePlatformContent
} from "@/lib/admin-api"
import {
  clearAdminSession,
  getAdminProfile,
  getAdminRefreshToken,
  setAdminSession,
  type AdminProfile
} from "@/lib/admin-session"
import { adminRequest, getApiBaseUrl } from "@/lib/api"

type StatusFilter = "all" | ReviewCase["status"]
type SupportStatusFilter = "all" | SupportCaseStatus
type Panel = "reviews" | "support" | "content"

type RejectDraft = {
  reviewNote: string
  issueSection: string
  issueTitle: string
  issueFields: string
  issueNote: string
  issues: ReviewIssue[]
}

type SupportReplyDraft = {
  message: string
  status: SupportCaseStatus
}

type ContentDrawerState =
  | { kind: "category"; index: number }
  | { kind: "faq"; index: number }
  | { kind: "guide"; index: number }
  | null

const statusStyles: Record<ReviewCase["status"], string> = {
  submitted: "border-amber-200 bg-amber-50 text-amber-800",
  under_review: "border-sky-200 bg-sky-50 text-sky-800",
  approved: "border-emerald-200 bg-emerald-50 text-emerald-800",
  rejected: "border-rose-200 bg-rose-50 text-rose-800"
}

const statusIcons: Record<ReviewCase["status"], typeof CircleEllipsis> = {
  submitted: CircleEllipsis,
  under_review: ShieldCheck,
  approved: CircleCheck,
  rejected: ShieldX
}

function formatDate(value?: string | null) {
  if (!value) {
    return "—"
  }
  return new Date(value).toLocaleString()
}

function formatChangedSectionSummary(changedSections: string[]) {
  if (changedSections.length === 0) {
    return "No section summary"
  }

  if (changedSections.length <= 3) {
    return changedSections.join(", ")
  }

  return `${changedSections.slice(0, 3).join(", ")} +${changedSections.length - 3} more`
}

function normalizeSnapshot(snapshot: ReviewCase["submittedSnapshot"]) {
  const draft = snapshot as {
    basicInfo?: {
      restaurantName?: string
      fullName?: string
      phone?: string
      email?: string
      description?: string
      cuisineTypes?: string[]
      tags?: string[]
    }
    location?: {
      address?: string
      city?: string
      latitude?: number | null
      longitude?: number | null
    }
    openingHours?: {
      weeklySchedule?: Array<{ isOpen?: boolean }>
    }
    payoutSetup?: {
      type?: string
      accountName?: string
      accountNumber?: string
      isVerified?: boolean
    }
  }

  return {
    restaurantName: draft.basicInfo?.restaurantName ?? "Unnamed restaurant",
    ownerName: draft.basicInfo?.fullName ?? "Owner name missing",
    phone: draft.basicInfo?.phone ?? "—",
    email: draft.basicInfo?.email ?? "—",
    description: draft.basicInfo?.description ?? "—",
    cuisineTypes: draft.basicInfo?.cuisineTypes ?? [],
    tags: draft.basicInfo?.tags ?? [],
    address: draft.location?.address ?? "—",
    city: draft.location?.city ?? "—",
    latitude: draft.location?.latitude ?? null,
    longitude: draft.location?.longitude ?? null,
    openDays:
      draft.openingHours?.weeklySchedule?.filter((day) => day?.isOpen).length ?? 0,
    payoutType: draft.payoutSetup?.type ?? "—",
    payoutAccountName: draft.payoutSetup?.accountName ?? "—",
    payoutAccountNumber: draft.payoutSetup?.accountNumber ?? "—",
    payoutVerified: Boolean(draft.payoutSetup?.isVerified)
  }
}

function createHelpCategoryDraft() {
  return {
    id: `category-${Date.now()}`,
    name: "",
    description: "",
    iconKey: "circle-help"
  }
}

function createFaqDraft() {
  return {
    id: `faq-${Date.now()}`,
    categoryId: "orders",
    question: "",
    answer: ""
  }
}

function createGuideSectionDraft() {
  return {
    title: "",
    paragraphs: [] as string[],
    bullets: [] as string[],
    steps: [] as string[]
  }
}

function createGuideDraft() {
  return {
    id: `guide-${Date.now()}`,
    categoryId: "orders",
    title: "",
    excerpt: "",
    readTime: "3 min read",
    sections: [createGuideSectionDraft()]
  }
}

export function App() {
  const queryClient = useQueryClient()
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(() =>
    getAdminProfile()
  )
  const [activePanel, setActivePanel] = useState<Panel>("reviews")
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("submitted")
  const [searchTerm, setSearchTerm] = useState("")
  const [rejectDrafts, setRejectDrafts] = useState<Record<string, RejectDraft>>({})
  const [supportStatusFilter, setSupportStatusFilter] = useState<SupportStatusFilter>("all")
  const [supportSearchTerm, setSupportSearchTerm] = useState("")
  const [supportReplyDrafts, setSupportReplyDrafts] = useState<Record<string, SupportReplyDraft>>({})
  const [contentDraft, setContentDraft] = useState("")
  const [contentParseError, setContentParseError] = useState("")
  const [contentDrawer, setContentDrawer] = useState<ContentDrawerState>(null)

  const signInMutation = useMutation({
    mutationFn: async (payload: { email: string; password: string }) => {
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
        body: JSON.stringify(payload)
      })
      setAdminSession(response.data)
      return response.data
    },
    onSuccess: (data) => {
      setAdminProfile(data.admin)
    }
  })

  const bootstrapMutation = useMutation({
    mutationFn: bootstrapAdmin
  })

  const logoutMutation = useMutation({
    mutationFn: async () => {
      const refreshToken = getAdminRefreshToken()
      if (!refreshToken) {
        clearAdminSession()
        return { revoked: true }
      }
      return logoutAdmin(refreshToken)
    },
    onSuccess: () => {
      clearAdminSession()
      setAdminProfile(null)
      queryClient.clear()
    }
  })

  const reviewCasesQuery = useQuery({
    queryKey: ["review-cases", statusFilter],
    queryFn: () => listReviewCases(statusFilter === "all" ? undefined : statusFilter),
    enabled: Boolean(adminProfile)
  })

  const supportCasesQuery = useQuery({
    queryKey: ["support-cases", supportStatusFilter],
    queryFn: () =>
      listSupportCases(
        supportStatusFilter === "all" ? undefined : supportStatusFilter
      ),
    enabled: Boolean(adminProfile)
  })

  const platformContentQuery = useQuery({
    queryKey: ["platform-content"],
    queryFn: () => getPlatformContent(),
    enabled: Boolean(adminProfile)
  })

  const startReviewMutation = useMutation({
    mutationFn: (reviewCaseId: string) => startReviewCase(reviewCaseId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["review-cases"] })
  })

  const approveMutation = useMutation({
    mutationFn: (reviewCaseId: string) => approveReviewCase(reviewCaseId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["review-cases"] })
  })

  const rejectMutation = useMutation({
    mutationFn: rejectReviewCase,
    onSuccess: (_data, variables) => {
      setRejectDrafts((current) => {
        const next = { ...current }
        delete next[variables.reviewCaseId]
        return next
      })
      queryClient.invalidateQueries({ queryKey: ["review-cases"] })
    }
  })

  const supportReplyMutation = useMutation({
    mutationFn: replySupportCase,
    onSuccess: (_data, variables) => {
      setSupportReplyDrafts((current) => {
        const next = { ...current }
        delete next[variables.supportCaseId]
        return next
      })
      queryClient.invalidateQueries({ queryKey: ["support-cases"] })
    }
  })

  const contentUpdateMutation = useMutation({
    mutationFn: updatePlatformContent,
    onSuccess: (data) => {
      setContentDraft(JSON.stringify(data.content, null, 2))
      setContentParseError("")
      queryClient.invalidateQueries({ queryKey: ["platform-content"] })
    }
  })

  const contentRollbackMutation = useMutation({
    mutationFn: rollbackPlatformContent,
    onSuccess: (data) => {
      setContentDraft(JSON.stringify(data.content, null, 2))
      setContentParseError("")
      queryClient.invalidateQueries({ queryKey: ["platform-content"] })
    }
  })

  const isContentDirty = useMemo(() => {
    if (!platformContentQuery.data) return false
    return contentDraft !== JSON.stringify(platformContentQuery.data.content, null, 2)
  }, [contentDraft, platformContentQuery.data])

  const contentStats = useMemo(() => {
    const content = platformContentQuery.data?.content
    if (!content) {
      return { categories: 0, guides: 0, faqs: 0 }
    }
    return {
      categories: content.helpCenter.categories.length,
      guides: content.helpCenter.articles.length,
      faqs: content.helpCenter.faqs.length
    }
  }, [platformContentQuery.data])

  const filteredCases = useMemo(() => {
    const cases = reviewCasesQuery.data ?? []
    if (!searchTerm.trim()) {
      return cases
    }
    const term = searchTerm.trim().toLowerCase()
    return cases.filter((reviewCase) => {
      const snapshot = normalizeSnapshot(reviewCase.submittedSnapshot)
      return (
        reviewCase._id.toLowerCase().includes(term) ||
        snapshot.restaurantName.toLowerCase().includes(term) ||
        snapshot.ownerName.toLowerCase().includes(term)
      )
    })
  }, [reviewCasesQuery.data, searchTerm])

  const filteredSupportCases = useMemo(() => {
    const cases = supportCasesQuery.data ?? []
    if (!supportSearchTerm.trim()) {
      return cases
    }
    const term = supportSearchTerm.trim().toLowerCase()
    return cases.filter((supportCase) => {
      return (
        supportCase._id.toLowerCase().includes(term) ||
        supportCase.subject.toLowerCase().includes(term) ||
        supportCase.categoryId.toLowerCase().includes(term)
      )
    })
  }, [supportCasesQuery.data, supportSearchTerm])

  useEffect(() => {
    if (!platformContentQuery.data) {
      return
    }

    setContentDraft((current) =>
      current.trim().length > 0
        ? current
        : JSON.stringify(platformContentQuery.data.content, null, 2)
    )
  }, [platformContentQuery.data])

  const parsedContentDraft = useMemo(() => {
    if (!contentDraft.trim()) {
      return null
    }

    try {
      return JSON.parse(contentDraft) as PlatformContent
    } catch {
      return null
    }
  }, [contentDraft])

  function replaceContentDraft(nextContent: PlatformContent) {
    setContentDraft(JSON.stringify(nextContent, null, 2))
    setContentParseError("")
  }

  function updateContentDraft(
    updater: (current: PlatformContent) => PlatformContent
  ) {
    const baseContent = parsedContentDraft ?? platformContentQuery.data?.content
    if (!baseContent) {
      return
    }

    replaceContentDraft(updater(baseContent))
  }

  function addHelpCategory() {
    updateContentDraft((current) => ({
      ...current,
      helpCenter: {
        ...current.helpCenter,
        categories: [...current.helpCenter.categories, createHelpCategoryDraft()]
      }
    }))
  }

  function updateHelpCategory(
    index: number,
    patch: Partial<PlatformContent["helpCenter"]["categories"][number]>
  ) {
    updateContentDraft((current) => ({
      ...current,
      helpCenter: {
        ...current.helpCenter,
        categories: current.helpCenter.categories.map((item, itemIndex) =>
          itemIndex === index ? { ...item, ...patch } : item
        )
      }
    }))
  }

  function removeHelpCategory(index: number) {
    updateContentDraft((current) => ({
      ...current,
      helpCenter: {
        ...current.helpCenter,
        categories: current.helpCenter.categories.filter(
          (_, itemIndex) => itemIndex !== index
        )
      }
    }))
  }

  function addFaq() {
    updateContentDraft((current) => ({
      ...current,
      helpCenter: {
        ...current.helpCenter,
        faqs: [...current.helpCenter.faqs, createFaqDraft()]
      }
    }))
  }

  function updateFaq(
    index: number,
    patch: Partial<PlatformContent["helpCenter"]["faqs"][number]>
  ) {
    updateContentDraft((current) => ({
      ...current,
      helpCenter: {
        ...current.helpCenter,
        faqs: current.helpCenter.faqs.map((item, itemIndex) =>
          itemIndex === index ? { ...item, ...patch } : item
        )
      }
    }))
  }

  function removeFaq(index: number) {
    updateContentDraft((current) => ({
      ...current,
      helpCenter: {
        ...current.helpCenter,
        faqs: current.helpCenter.faqs.filter((_, itemIndex) => itemIndex !== index)
      }
    }))
  }

  function addGuide() {
    updateContentDraft((current) => ({
      ...current,
      helpCenter: {
        ...current.helpCenter,
        articles: [...current.helpCenter.articles, createGuideDraft()]
      }
    }))
  }

  function updateGuide(
    index: number,
    patch: Partial<PlatformContent["helpCenter"]["articles"][number]>
  ) {
    updateContentDraft((current) => ({
      ...current,
      helpCenter: {
        ...current.helpCenter,
        articles: current.helpCenter.articles.map((item, itemIndex) =>
          itemIndex === index ? { ...item, ...patch } : item
        )
      }
    }))
  }

  function removeGuide(index: number) {
    updateContentDraft((current) => ({
      ...current,
      helpCenter: {
        ...current.helpCenter,
        articles: current.helpCenter.articles.filter(
          (_, itemIndex) => itemIndex !== index
        )
      }
    }))
  }

  function addGuideSection(articleIndex: number) {
    updateContentDraft((current) => ({
      ...current,
      helpCenter: {
        ...current.helpCenter,
        articles: current.helpCenter.articles.map((item, itemIndex) =>
          itemIndex === articleIndex
            ? { ...item, sections: [...item.sections, createGuideSectionDraft()] }
            : item
        )
      }
    }))
  }

  function updateGuideSection(
    articleIndex: number,
    sectionIndex: number,
    patch: Partial<PlatformContent["helpCenter"]["articles"][number]["sections"][number]>
  ) {
    updateContentDraft((current) => ({
      ...current,
      helpCenter: {
        ...current.helpCenter,
        articles: current.helpCenter.articles.map((item, itemIndex) =>
          itemIndex === articleIndex
            ? {
                ...item,
                sections: item.sections.map((section, itemSectionIndex) =>
                  itemSectionIndex === sectionIndex
                    ? { ...section, ...patch }
                    : section
                )
              }
            : item
        )
      }
    }))
  }

  function removeGuideSection(articleIndex: number, sectionIndex: number) {
    updateContentDraft((current) => ({
      ...current,
      helpCenter: {
        ...current.helpCenter,
        articles: current.helpCenter.articles.map((item, itemIndex) =>
          itemIndex === articleIndex
            ? {
                ...item,
                sections: item.sections.filter(
                  (_, itemSectionIndex) => itemSectionIndex !== sectionIndex
                )
              }
            : item
        )
      }
    }))
  }

  const panelTitle =
    activePanel === "reviews"
      ? "Review pipeline"
      : activePanel === "support"
        ? "Support inbox"
        : "Platform content"

  const panelDescription =
    activePanel === "reviews"
      ? "Approve or reject store onboarding submissions in real time."
      : activePanel === "support"
        ? "Respond to owner reports and update ticket status."
        : "Manage shared help, support, and legal content from one backend-backed source."

  const isPanelRefreshing =
    activePanel === "reviews"
      ? reviewCasesQuery.isFetching
      : activePanel === "support"
        ? supportCasesQuery.isFetching
        : platformContentQuery.isFetching

  const currentContent = parsedContentDraft ?? platformContentQuery.data?.content ?? null
  const contentMeta = platformContentQuery.data?.meta ?? null
  const contentHistory = platformContentQuery.data?.history ?? []
  const contentEditorReady = Boolean(currentContent)
  const selectedCategory =
    contentDrawer?.kind === "category"
      ? currentContent?.helpCenter.categories[contentDrawer.index] ?? null
      : null
  const selectedFaq =
    contentDrawer?.kind === "faq"
      ? currentContent?.helpCenter.faqs[contentDrawer.index] ?? null
      : null
  const selectedGuide =
    contentDrawer?.kind === "guide"
      ? currentContent?.helpCenter.articles[contentDrawer.index] ?? null
      : null

  if (!adminProfile) {
    return (
      <div className="min-h-svh bg-muted/20 px-4 py-10">
        <div className="mx-auto flex w-full max-w-md flex-col gap-6">
          <div className="rounded-3xl border bg-background p-6 shadow-sm">
            <h1 className="text-2xl font-semibold">Admin review console</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Sign in with the admin account to approve onboarding submissions.
            </p>
            <form
              className="mt-6 space-y-4"
              onSubmit={(event) => {
                event.preventDefault()
                const form = event.currentTarget
                const formData = new FormData(form)
                signInMutation.mutate({
                  email: String(formData.get("email") ?? ""),
                  password: String(formData.get("password") ?? "")
                })
              }}
            >
              <div className="space-y-2">
                <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Admin email
                </label>
                <input
                  name="email"
                  type="email"
                  required
                  placeholder="admin@example.com"
                  className="h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                />
              </div>
              <div className="space-y-2">
                <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Password
                </label>
                <input
                  name="password"
                  type="password"
                  required
                  placeholder="••••••••"
                  className="h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                />
              </div>
              {signInMutation.isError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {(signInMutation.error as Error).message}
                </div>
              ) : null}
              <Button type="submit" className="w-full" disabled={signInMutation.isPending}>
                {signInMutation.isPending ? (
                  <>
                    <Loader2 className="animate-spin" />
                    Signing in
                  </>
                ) : (
                  "Sign in"
                )}
              </Button>
            </form>
          </div>

          <div className="rounded-3xl border bg-background p-6 text-sm text-muted-foreground shadow-sm">
            <p>
              First time setup? Click below to create the bootstrap admin using the
              backend env values.
            </p>
            <Button
              variant="outline"
              className="mt-4 w-full"
              onClick={() => bootstrapMutation.mutate()}
              disabled={bootstrapMutation.isPending}
            >
              {bootstrapMutation.isPending ? (
                <>
                  <Loader2 className="animate-spin" />
                  Bootstrapping
                </>
              ) : (
                "Bootstrap admin"
              )}
            </Button>
            {bootstrapMutation.isSuccess ? (
              <div className="mt-3 text-xs text-emerald-600">
                Admin bootstrap ensured. Now sign in.
              </div>
            ) : null}
            <p className="mt-3 text-xs">
              API base URL: <span className="font-mono">{getApiBaseUrl()}</span>
            </p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-svh bg-muted/10 px-4 py-8 lg:px-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-6">
        <header className="rounded-3xl border bg-background px-6 py-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold">{panelTitle}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {panelDescription}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Signed in as {adminProfile.fullName} ({adminProfile.email})
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={activePanel === "reviews" ? "default" : "outline"}
                size="sm"
                onClick={() => setActivePanel("reviews")}
              >
                Review cases
              </Button>
              <Button
                variant={activePanel === "support" ? "default" : "outline"}
                size="sm"
                onClick={() => setActivePanel("support")}
              >
                Support cases
              </Button>
              <Button
                variant={activePanel === "content" ? "default" : "outline"}
                size="sm"
                onClick={() => setActivePanel("content")}
              >
                <FileText />
                Platform content
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  if (activePanel === "reviews") {
                    reviewCasesQuery.refetch()
                    return
                  }
                  if (activePanel === "support") {
                    supportCasesQuery.refetch()
                    return
                  }
                  platformContentQuery.refetch()
                }}
                disabled={isPanelRefreshing}
              >
                <RefreshCw className={isPanelRefreshing ? "animate-spin" : ""} />
                Refresh
              </Button>
              <Button variant="outline" onClick={() => logoutMutation.mutate()}>
                <LogOut />
                Sign out
              </Button>
            </div>
          </div>
        </header>

        {activePanel === "reviews" ? (
          <>
            <section className="rounded-3xl border bg-background px-6 py-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                {(["all", "submitted", "under_review", "approved", "rejected"] as const).map(
                  (status) => (
                    <Button
                      key={status}
                      variant={statusFilter === status ? "default" : "outline"}
                      size="sm"
                      onClick={() => setStatusFilter(status)}
                    >
                      {status === "all"
                        ? "All"
                        : status.replace("_", " ").replace(/\b\w/g, (value) => value.toUpperCase())}
                    </Button>
                  )
                )}
                <div className="ml-auto flex w-full items-center gap-2 sm:w-auto">
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <input
                      value={searchTerm}
                      onChange={(event) => setSearchTerm(event.target.value)}
                      placeholder="Search by name or ID"
                      className="h-9 w-full rounded-xl border bg-background pl-9 pr-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    />
                  </div>
                </div>
              </div>
            </section>

            <section className="space-y-4">
              {reviewCasesQuery.isLoading ? (
                <div className="rounded-3xl border bg-background p-6 text-sm text-muted-foreground shadow-sm">
                  Loading review cases...
                </div>
              ) : reviewCasesQuery.isError ? (
                <div className="rounded-3xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700 shadow-sm">
                  {(reviewCasesQuery.error as Error).message}
                </div>
              ) : filteredCases.length === 0 ? (
                <div className="rounded-3xl border bg-background p-6 text-sm text-muted-foreground shadow-sm">
                  No review cases found for this filter.
                </div>
              ) : (
                filteredCases.map((reviewCase) => {
                  const snapshot = normalizeSnapshot(reviewCase.submittedSnapshot)
                  const StatusIcon = statusIcons[reviewCase.status]
                  const rejectDraft = rejectDrafts[reviewCase._id] ?? {
                    reviewNote: "",
                    issueSection: "basic_info",
                    issueTitle: "",
                    issueFields: "",
                    issueNote: "",
                    issues: []
                  }

                  const canReject =
                    rejectDraft.reviewNote.trim().length > 0 &&
                    rejectDraft.issues.length > 0

                  return (
                    <div
                      key={reviewCase._id}
                      className="rounded-3xl border bg-background p-6 shadow-sm"
                    >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div
                        className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${statusStyles[reviewCase.status]}`}
                      >
                        <StatusIcon className="h-3.5 w-3.5" />
                        {reviewCase.status.replace("_", " ")}
                      </div>
                      <h2 className="mt-3 text-lg font-semibold">{snapshot.restaurantName}</h2>
                      <p className="text-sm text-muted-foreground">
                        Owner: {snapshot.ownerName} • {snapshot.phone}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Submitted: {formatDate(reviewCase.submittedAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {reviewCase.status === "submitted" ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => startReviewMutation.mutate(reviewCase._id)}
                          disabled={startReviewMutation.isPending}
                        >
                          <ShieldCheck />
                          Start review
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        onClick={() => approveMutation.mutate(reviewCase._id)}
                        disabled={approveMutation.isPending || reviewCase.status === "approved"}
                      >
                        <Check />
                        Approve
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() =>
                          setRejectDrafts((current) => ({
                            ...current,
                            [reviewCase._id]: rejectDraft
                          }))
                        }
                      >
                        <CircleX />
                        Reject
                      </Button>
                    </div>
                  </div>

                  <div className="mt-5 grid gap-4 lg:grid-cols-3">
                    <div className="rounded-2xl border bg-muted/10 p-4">
                      <p className="text-xs font-medium uppercase text-muted-foreground">
                        Basic info
                      </p>
                      <p className="mt-2 text-sm">Cuisine: {snapshot.cuisineTypes.join(", ") || "—"}</p>
                      <p className="text-sm">Tags: {snapshot.tags.join(", ") || "—"}</p>
                      <p className="mt-2 text-xs text-muted-foreground">
                        {snapshot.description}
                      </p>
                    </div>
                    <div className="rounded-2xl border bg-muted/10 p-4">
                      <p className="text-xs font-medium uppercase text-muted-foreground">Location</p>
                      <p className="mt-2 text-sm">{snapshot.address}</p>
                      <p className="text-sm text-muted-foreground">{snapshot.city}</p>
                      <p className="mt-2 text-xs text-muted-foreground">
                        Lat/Lng: {snapshot.latitude ?? "—"}, {snapshot.longitude ?? "—"}
                      </p>
                    </div>
                    <div className="rounded-2xl border bg-muted/10 p-4">
                      <p className="text-xs font-medium uppercase text-muted-foreground">Payout</p>
                      <p className="mt-2 text-sm capitalize">{snapshot.payoutType}</p>
                      <p className="text-sm text-muted-foreground">{snapshot.payoutAccountName}</p>
                      <p className="text-sm text-muted-foreground">{snapshot.payoutAccountNumber}</p>
                      <p className="mt-2 text-xs text-muted-foreground">
                        Verified: {snapshot.payoutVerified ? "Yes" : "No"}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                    <span>Review case ID: {reviewCase._id}</span>
                    <span>Open days: {snapshot.openDays}/7</span>
                    <span>Reviewed at: {formatDate(reviewCase.reviewedAt)}</span>
                  </div>

                  {reviewCase.reviewIssues.length > 0 ? (
                    <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50/70 p-4 text-sm text-rose-800">
                      <p className="flex items-center gap-2 font-medium">
                        <CircleAlert className="h-4 w-4" /> Current rejection issues
                      </p>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                        {reviewCase.reviewIssues.map((issue) => (
                          <li key={`${issue.section}-${issue.title}`}>
                            {issue.section}: {issue.title}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {rejectDrafts[reviewCase._id] ? (
                    <div className="mt-6 rounded-3xl border border-rose-200 bg-rose-50/40 p-5">
                      <div className="flex items-center gap-2 text-sm font-medium text-rose-700">
                        <ShieldX className="h-4 w-4" />
                        Rejection details
                      </div>
                      <div className="mt-4 grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
                        <div className="space-y-3">
                          <label className="text-xs font-medium uppercase text-muted-foreground">
                            Review note
                          </label>
                          <textarea
                            value={rejectDraft.reviewNote}
                            onChange={(event) =>
                              setRejectDrafts((current) => ({
                                ...current,
                                [reviewCase._id]: {
                                  ...rejectDraft,
                                  reviewNote: event.target.value
                                }
                              }))
                            }
                            rows={3}
                            className="w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-200"
                            placeholder="Explain what needs to change before approval."
                          />
                        </div>
                        <div className="space-y-3">
                          <label className="text-xs font-medium uppercase text-muted-foreground">
                            Add issue
                          </label>
                          <select
                            value={rejectDraft.issueSection}
                            onChange={(event) =>
                              setRejectDrafts((current) => ({
                                ...current,
                                [reviewCase._id]: {
                                  ...rejectDraft,
                                  issueSection: event.target.value
                                }
                              }))
                            }
                            className="h-9 w-full rounded-xl border bg-background px-2 text-sm"
                          >
                            <option value="basic_info">Basic info</option>
                            <option value="location">Location</option>
                            <option value="hours">Opening hours</option>
                            <option value="payout_setup">Payout setup</option>
                          </select>
                          <input
                            value={rejectDraft.issueTitle}
                            onChange={(event) =>
                              setRejectDrafts((current) => ({
                                ...current,
                                [reviewCase._id]: {
                                  ...rejectDraft,
                                  issueTitle: event.target.value
                                }
                              }))
                            }
                            placeholder="Issue title"
                            className="h-9 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-200"
                          />
                          <input
                            value={rejectDraft.issueFields}
                            onChange={(event) =>
                              setRejectDrafts((current) => ({
                                ...current,
                                [reviewCase._id]: {
                                  ...rejectDraft,
                                  issueFields: event.target.value
                                }
                              }))
                            }
                            placeholder="Affected fields (comma separated)"
                            className="h-9 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-200"
                          />
                          <input
                            value={rejectDraft.issueNote}
                            onChange={(event) =>
                              setRejectDrafts((current) => ({
                                ...current,
                                [reviewCase._id]: {
                                  ...rejectDraft,
                                  issueNote: event.target.value
                                }
                              }))
                            }
                            placeholder="Optional note"
                            className="h-9 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-200"
                          />
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              if (!rejectDraft.issueTitle.trim()) {
                                return
                              }
                              const newIssue: ReviewIssue = {
                                section: rejectDraft.issueSection,
                                title: rejectDraft.issueTitle.trim(),
                                fields: rejectDraft.issueFields
                                  .split(",")
                                  .map((field) => field.trim())
                                  .filter(Boolean),
                                note: rejectDraft.issueNote.trim()
                              }
                              setRejectDrafts((current) => ({
                                ...current,
                                [reviewCase._id]: {
                                  ...rejectDraft,
                                  issueTitle: "",
                                  issueFields: "",
                                  issueNote: "",
                                  issues: [...rejectDraft.issues, newIssue]
                                }
                              }))
                            }}
                          >
                            <CircleAlert />
                            Add issue
                          </Button>
                          {rejectDraft.issues.length > 0 ? (
                            <div className="space-y-2 rounded-xl border border-rose-200 bg-background p-3 text-xs text-rose-700">
                              {rejectDraft.issues.map((issue, index) => (
                                <div key={`${issue.section}-${issue.title}-${index}`}>
                                  {issue.section}: {issue.title}
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </div>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <Button
                          variant="destructive"
                          size="sm"
                          disabled={!canReject || rejectMutation.isPending}
                          onClick={() =>
                            rejectMutation.mutate({
                              reviewCaseId: reviewCase._id,
                              reviewNote: rejectDraft.reviewNote.trim(),
                              reviewIssues: rejectDraft.issues
                            })
                          }
                        >
                          <CircleX />
                          Submit rejection
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setRejectDrafts((current) => {
                              const next = { ...current }
                              delete next[reviewCase._id]
                              return next
                            })
                          }
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : null}
                    </div>
                  )
                })
              )}
            </section>
          </>
        ) : activePanel === "support" ? (
          <>
            <section className="rounded-3xl border bg-background px-6 py-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                {(["all", "open", "in_progress", "resolved", "closed"] as const).map(
                  (status) => (
                    <Button
                      key={status}
                      variant={supportStatusFilter === status ? "default" : "outline"}
                      size="sm"
                      onClick={() => setSupportStatusFilter(status)}
                    >
                      {status === "all"
                        ? "All"
                        : status.replace("_", " ").replace(/\b\w/g, (value) => value.toUpperCase())}
                    </Button>
                  )
                )}
                <div className="ml-auto flex w-full items-center gap-2 sm:w-auto">
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <input
                      value={supportSearchTerm}
                      onChange={(event) => setSupportSearchTerm(event.target.value)}
                      placeholder="Search by subject or ID"
                      className="h-9 w-full rounded-xl border bg-background pl-9 pr-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    />
                  </div>
                </div>
              </div>
            </section>

            <section className="space-y-4">
              {supportCasesQuery.isLoading ? (
                <div className="rounded-3xl border bg-background p-6 text-sm text-muted-foreground shadow-sm">
                  Loading support cases...
                </div>
              ) : supportCasesQuery.isError ? (
                <div className="rounded-3xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700 shadow-sm">
                  {(supportCasesQuery.error as Error).message}
                </div>
              ) : filteredSupportCases.length === 0 ? (
                <div className="rounded-3xl border bg-background p-6 text-sm text-muted-foreground shadow-sm">
                  No support cases found for this filter.
                </div>
              ) : (
                filteredSupportCases.map((supportCase) => {
                  const latestReply = supportCase.replies?.[supportCase.replies.length - 1]
                  const replyDraft = supportReplyDrafts[supportCase._id] ?? {
                    message: "",
                    status: supportCase.status
                  }

                  return (
                    <div
                      key={supportCase._id}
                      className="rounded-3xl border bg-background p-6 shadow-sm"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div className="text-xs text-muted-foreground">
                            {supportCase._id}
                          </div>
                          <h2 className="mt-1 text-lg font-semibold">
                            {supportCase.subject}
                          </h2>
                          <p className="text-sm text-muted-foreground">
                            Category: {supportCase.categoryId}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span className="rounded-full border px-2 py-1 text-xs">
                            {supportCase.status.replace("_", " ")}
                          </span>
                          <span className="rounded-full border px-2 py-1 text-xs">
                            {supportCase.priority} priority
                          </span>
                        </div>
                      </div>

                      <p className="mt-4 text-sm text-muted-foreground">
                        {supportCase.message}
                      </p>

                      {latestReply ? (
                        <div className="mt-4 rounded-2xl border bg-muted/20 p-4 text-sm">
                          <div className="text-xs font-medium uppercase text-muted-foreground">
                            Latest reply
                          </div>
                          <div className="mt-2 text-sm font-medium">
                            {latestReply.adminName ?? "Support Team"}
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {latestReply.message}
                          </p>
                        </div>
                      ) : null}

                      <div className="mt-4 grid gap-3 md:grid-cols-[1fr_180px]">
                        <div>
                          <label className="text-xs font-medium uppercase text-muted-foreground">
                            Reply message
                          </label>
                          <textarea
                            value={replyDraft.message}
                            onChange={(event) =>
                              setSupportReplyDrafts((current) => ({
                                ...current,
                                [supportCase._id]: {
                                  ...replyDraft,
                                  message: event.target.value
                                }
                              }))
                            }
                            rows={3}
                            className="mt-2 w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                            placeholder="Write a clear response for the owner."
                          />
                        </div>
                        <div>
                          <label className="text-xs font-medium uppercase text-muted-foreground">
                            Status
                          </label>
                          <select
                            value={replyDraft.status}
                            onChange={(event) =>
                              setSupportReplyDrafts((current) => ({
                                ...current,
                                [supportCase._id]: {
                                  ...replyDraft,
                                  status: event.target.value as SupportCaseStatus
                                }
                              }))
                            }
                            className="mt-2 h-10 w-full rounded-xl border bg-background px-2 text-sm"
                          >
                            <option value="open">Open</option>
                            <option value="in_progress">In progress</option>
                            <option value="resolved">Resolved</option>
                            <option value="closed">Closed</option>
                          </select>
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          onClick={() =>
                            supportReplyMutation.mutate({
                              supportCaseId: supportCase._id,
                              message: replyDraft.message.trim(),
                              status: replyDraft.status
                            })
                          }
                          disabled={
                            supportReplyMutation.isPending ||
                            replyDraft.message.trim().length === 0
                          }
                        >
                          Send reply
                        </Button>
                      </div>
                    </div>
                  )
                })
              )}
            </section>
          </>
        ) : (
          <>
            <section className="grid gap-4 lg:grid-cols-3">
              <div className="rounded-3xl border bg-background p-6 shadow-sm">
                <p className="text-xs font-medium uppercase text-muted-foreground">
                  Support contact
                </p>
                <div className="mt-3 space-y-2 text-sm">
                  <div>{currentContent?.supportContact.email ?? "—"}</div>
                  <div>{currentContent?.supportContact.phone ?? "—"}</div>
                  <div className="text-muted-foreground">
                    {currentContent?.supportContact.supportHours ?? "—"}
                  </div>
                </div>
              </div>
              <div className="rounded-3xl border bg-background p-6 shadow-sm">
                <p className="text-xs font-medium uppercase text-muted-foreground">
                  Help center content
                </p>
                <div className="mt-3 space-y-2 text-sm">
                  <div>Categories: {contentStats.categories}</div>
                  <div>Guides: {contentStats.guides}</div>
                  <div>FAQs: {contentStats.faqs}</div>
                </div>
              </div>
              <div className="rounded-3xl border bg-background p-6 shadow-sm">
                <p className="text-xs font-medium uppercase text-muted-foreground">
                  Editing rule
                </p>
                <p className="mt-3 text-sm text-muted-foreground">
                  Keep the JSON structure intact. Edit values, labels, copy, and sections without removing required keys.
                </p>
              </div>
              <div className="rounded-3xl border bg-background p-6 shadow-sm">
                <p className="text-xs font-medium uppercase text-muted-foreground">
                  Last updated
                </p>
                <div className="mt-3 space-y-2 text-sm">
                  <div>{contentMeta?.updatedAt ? formatDate(contentMeta.updatedAt) : "Not updated yet"}</div>
                  <div className="text-muted-foreground">
                    {contentMeta?.updatedByAdminName || "System default"}
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-3xl border bg-background p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">Content history</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Recent save events for this shared platform content.
                  </p>
                </div>
              </div>
              <div className="mt-4 space-y-3">
                {contentHistory.length === 0 ? (
                  <div className="rounded-2xl border bg-muted/10 p-4 text-sm text-muted-foreground">
                    No content save history yet.
                  </div>
                ) : (
                  contentHistory
                    .slice()
                    .reverse()
                    .slice(0, 8)
                    .map((entry, index) => (
                      <div
                        key={`${entry.updatedAt}-${index}`}
                        className="rounded-2xl border bg-muted/10 p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="space-y-2">
                            <div className="text-sm font-medium">
                              {entry.updatedByAdminName || "Support Team"}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {entry.updatedByAdminId || "system-admin"}
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {entry.changedSections.map((section) => (
                                <span
                                  key={`${entry.updatedAt}-${section}`}
                                  className="rounded-full border border-slate-200 bg-background px-2.5 py-1 text-xs font-medium text-slate-700"
                                >
                                  {section}
                                </span>
                              ))}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {formatChangedSectionSummary(entry.changedSections)}
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-3">
                            <div className="text-sm text-muted-foreground">
                              {formatDate(entry.updatedAt)}
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => contentRollbackMutation.mutate(entry.updatedAt)}
                              disabled={
                                contentRollbackMutation.isPending ||
                                contentUpdateMutation.isPending ||
                                isContentDirty
                              }
                            >
                              {contentRollbackMutation.isPending ? (
                                <>
                                  <Loader2 className="animate-spin" />
                                  Restoring
                                </>
                              ) : (
                                <>
                                  <RefreshCw />
                                  Rollback
                                </>
                              )}
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))
                )}
              </div>
              {isContentDirty ? (
                <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                  Save or reset your current draft before rolling back to a previous version.
                </div>
              ) : null}
              {contentRollbackMutation.isError ? (
                <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                  {(contentRollbackMutation.error as Error).message}
                </div>
              ) : null}
              {contentRollbackMutation.isSuccess ? (
                <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">
                  Previous content version restored successfully.
                </div>
              ) : null}
            </section>

            <section className="grid gap-4 xl:grid-cols-2">
              <div className="rounded-3xl border bg-background p-6 shadow-sm">
                <div className="mb-5">
                  <h2 className="text-lg font-semibold">Brand and support</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    These fields are used across owner help center and legal pages.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <label className="text-xs font-medium uppercase text-muted-foreground">
                      Platform name
                    </label>
                    <input
                      value={currentContent?.branding.platformName ?? ""}
                      onChange={(event) =>
                        updateContentDraft((current) => ({
                          ...current,
                          branding: {
                            ...current.branding,
                            platformName: event.target.value
                          }
                        }))
                      }
                      disabled={!contentEditorReady}
                      className="h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-medium uppercase text-muted-foreground">
                      Tagline
                    </label>
                    <input
                      value={currentContent?.branding.tagline ?? ""}
                      onChange={(event) =>
                        updateContentDraft((current) => ({
                          ...current,
                          branding: {
                            ...current.branding,
                            tagline: event.target.value
                          }
                        }))
                      }
                      disabled={!contentEditorReady}
                      className="h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-medium uppercase text-muted-foreground">
                      Support email
                    </label>
                    <input
                      type="email"
                      value={currentContent?.supportContact.email ?? ""}
                      onChange={(event) =>
                        updateContentDraft((current) => ({
                          ...current,
                          supportContact: {
                            ...current.supportContact,
                            email: event.target.value
                          }
                        }))
                      }
                      disabled={!contentEditorReady}
                      className="h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-medium uppercase text-muted-foreground">
                      Support phone
                    </label>
                    <input
                      value={currentContent?.supportContact.phone ?? ""}
                      onChange={(event) =>
                        updateContentDraft((current) => ({
                          ...current,
                          supportContact: {
                            ...current.supportContact,
                            phone: event.target.value
                          }
                        }))
                      }
                      disabled={!contentEditorReady}
                      className="h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-medium uppercase text-muted-foreground">
                      Support hours
                    </label>
                    <input
                      value={currentContent?.supportContact.supportHours ?? ""}
                      onChange={(event) =>
                        updateContentDraft((current) => ({
                          ...current,
                          supportContact: {
                            ...current.supportContact,
                            supportHours: event.target.value
                          }
                        }))
                      }
                      disabled={!contentEditorReady}
                      className="h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-medium uppercase text-muted-foreground">
                      Report button label
                    </label>
                    <input
                      value={currentContent?.supportContact.reportLabel ?? ""}
                      onChange={(event) =>
                        updateContentDraft((current) => ({
                          ...current,
                          supportContact: {
                            ...current.supportContact,
                            reportLabel: event.target.value
                          }
                        }))
                      }
                      disabled={!contentEditorReady}
                      className="h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    />
                  </div>
                </div>
                <div className="mt-4 space-y-2">
                  <label className="text-xs font-medium uppercase text-muted-foreground">
                    Direct help note
                  </label>
                  <textarea
                    value={currentContent?.supportContact.directHelpNote ?? ""}
                    onChange={(event) =>
                      updateContentDraft((current) => ({
                        ...current,
                        supportContact: {
                          ...current.supportContact,
                          directHelpNote: event.target.value
                        }
                      }))
                    }
                    disabled={!contentEditorReady}
                    rows={4}
                    className="w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                  />
                </div>
              </div>

              <div className="rounded-3xl border bg-background p-6 shadow-sm">
                <div className="mb-5">
                  <h2 className="text-lg font-semibold">Legal page headers</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Update the visible summary copy without touching the deeper section structure.
                  </p>
                </div>
                <div className="space-y-5">
                  <div className="rounded-2xl border bg-muted/10 p-4">
                    <p className="text-xs font-medium uppercase text-muted-foreground">
                      Privacy policy
                    </p>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2">
                      <input
                        value={currentContent?.legal.privacyPolicy.title ?? ""}
                        onChange={(event) =>
                          updateContentDraft((current) => ({
                            ...current,
                            legal: {
                              ...current.legal,
                              privacyPolicy: {
                                ...current.legal.privacyPolicy,
                                title: event.target.value
                              }
                            }
                          }))
                        }
                        disabled={!contentEditorReady}
                        placeholder="Privacy title"
                        className="h-10 rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                      />
                      <input
                        value={currentContent?.legal.privacyPolicy.lastUpdated ?? ""}
                        onChange={(event) =>
                          updateContentDraft((current) => ({
                            ...current,
                            legal: {
                              ...current.legal,
                              privacyPolicy: {
                                ...current.legal.privacyPolicy,
                                lastUpdated: event.target.value
                              }
                            }
                          }))
                        }
                        disabled={!contentEditorReady}
                        placeholder="Last updated"
                        className="h-10 rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                      />
                    </div>
                    <textarea
                      value={currentContent?.legal.privacyPolicy.description ?? ""}
                      onChange={(event) =>
                        updateContentDraft((current) => ({
                          ...current,
                          legal: {
                            ...current.legal,
                            privacyPolicy: {
                              ...current.legal.privacyPolicy,
                              description: event.target.value
                            }
                          }
                        }))
                      }
                      disabled={!contentEditorReady}
                      rows={3}
                      placeholder="Privacy summary"
                      className="mt-4 w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    />
                  </div>

                  <div className="rounded-2xl border bg-muted/10 p-4">
                    <p className="text-xs font-medium uppercase text-muted-foreground">
                      Terms and conditions
                    </p>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2">
                      <input
                        value={currentContent?.legal.termsAndConditions.title ?? ""}
                        onChange={(event) =>
                          updateContentDraft((current) => ({
                            ...current,
                            legal: {
                              ...current.legal,
                              termsAndConditions: {
                                ...current.legal.termsAndConditions,
                                title: event.target.value
                              }
                            }
                          }))
                        }
                        disabled={!contentEditorReady}
                        placeholder="Terms title"
                        className="h-10 rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                      />
                      <input
                        value={currentContent?.legal.termsAndConditions.label ?? ""}
                        onChange={(event) =>
                          updateContentDraft((current) => ({
                            ...current,
                            legal: {
                              ...current.legal,
                              termsAndConditions: {
                                ...current.legal.termsAndConditions,
                                label: event.target.value
                              }
                            }
                          }))
                        }
                        disabled={!contentEditorReady}
                        placeholder="Terms label"
                        className="h-10 rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                      />
                    </div>
                    <textarea
                      value={currentContent?.legal.termsAndConditions.noticeDescription ?? ""}
                      onChange={(event) =>
                        updateContentDraft((current) => ({
                          ...current,
                          legal: {
                            ...current.legal,
                            termsAndConditions: {
                              ...current.legal.termsAndConditions,
                              noticeDescription: event.target.value
                            }
                          }
                        }))
                      }
                      disabled={!contentEditorReady}
                      rows={3}
                      placeholder="Terms notice description"
                      className="mt-4 w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    />
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-3xl border bg-background p-6 shadow-sm">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">Help center categories</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Edit topic cards used in help center filters and support issue routing.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    addHelpCategory()
                    const nextIndex = currentContent?.helpCenter.categories.length ?? 0
                    setContentDrawer({ kind: "category", index: nextIndex })
                  }}
                  disabled={!contentEditorReady}
                >
                  <Plus />
                  Add category
                </Button>
              </div>

              <div className="space-y-4">
                {(currentContent?.helpCenter.categories ?? []).map(
                  (categoryItem, index) => (
                    <div
                      key={`${categoryItem.id}-${index}`}
                      className="rounded-2xl border bg-muted/10 p-4"
                    >
                      <div className="mb-4 flex items-center justify-between gap-3">
                        <div className="text-sm font-medium">Category {index + 1}</div>
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setContentDrawer({ kind: "category", index })}
                            disabled={!contentEditorReady}
                          >
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => removeHelpCategory(index)}
                            disabled={!contentEditorReady}
                          >
                            <Trash2 />
                            Remove
                          </Button>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="rounded-xl border bg-background px-3 py-2 text-sm">
                          <div className="text-xs text-muted-foreground">ID</div>
                          <div className="font-medium">{categoryItem.id}</div>
                        </div>
                        <div className="rounded-xl border bg-background px-3 py-2 text-sm">
                          <div className="text-xs text-muted-foreground">Name</div>
                          <div className="font-medium">{categoryItem.name}</div>
                        </div>
                        <div className="rounded-xl border bg-background px-3 py-2 text-sm">
                          <div className="text-xs text-muted-foreground">Icon key</div>
                          <div className="font-medium">{categoryItem.iconKey}</div>
                        </div>
                        <div className="rounded-xl border bg-background px-3 py-2 text-sm">
                          <div className="text-xs text-muted-foreground">Description</div>
                          <div className="font-medium">{categoryItem.description}</div>
                        </div>
                      </div>
                    </div>
                  )
                )}
              </div>
            </section>

            <section className="rounded-3xl border bg-background p-6 shadow-sm">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">FAQ editor</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Manage quick answers shown inside the owner help center.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    addFaq()
                    const nextIndex = currentContent?.helpCenter.faqs.length ?? 0
                    setContentDrawer({ kind: "faq", index: nextIndex })
                  }}
                  disabled={!contentEditorReady}
                >
                  <Plus />
                  Add FAQ
                </Button>
              </div>

              <div className="space-y-4">
                {(currentContent?.helpCenter.faqs ?? []).map(
                  (faqItem, index) => (
                    <div
                      key={`${faqItem.id}-${index}`}
                      className="rounded-2xl border bg-muted/10 p-4"
                    >
                      <div className="mb-4 flex items-center justify-between gap-3">
                        <div className="text-sm font-medium">FAQ {index + 1}</div>
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setContentDrawer({ kind: "faq", index })}
                            disabled={!contentEditorReady}
                          >
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => removeFaq(index)}
                            disabled={!contentEditorReady}
                          >
                            <Trash2 />
                            Remove
                          </Button>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="rounded-xl border bg-background px-3 py-2 text-sm">
                          <div className="text-xs text-muted-foreground">ID</div>
                          <div className="font-medium">{faqItem.id}</div>
                        </div>
                        <div className="rounded-xl border bg-background px-3 py-2 text-sm">
                          <div className="text-xs text-muted-foreground">Category</div>
                          <div className="font-medium">{faqItem.categoryId}</div>
                        </div>
                      </div>

                      <div className="mt-4 rounded-xl border bg-background px-3 py-2 text-sm">
                        <div className="text-xs text-muted-foreground">Question</div>
                        <div className="font-medium">{faqItem.question}</div>
                      </div>
                      <div className="mt-3 rounded-xl border bg-background px-3 py-2 text-sm">
                        <div className="text-xs text-muted-foreground">Answer</div>
                        <div className="font-medium">{faqItem.answer}</div>
                      </div>
                    </div>
                  )
                )}
              </div>
            </section>

            <section className="rounded-3xl border bg-background p-6 shadow-sm">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">Help guides editor</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Maintain guide cards and step-by-step help content without using raw JSON.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    addGuide()
                    const nextIndex = currentContent?.helpCenter.articles.length ?? 0
                    setContentDrawer({ kind: "guide", index: nextIndex })
                  }}
                  disabled={!contentEditorReady}
                >
                  <Plus />
                  Add guide
                </Button>
              </div>

              <div className="space-y-5">
                {(currentContent?.helpCenter.articles ?? []).map(
                  (articleItem, articleIndex) => (
                    <div
                      key={`${articleItem.id}-${articleIndex}`}
                      className="rounded-2xl border bg-muted/10 p-4"
                    >
                      <div className="mb-4 flex items-center justify-between gap-3">
                        <div className="text-sm font-medium">Guide {articleIndex + 1}</div>
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setContentDrawer({ kind: "guide", index: articleIndex })}
                            disabled={!contentEditorReady}
                          >
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => removeGuide(articleIndex)}
                            disabled={!contentEditorReady}
                          >
                            <Trash2 />
                            Remove
                          </Button>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="rounded-xl border bg-background px-3 py-2 text-sm">
                          <div className="text-xs text-muted-foreground">ID</div>
                          <div className="font-medium">{articleItem.id}</div>
                        </div>
                        <div className="rounded-xl border bg-background px-3 py-2 text-sm">
                          <div className="text-xs text-muted-foreground">Category</div>
                          <div className="font-medium">{articleItem.categoryId}</div>
                        </div>
                        <div className="rounded-xl border bg-background px-3 py-2 text-sm">
                          <div className="text-xs text-muted-foreground">Title</div>
                          <div className="font-medium">{articleItem.title}</div>
                        </div>
                        <div className="rounded-xl border bg-background px-3 py-2 text-sm">
                          <div className="text-xs text-muted-foreground">Read time</div>
                          <div className="font-medium">{articleItem.readTime}</div>
                        </div>
                      </div>

                      <div className="mt-4 rounded-xl border bg-background px-3 py-2 text-sm">
                        <div className="text-xs text-muted-foreground">Excerpt</div>
                        <div className="font-medium">{articleItem.excerpt}</div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                        <span>{articleItem.sections.length} sections</span>
                        <span>
                          {
                            articleItem.sections.reduce(
                              (total, section) => total + (section.steps?.length ?? 0),
                              0
                            )
                          }{" "}
                          steps
                        </span>
                      </div>
                    </div>
                  )
                )}
              </div>
            </section>

            <section className="rounded-3xl border bg-background p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">Advanced JSON editor</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Use this for deeper arrays like help categories, guides, FAQs, and full legal sections.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (!platformContentQuery.data) return
                      setContentDraft(JSON.stringify(platformContentQuery.data.content, null, 2))
                      setContentParseError("")
                    }}
                    disabled={!platformContentQuery.data || !isContentDirty}
                  >
                    Reset changes
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      try {
                        const parsed = JSON.parse(contentDraft) as PlatformContent
                        setContentDraft(JSON.stringify(parsed, null, 2))
                        setContentParseError("")
                      } catch {
                        setContentParseError("Invalid JSON. Fix the structure before formatting or saving.")
                      }
                    }}
                    disabled={!contentDraft.trim()}
                  >
                    Format JSON
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      try {
                        const parsed = JSON.parse(contentDraft) as PlatformContent
                        setContentParseError("")
                        contentUpdateMutation.mutate(parsed)
                      } catch {
                        setContentParseError("Invalid JSON. Fix the structure before saving.")
                      }
                    }}
                    disabled={
                      contentUpdateMutation.isPending ||
                      !contentDraft.trim() ||
                      !isContentDirty
                    }
                  >
                    {contentUpdateMutation.isPending ? (
                      <>
                        <Loader2 className="animate-spin" />
                        Saving
                      </>
                    ) : (
                      "Save content"
                    )}
                  </Button>
                </div>
              </div>

              {platformContentQuery.isLoading ? (
                <div className="mt-4 rounded-2xl border bg-muted/10 p-4 text-sm text-muted-foreground">
                  Loading platform content...
                </div>
              ) : null}

              {platformContentQuery.isError ? (
                <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                  {(platformContentQuery.error as Error).message}
                </div>
              ) : null}

              {contentUpdateMutation.isError ? (
                <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                  {(contentUpdateMutation.error as Error).message}
                </div>
              ) : null}

              {contentParseError ? (
                <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                  {contentParseError}
                </div>
              ) : null}

              {contentUpdateMutation.isSuccess ? (
                <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">
                  Platform content updated successfully.
                </div>
              ) : null}

              <div className="mt-4">
                <textarea
                  value={contentDraft}
                  onChange={(event) => {
                    setContentDraft(event.target.value)
                    if (contentParseError) {
                      setContentParseError("")
                    }
                  }}
                  spellCheck={false}
                  className="min-h-[620px] w-full rounded-2xl border bg-slate-950 px-4 py-4 font-mono text-sm leading-6 text-slate-100 outline-none focus:border-slate-700 focus:ring-2 focus:ring-slate-700/30"
                  placeholder="Platform content JSON will appear here."
                />
              </div>
            </section>
          </>
        )}

        {contentDrawer && currentContent ? (
          <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/35">
            <div
              className="absolute inset-0"
              onClick={() => setContentDrawer(null)}
            />
            <div className="relative h-full w-full max-w-2xl overflow-y-auto border-l bg-background p-6 shadow-2xl">
              <div className="mb-6 flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-semibold">
                    {contentDrawer.kind === "category"
                      ? "Edit category"
                      : contentDrawer.kind === "faq"
                        ? "Edit FAQ"
                        : "Edit guide"}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Changes here update the shared platform content draft immediately.
                  </p>
                </div>
                <Button variant="outline" onClick={() => setContentDrawer(null)}>
                  Close
                </Button>
              </div>

              {selectedCategory ? (
                <div className="space-y-4">
                  <input
                    value={selectedCategory.id}
                    onChange={(event) =>
                      updateHelpCategory(contentDrawer.index, { id: event.target.value })
                    }
                    className="h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    placeholder="Category ID"
                  />
                  <input
                    value={selectedCategory.name}
                    onChange={(event) =>
                      updateHelpCategory(contentDrawer.index, { name: event.target.value })
                    }
                    className="h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    placeholder="Category name"
                  />
                  <input
                    value={selectedCategory.iconKey}
                    onChange={(event) =>
                      updateHelpCategory(contentDrawer.index, { iconKey: event.target.value })
                    }
                    className="h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    placeholder="Icon key"
                  />
                  <textarea
                    value={selectedCategory.description}
                    onChange={(event) =>
                      updateHelpCategory(contentDrawer.index, { description: event.target.value })
                    }
                    rows={4}
                    className="w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    placeholder="Short description"
                  />
                </div>
              ) : null}

              {selectedFaq ? (
                <div className="space-y-4">
                  <input
                    value={selectedFaq.id}
                    onChange={(event) => updateFaq(contentDrawer.index, { id: event.target.value })}
                    className="h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    placeholder="FAQ ID"
                  />
                  <input
                    value={selectedFaq.categoryId}
                    onChange={(event) =>
                      updateFaq(contentDrawer.index, { categoryId: event.target.value })
                    }
                    className="h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    placeholder="Category ID"
                  />
                  <textarea
                    value={selectedFaq.question}
                    onChange={(event) =>
                      updateFaq(contentDrawer.index, { question: event.target.value })
                    }
                    rows={3}
                    className="w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    placeholder="Question"
                  />
                  <textarea
                    value={selectedFaq.answer}
                    onChange={(event) =>
                      updateFaq(contentDrawer.index, { answer: event.target.value })
                    }
                    rows={5}
                    className="w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    placeholder="Answer"
                  />
                </div>
              ) : null}

              {selectedGuide ? (
                <div className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <input
                      value={selectedGuide.id}
                      onChange={(event) =>
                        updateGuide(contentDrawer.index, { id: event.target.value })
                      }
                      className="h-10 rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                      placeholder="Guide ID"
                    />
                    <input
                      value={selectedGuide.categoryId}
                      onChange={(event) =>
                        updateGuide(contentDrawer.index, {
                          categoryId: event.target.value
                        })
                      }
                      className="h-10 rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                      placeholder="Category ID"
                    />
                    <input
                      value={selectedGuide.title}
                      onChange={(event) =>
                        updateGuide(contentDrawer.index, { title: event.target.value })
                      }
                      className="h-10 rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                      placeholder="Guide title"
                    />
                    <input
                      value={selectedGuide.readTime}
                      onChange={(event) =>
                        updateGuide(contentDrawer.index, { readTime: event.target.value })
                      }
                      className="h-10 rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                      placeholder="Read time"
                    />
                  </div>
                  <textarea
                    value={selectedGuide.excerpt}
                    onChange={(event) =>
                      updateGuide(contentDrawer.index, { excerpt: event.target.value })
                    }
                    rows={3}
                    className="w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    placeholder="Guide excerpt"
                  />

                  <div className="space-y-4">
                    {selectedGuide.sections.map((sectionItem, sectionIndex) => (
                      <div key={`${sectionItem.title}-${sectionIndex}`} className="rounded-2xl border bg-muted/10 p-4">
                        <div className="mb-4 flex items-center justify-between gap-3">
                          <div className="text-sm font-medium">Section {sectionIndex + 1}</div>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => removeGuideSection(contentDrawer.index, sectionIndex)}
                            disabled={selectedGuide.sections.length === 1}
                          >
                            <Trash2 />
                            Remove
                          </Button>
                        </div>
                        <input
                          value={sectionItem.title}
                          onChange={(event) =>
                            updateGuideSection(contentDrawer.index, sectionIndex, {
                              title: event.target.value
                            })
                          }
                          className="h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                          placeholder="Section title"
                        />
                        <div className="mt-4 grid gap-4">
                          <textarea
                            value={(sectionItem.paragraphs ?? []).join("\n")}
                            onChange={(event) =>
                              updateGuideSection(contentDrawer.index, sectionIndex, {
                                paragraphs: event.target.value.split("\n").map((value) => value.trim()).filter(Boolean)
                              })
                            }
                            rows={4}
                            className="w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                            placeholder="Paragraphs, one per line"
                          />
                          <textarea
                            value={(sectionItem.bullets ?? []).join("\n")}
                            onChange={(event) =>
                              updateGuideSection(contentDrawer.index, sectionIndex, {
                                bullets: event.target.value.split("\n").map((value) => value.trim()).filter(Boolean)
                              })
                            }
                            rows={4}
                            className="w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                            placeholder="Bullets, one per line"
                          />
                          <textarea
                            value={(sectionItem.steps ?? []).join("\n")}
                            onChange={(event) =>
                              updateGuideSection(contentDrawer.index, sectionIndex, {
                                steps: event.target.value.split("\n").map((value) => value.trim()).filter(Boolean)
                              })
                            }
                            rows={4}
                            className="w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                            placeholder="Steps, one per line"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <Button size="sm" variant="outline" onClick={() => addGuideSection(contentDrawer.index)}>
                    <Plus />
                    Add section
                  </Button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

export default App
