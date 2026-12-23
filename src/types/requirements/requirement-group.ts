import * as v from "valibot";
import { NonNegativeNumberSchema, IdSchema } from "../common";
import { ExcludeRulesSchema, IncludeRulesSchema } from "./group-rule";

/**
 * 要件グループ
 * 選択科目・自由科目の単位要件を定義するグループ
 * includeRulesで対象科目を定義し、excludeRulesで除外条件を定義する
 * 必修科目の場合はrequiredCreditsを使用し、選択科目の場合はminCredits/maxCreditsを使用する
 */
export const RequirementGroupSchema = v.object({
  id: IdSchema,
  handbookLabel: v.optional(v.pipe(v.string(), v.minLength(1))),
  requiredCredits: v.optional(NonNegativeNumberSchema),
  minCredits: v.optional(NonNegativeNumberSchema),
  maxCredits: v.optional(NonNegativeNumberSchema),
  includeRules: v.optional(IncludeRulesSchema),
  alternativeRules: v.optional(v.array(IncludeRulesSchema)),
  courseCredits: v.optional(v.array(NonNegativeNumberSchema)),
  excludeRules: v.optional(ExcludeRulesSchema),
});

export type RequirementGroup = v.InferOutput<typeof RequirementGroupSchema>;
