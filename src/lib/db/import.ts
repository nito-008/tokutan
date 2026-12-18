import type { GraduationRequirements } from "~/types";
import { db } from "./index";

/**
 * @param file 利用者が選んだ卒業要件JSON
 * @returns 新しいIDで保存したインポート要件
 */
export async function importRequirements(file: File): Promise<GraduationRequirements> {
  const text = await file.text();
  let data: GraduationRequirements;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("JSONの解析に失敗しました");
  }
  if (
    !data?.id ||
    !data.year ||
    !data.department ||
    !Array.isArray(data.categories) ||
    !data.categories.length
  ) {
    throw new Error("無効な要件ファイルです");
  }
  return db.addImportedRequirement(data);
}
