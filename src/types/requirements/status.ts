import * as v from "valibot";
import { DateTimeSchema, NonNegativeNumberSchema, IdSchema } from "../common";
import { SubcategoryTypeSchema } from "./subcategory";

/**
 * マッチした科目情報
 * 要件充足判定で各科目がどのように評価されたか
 */
export const MatchedCourseSchema = v.object({
  courseId: v.string(),
  courseName: v.string(),
  credits: NonNegativeNumberSchema,
  grade: v.string(),
  isPassed: v.boolean(),
  isInProgress: v.boolean(),
  isUnregistered: v.optional(v.boolean()),
  needsReview: v.optional(v.boolean()),
});

export type MatchedCourse = v.InferOutput<typeof MatchedCourseSchema>;

const progressFields = {
  earnedCredits: NonNegativeNumberSchema,
  inProgressCredits: NonNegativeNumberSchema,
  requiredCredits: NonNegativeNumberSchema,
  maxCredits: v.optional(NonNegativeNumberSchema),
  isSatisfied: v.boolean(),
};

/**
 * グループの充足状況
 */
export const GroupStatusSchema = v.object({
  groupId: IdSchema,
  ...progressFields,
  namedInProgressCredits: v.optional(NonNegativeNumberSchema),
  matchedCourses: v.array(MatchedCourseSchema),
});

export type GroupStatus = v.InferOutput<typeof GroupStatusSchema>;

/**
 * サブカテゴリの充足状況
 */
export const SubcategoryStatusSchema = v.object({
  subcategoryId: IdSchema,
  subcategoryType: SubcategoryTypeSchema,
  ...progressFields,
  groupStatuses: v.array(GroupStatusSchema),
  matchedCourses: v.array(MatchedCourseSchema),
});

export type SubcategoryStatus = v.InferOutput<typeof SubcategoryStatusSchema>;

/**
 * カテゴリの充足状況
 */
export const CategoryStatusSchema = v.object({
  categoryId: IdSchema,
  categoryName: v.string(),
  ...progressFields,
  subcategoryStatuses: v.array(SubcategoryStatusSchema),
});

export type CategoryStatus = v.InferOutput<typeof CategoryStatusSchema>;

/**
 * 卒業要件の充足状況（全体）
 */
export const RequirementStatusSchema = v.object({
  requirementsId: IdSchema,
  totalEarnedCredits: NonNegativeNumberSchema,
  totalInProgressCredits: NonNegativeNumberSchema,
  totalRequiredCredits: NonNegativeNumberSchema,
  isGraduationEligible: v.boolean(),
  isProvisionallyEligible: v.optional(v.boolean()),
  categoryStatuses: v.array(CategoryStatusSchema),
  unmatchedCourses: v.optional(v.array(MatchedCourseSchema)),
  calculatedAt: DateTimeSchema,
});

export type RequirementStatus = v.InferOutput<typeof RequirementStatusSchema>;
