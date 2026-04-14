import { z } from "zod"
import { StatusCodes } from "http-status-codes"

import { AdminModel } from "../admin/admin.model"
import { AppError } from "../../common/utils/app-error"
import { PublicContentModel } from "./content.model"
import { platformContent } from "./content"

const helpArticleSectionSchema = z.object({
  title: z.string().trim().min(1),
  paragraphs: z.array(z.string().trim().min(1)).optional(),
  bullets: z.array(z.string().trim().min(1)).optional(),
  steps: z.array(z.string().trim().min(1)).optional(),
})

const platformContentSchema = z.object({
  branding: z.object({
    platformName: z.string().trim().min(1),
    tagline: z.string().trim().min(1),
  }),
  supportContact: z.object({
    email: z.string().trim().email(),
    phone: z.string().trim().min(1),
    supportHours: z.string().trim().min(1),
    reportLabel: z.string().trim().min(1),
    directHelpNote: z.string().trim().min(1),
  }),
  helpCenter: z.object({
    categories: z.array(
      z.object({
        id: z.string().trim().min(1),
        name: z.string().trim().min(1),
        description: z.string().trim().min(1),
        iconKey: z.string().trim().min(1),
      })
    ),
    articles: z.array(
      z.object({
        id: z.string().trim().min(1),
        categoryId: z.string().trim().min(1),
        title: z.string().trim().min(1),
        excerpt: z.string().trim().min(1),
        readTime: z.string().trim().min(1),
        sections: z.array(helpArticleSectionSchema),
      })
    ),
    faqs: z.array(
      z.object({
        id: z.string().trim().min(1),
        categoryId: z.string().trim().min(1),
        question: z.string().trim().min(1),
        answer: z.string().trim().min(1),
      })
    ),
  }),
  legal: z.object({
    privacyPolicy: z.object({
      title: z.string().trim().min(1),
      label: z.string().trim().min(1),
      description: z.string().trim().min(1),
      lastUpdated: z.string().trim().min(1),
      effectiveDate: z.string().trim().min(1),
      overviewTitle: z.string().trim().min(1),
      overviewDescription: z.string().trim().min(1),
      trustTitle: z.string().trim().min(1),
      trustDescription: z.string().trim().min(1),
      sections: z.array(
        z.object({
          id: z.string().trim().min(1),
          title: z.string().trim().min(1),
          body: z.array(z.string().trim().min(1)),
        })
      ),
    }),
    termsAndConditions: z.object({
      title: z.string().trim().min(1),
      label: z.string().trim().min(1),
      description: z.string().trim().min(1),
      noticeTitle: z.string().trim().min(1),
      noticeDescription: z.string().trim().min(1),
      sections: z.array(
        z.object({
          id: z.string().trim().min(1),
          title: z.string().trim().min(1),
          body: z.array(z.string().trim().min(1)),
        })
      ),
    }),
  }),
})

type PlatformContent = z.infer<typeof platformContentSchema>
const defaultPlatformContent = platformContentSchema.parse(platformContent)
type AdminEditablePlatformContent = {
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

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function deepMerge<T>(base: T, override: unknown): T {
  if (Array.isArray(base)) {
    return (Array.isArray(override) ? override : base) as T
  }

  if (!isObject(base) || !isObject(override)) {
    return (override ?? base) as T
  }

  const result: Record<string, unknown> = { ...base }

  for (const [key, value] of Object.entries(override)) {
    const baseValue = result[key]
    result[key] =
      isObject(baseValue) && isObject(value)
        ? deepMerge(baseValue, value)
        : Array.isArray(baseValue)
          ? (Array.isArray(value) ? value : baseValue)
          : value
  }

  return result as T
}

const CONTENT_KEY = "platform-content"

const SECTION_LABELS = {
  branding: "Branding",
  supportContact: "Support Contact",
  helpCategories: "Help Categories",
  helpArticles: "Help Guides",
  helpFaqs: "FAQs",
  privacyPolicy: "Privacy Policy",
  termsAndConditions: "Terms & Conditions",
} as const

function isEqualSection(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right)
}

function getChangedSections(
  previousContent: PlatformContent | null,
  nextContent: PlatformContent
) {
  if (!previousContent) {
    return Object.values(SECTION_LABELS)
  }

  const changedSections: string[] = []

  if (!isEqualSection(previousContent.branding, nextContent.branding)) {
    changedSections.push(SECTION_LABELS.branding)
  }

  if (!isEqualSection(previousContent.supportContact, nextContent.supportContact)) {
    changedSections.push(SECTION_LABELS.supportContact)
  }

  if (
    !isEqualSection(
      previousContent.helpCenter.categories,
      nextContent.helpCenter.categories
    )
  ) {
    changedSections.push(SECTION_LABELS.helpCategories)
  }

  if (
    !isEqualSection(previousContent.helpCenter.articles, nextContent.helpCenter.articles)
  ) {
    changedSections.push(SECTION_LABELS.helpArticles)
  }

  if (!isEqualSection(previousContent.helpCenter.faqs, nextContent.helpCenter.faqs)) {
    changedSections.push(SECTION_LABELS.helpFaqs)
  }

  if (
    !isEqualSection(previousContent.legal.privacyPolicy, nextContent.legal.privacyPolicy)
  ) {
    changedSections.push(SECTION_LABELS.privacyPolicy)
  }

  if (
    !isEqualSection(
      previousContent.legal.termsAndConditions,
      nextContent.legal.termsAndConditions
    )
  ) {
    changedSections.push(SECTION_LABELS.termsAndConditions)
  }

  return changedSections.length > 0 ? changedSections : ["No visible section change"]
}

