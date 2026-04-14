import { StatusCodes } from "http-status-codes"

import { AppError } from "../../common/utils/app-error"
import { slugify } from "../../common/utils/slugify"
import {
  OnboardingDraftModel,
  PayoutMethodModel,
  RestaurantModel,
  ReviewCaseModel,
  OwnerModel
} from "../auth/auth.model"

async function getReviewCaseOrThrow(reviewCaseId: string) {
  const reviewCase = await ReviewCaseModel.findById(reviewCaseId)

  if (!reviewCase) {
    throw new AppError(StatusCodes.NOT_FOUND, "REVIEW_CASE_NOT_FOUND", "Review case not found")
  }

  return reviewCase
}

export async function listReviewCases(status?: string) {
  const query = status ? { status } : {}
  return ReviewCaseModel.find(query).sort({ createdAt: -1 })
}

export async function moveReviewCaseToUnderReview(reviewCaseId: string, adminId: string) {
  const reviewCase = await getReviewCaseOrThrow(reviewCaseId)
  const owner = await OwnerModel.findById(reviewCase.ownerId)

  if (!owner) {
    throw new AppError(StatusCodes.NOT_FOUND, "OWNER_NOT_FOUND", "Owner not found")
  }

  reviewCase.status = "under_review"
  reviewCase.reviewedByAdminId = adminId
  reviewCase.reviewedAt = new Date()
  await reviewCase.save()

  owner.restaurantLifecycleStatus = "under_review"
  await owner.save()

  return reviewCase
}

export async function rejectReviewCase(params: {
  reviewCaseId: string
  adminId: string
  reviewNote: string
  reviewIssues: Array<{
    section: string
    title: string
    fields?: string[]
    note?: string
  }>
}) {
  const reviewCase = await getReviewCaseOrThrow(params.reviewCaseId)
  const owner = await OwnerModel.findById(reviewCase.ownerId)

  if (!owner) {
    throw new AppError(StatusCodes.NOT_FOUND, "OWNER_NOT_FOUND", "Owner not found")
  }

  reviewCase.status = "rejected"
  reviewCase.reviewNote = params.reviewNote
  reviewCase.reviewedByAdminId = params.adminId
  reviewCase.reviewedAt = new Date()
  await reviewCase.save()
  await ReviewCaseModel.updateOne(
    { _id: reviewCase._id },
    {
      $set: {
        reviewIssues: params.reviewIssues
      }
    }
  )

  owner.restaurantLifecycleStatus = "rejected"
  await owner.save()

  return reviewCase
}

export async function approveReviewCase(reviewCaseId: string, adminId: string) {
  const reviewCase = await getReviewCaseOrThrow(reviewCaseId)
  const owner = await OwnerModel.findById(reviewCase.ownerId)
  const draft = await OnboardingDraftModel.findById(reviewCase.draftId)

  if (!owner || !draft) {
    throw new AppError(StatusCodes.NOT_FOUND, "APPROVAL_DATA_NOT_FOUND", "Approval data not found")
  }

  const restaurantName = draft.basicInfo?.restaurantName?.trim()

  if (!restaurantName) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "INVALID_RESTAURANT_NAME",
      "Restaurant name is required to publish the restaurant profile"
    )
  }

  const restaurantPayload = {
    ownerId: owner._id,
    name: restaurantName,
    slug: slugify(restaurantName),
    description: draft.basicInfo?.description ?? "",
    cuisineTypes: draft.basicInfo?.cuisineTypes ?? [],
    tags: draft.basicInfo?.tags ?? [],
    logo: draft.basicInfo?.logo ?? { url: "", publicId: "" },
    coverImage: draft.basicInfo?.coverImage ?? { url: "", publicId: "" },
    contact: {
      phone: owner.phone,
      email: draft.basicInfo?.email ?? owner.email ?? ""
    },
    address: {
      address: draft.location?.address ?? "",
      city: draft.location?.city ?? "Netrokona"
    },
    location: {
      latitude: draft.location?.latitude ?? null,
      longitude: draft.location?.longitude ?? null
    },
    runtime: {
      isOnline: false,
      isVisible: false,
      currentOperationalStatus: "closed"
    },
    discovery: {
      isFeatured: false,
      featuredSortOrder: null,
      collectionIds: []
    },
    profileCompletion: {
      percentage: 0,
      completedWeight: 0
    }
  }

  const restaurant = draft.restaurantId
    ? await RestaurantModel.findByIdAndUpdate(draft.restaurantId, restaurantPayload, {
        new: true
      })
    : await RestaurantModel.create(restaurantPayload)

  if (!restaurant) {
    throw new AppError(
      StatusCodes.INTERNAL_SERVER_ERROR,
      "RESTAURANT_PUBLISH_FAILED",
      "Failed to publish restaurant profile"
    )
  }

  draft.restaurantId = restaurant._id
  await draft.save()

  reviewCase.restaurantId = restaurant._id
  reviewCase.status = "approved"
  reviewCase.reviewNote = ""
  reviewCase.reviewedByAdminId = adminId
  reviewCase.reviewedAt = new Date()
  await reviewCase.save()
  await ReviewCaseModel.updateOne(
    { _id: reviewCase._id },
    {
      $set: {
        reviewIssues: []
      }
    }
  )

  owner.activeRestaurantId = restaurant._id
  owner.restaurantLifecycleStatus = "approved"
  await owner.save()

  const payoutAccountNumber = draft.payoutSetup?.accountNumber ?? ""
  const payoutType = draft.payoutSetup?.type

  if (payoutType && payoutAccountNumber) {
    await PayoutMethodModel.findOneAndUpdate(
      { restaurantId: restaurant._id },
      {
        restaurantId: restaurant._id,
        type: payoutType,
        accountName: draft.payoutSetup?.accountName ?? restaurantName,
        accountNumber: payoutAccountNumber,
        isVerified: draft.payoutSetup?.isVerified ?? payoutAccountNumber === owner.phone,
        pendingAccountNumber: null,
        verificationSource:
          draft.payoutSetup?.isVerified ?? payoutAccountNumber === owner.phone ? "owner_phone" : null,
        verifiedAt:
          draft.payoutSetup?.isVerified ?? payoutAccountNumber === owner.phone ? new Date() : null
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    )
  }

  return {
    reviewCase,
    restaurant
  }
}
