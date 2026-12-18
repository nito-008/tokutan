import type { GraduationRequirements } from "~/types";
import { db } from "./index";
import { loadAllRequirements } from "./requirements-loader";

const LEGACY_IMPORT_PREFIX = "req-imported-";

/**
 * @returns 同梱の卒業要件と利用者が取り込んだ要件の一覧
 */
export async function getAllRequirements(): Promise<GraduationRequirements[]> {
  // 旧版の配布データも同じテーブルにあるため、全件取得すると廃止済みの要件が復活する。
  const imported = await db.requirements
    .filter((r) => r.imported || r.id.startsWith(LEGACY_IMPORT_PREFIX))
    .toArray();
  return [...(await loadAllRequirements()), ...imported];
}
