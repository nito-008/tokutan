import * as v from "valibot";
import {
  GraduationRequirementsSchema,
  type GraduationRequirements,
} from "~/types/requirements/graduation";
import { db } from "./index";

const fields = GraduationRequirementsSchema.entries;
const importSchema = v.object({
  ...fields,
  $schema: v.optional(v.string()),
  id: v.pipe(
    fields.id,
    v.check((value) => value.trim().length > 0),
  ),
  department: v.pipe(
    fields.department,
    v.check((value) => value.trim().length > 0),
  ),
  categories: v.pipe(fields.categories, v.nonEmpty()),
  totalCredits: v.optional(fields.totalCredits, 0),
  version: v.optional(fields.version, "1.0.0"),
  createdAt: v.optional(fields.createdAt),
  updatedAt: v.optional(fields.updatedAt),
});

/**
 * @param file 利用者が選んだ卒業要件ファイルまたはJSON文字列
 * @returns 新しいIDで保存したインポート要件
 */
export async function importRequirements(file: File | string): Promise<GraduationRequirements> {
  const text = typeof file === "string" ? file : await file.text();
  let data: unknown;
  let hasNonFiniteNumber = false;
  try {
    // 共通スキーマに v.finite() を含めると配布用 JSON Schema を生成できない。
    data = JSON.parse(text, (_, value: unknown) => {
      if (typeof value === "number" && !Number.isFinite(value)) hasNonFiniteNumber = true;
      return value;
    });
  } catch {
    throw new Error("JSONの解析に失敗しました");
  }
  const result = v.safeParse(importSchema, data);
  if (hasNonFiniteNumber || !result.success) throw new Error("無効な要件ファイルです");
  const requirement = result.output;
  delete requirement.$schema;
  if (!requirement.major?.trim()) delete requirement.major;
  for (const category of requirement.categories) {
    for (const sub of category.subcategories) {
      if ((sub.type !== "required" && invalidRange(sub)) || sub.groups.some(invalidRange))
        throw new Error("無効な要件ファイルです");
    }
  }
  return db.addImportedRequirement(requirement);
}

/**
 * @param range 区分または科目群の単位制限
 * @returns 下限が上限を超えるか
 */
function invalidRange({ minCredits, maxCredits }: { minCredits?: number; maxCredits?: number }) {
  return minCredits !== undefined && maxCredits !== undefined && minCredits > maxCredits;
}
