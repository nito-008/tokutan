import * as v from "valibot";

/**
 * 成績
 */
export const GRADES = ["A+", "A", "B", "C", "D", "F", "P", "認", "履修中", "-"] as const;
export const GradeSchema = /* @__PURE__ */ v.picklist(GRADES);
export type Grade = v.InferOutput<typeof GradeSchema>;

/**
 * 科目区分（TWINSの値）
 */
export const CourseCategorySchema = /* @__PURE__ */ v.picklist(["A", "B", "C"]);
export type CourseCategory = v.InferOutput<typeof CourseCategorySchema>;

/**
 * @param value CSVの総合評価
 * @returns 定義済みの成績かどうか
 */
export function isGrade(value: string): value is Grade {
  return (GRADES as readonly string[]).includes(value);
}

/**
 * @param grade 総合評価
 * @returns 不合格かどうか。未確定の「-」は含めない
 */
export function isFailed(grade: Grade): boolean {
  return grade === "D" || grade === "F";
}

/**
 * @param grade 総合評価
 * @returns 認定を含めて修得済みかどうか
 */
export function isPassed(grade: Grade): boolean {
  return ["A+", "A", "B", "C", "P", "認"].includes(grade);
}

/**
 * @param grade 総合評価
 * @returns 履修中かどうか
 */
export function isInProgress(grade: Grade): boolean {
  return grade === "履修中";
}

/**
 * カテゴリ名のマッピング
 */
export const categoryNames: Record<CourseCategory, string> = {
  A: "専門科目",
  B: "専門基礎科目",
  C: "共通科目",
};