function mapAdminEditablePlatformContent(
  content: PlatformContent,
  contentDoc?: {
    updatedAt?: Date | string | null
    updatedByAdminId?: string | null
    updatedByAdminName?: string | null
    history?: Array<{
      updatedAt: Date | string
      updatedByAdminId?: string | null
      updatedByAdminName?: string | null
      changedSections?: string[] | null
    }>
  } | null
) {
  return {
    content,
    meta: {
      updatedAt: contentDoc?.updatedAt ? new Date(contentDoc.updatedAt).toISOString() : null,
      updatedByAdminId: contentDoc?.updatedByAdminId ?? null,
      updatedByAdminName: contentDoc?.updatedByAdminName ?? "",
    },
    history:
      contentDoc?.history?.map((entry) => ({
        updatedAt: new Date(entry.updatedAt).toISOString(),
        updatedByAdminId:
          typeof entry.updatedByAdminId === "string" ? entry.updatedByAdminId : null,
        updatedByAdminName:
          typeof entry.updatedByAdminName === "string" ? entry.updatedByAdminName : "",
        changedSections:
          Array.isArray(entry.changedSections) && entry.changedSections.length > 0
            ? entry.changedSections.filter((value): value is string => typeof value === "string")
            : ["Unknown change"],
      })) ?? [],
  } satisfies AdminEditablePlatformContent
}

export async function getPlatformContent() {
  const contentDoc = await PublicContentModel.findOne({ key: CONTENT_KEY }).lean()
  if (!contentDoc?.content) {
    return defaultPlatformContent
  }

  return deepMerge(defaultPlatformContent, contentDoc.content)
}

export async function getAdminEditablePlatformContent() {
  const contentDoc = await PublicContentModel.findOne({ key: CONTENT_KEY }).lean()
  const content = contentDoc?.content
    ? deepMerge(defaultPlatformContent, contentDoc.content)
    : defaultPlatformContent

  return mapAdminEditablePlatformContent(content, contentDoc)
}

export async function updatePlatformContent(params: {
  content: unknown
  adminId: string
}) {
  const parsed = platformContentSchema.parse(params.content)
  const admin = await AdminModel.findById(params.adminId).lean()
  const adminName = admin?.fullName ?? "Support Team"
  const currentDoc = await PublicContentModel.findOne({ key: CONTENT_KEY }).lean()
  const currentContent = currentDoc?.content
    ? deepMerge(defaultPlatformContent, currentDoc.content)
    : null
  const nextUpdatedAt = new Date()
  const changedSections = getChangedSections(currentContent, parsed)
  const nextHistory = [
    ...(currentDoc?.history ?? []),
    {
      updatedByAdminId: params.adminId,
      updatedByAdminName: adminName,
      updatedAt: nextUpdatedAt,
      changedSections,
      content: parsed,
    },
  ].slice(-20)

  await PublicContentModel.findOneAndUpdate(
    { key: CONTENT_KEY },
    {
      key: CONTENT_KEY,
      content: parsed,
      updatedByAdminId: params.adminId,
      updatedByAdminName: adminName,
      history: nextHistory,
    },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    }
  )

  return mapAdminEditablePlatformContent(parsed, {
    updatedAt: nextUpdatedAt,
    updatedByAdminId: params.adminId,
    updatedByAdminName: adminName,
    history: nextHistory,
  })
}

export async function rollbackPlatformContent(params: {
  updatedAt: string
  adminId: string
}) {
  const rollbackUpdatedAt = new Date(params.updatedAt)
  if (Number.isNaN(rollbackUpdatedAt.getTime())) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "INVALID_ROLLBACK_TARGET",
      "Choose a valid content history entry to restore."
    )
  }

  const admin = await AdminModel.findById(params.adminId).lean()
  const adminName = admin?.fullName ?? "Support Team"
  const currentDoc = await PublicContentModel.findOne({ key: CONTENT_KEY }).lean()

  if (!currentDoc) {
    throw new AppError(
      StatusCodes.NOT_FOUND,
      "PLATFORM_CONTENT_NOT_FOUND",
      "No platform content is available to roll back."
    )
  }

  const historyEntry = currentDoc.history?.find(
    (entry) => new Date(entry.updatedAt).toISOString() === rollbackUpdatedAt.toISOString()
  )

  if (!historyEntry?.content) {
    throw new AppError(
      StatusCodes.NOT_FOUND,
      "ROLLBACK_ENTRY_NOT_FOUND",
      "The selected history entry could not be found."
    )
  }

  const restoredContent = platformContentSchema.parse(
    deepMerge(defaultPlatformContent, historyEntry.content)
  )
  const currentContent = currentDoc.content
    ? deepMerge(defaultPlatformContent, currentDoc.content)
    : null
  const nextUpdatedAt = new Date()
  const changedSections = [
    ...getChangedSections(currentContent, restoredContent),
    "Rollback",
  ]
  const nextHistory = [
    ...(currentDoc.history ?? []),
    {
      updatedByAdminId: params.adminId,
      updatedByAdminName: adminName,
      updatedAt: nextUpdatedAt,
      changedSections,
      content: restoredContent,
    },
  ].slice(-20)

  await PublicContentModel.findOneAndUpdate(
    { key: CONTENT_KEY },
    {
      key: CONTENT_KEY,
      content: restoredContent,
      updatedByAdminId: params.adminId,
      updatedByAdminName: adminName,
      history: nextHistory,
    },
    {
      new: true,
    }
  )

  return mapAdminEditablePlatformContent(restoredContent, {
    updatedAt: nextUpdatedAt,
    updatedByAdminId: params.adminId,
    updatedByAdminName: adminName,
    history: nextHistory,
  })
}
