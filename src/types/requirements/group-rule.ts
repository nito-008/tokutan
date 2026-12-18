import * as v from "valibot";

/**
 * カテゴリエントリ
 * TWINSのカテゴリ（大・中・小分類）で科目を指定する1エントリ
 */
export const CategoryEntrySchema = v.object({
  majorCategory: v.string(),
  middleCategory: v.optional(v.string()),
  minorCategory: v.optional(v.string()),
});

/**
 * IncludeRules（対象科目を定義）
 * グループの対象となる科目を定義するルールオブジェクト
 * 科目名・番号・区分のいずれかに一致し、allowedPrefixes があればその範囲に限る。
 */
export const IncludeRulesSchema = v.object({
  allowedPrefixes: v.optional(v.array(v.pipe(v.string(), v.minLength(1)))),
  maxCoursesPerCategory: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
  courseNames: v.optional(v.array(v.string())),
  prefixes: v.optional(v.array(v.string())),
  categories: v.optional(v.array(CategoryEntrySchema)),
});

/**
 * ExcludeRules（除外条件を定義）
 * 対象科目から除外する条件を定義するルールオブジェクト
 */
export const ExcludeRulesSchema = v.object({
  courseNames: v.optional(v.array(v.string())),
  prefixes: v.optional(v.array(v.string())),
  categories: v.optional(v.array(CategoryEntrySchema)),
});

export type IncludeRules = v.InferOutput<typeof IncludeRulesSchema>;
export type ExcludeRules = v.InferOutput<typeof ExcludeRulesSchema>;
export type CategoryEntry = v.InferOutput<typeof CategoryEntrySchema>;
