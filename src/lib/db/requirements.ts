import type { GraduationRequirements } from "~/types";
import { db } from "./index";
import { loadAllRequirements } from "./requirements-loader";

export const IMPORTED_ID_PREFIX = "req-imported-";

/**
 * @returns 同梱の卒業要件と利用者が取り込んだ要件の一覧
 */
export async function getAllRequirements(): Promise<GraduationRequirements[]> {
  // 旧版の配布データも同じテーブルにあるため、全件取得すると廃止済みの要件が復活する。
  const imported = await db.requirements.where("id").startsWith(IMPORTED_ID_PREFIX).toArray();
  return [...(await loadAllRequirements()), ...imported];
}

// 要件を保存
export async function saveRequirements(requirements: GraduationRequirements): Promise<string> {
  const now = new Date().toISOString();
  const data: GraduationRequirements = {
    ...requirements,
    updatedAt: now,
    createdAt: requirements.createdAt || now,
  };
  await db.requirements.put(data);
  return data.id;
}
