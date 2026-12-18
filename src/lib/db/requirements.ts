import type { GraduationRequirements } from "~/types";
import { db } from "./index";
import { loadAllRequirements } from "./requirements-loader";

/**
 * @returns 同梱の卒業要件と利用者が取り込んだ要件の一覧
 */
export async function getAllRequirements(): Promise<GraduationRequirements[]> {
  return [...(await loadAllRequirements()), ...(await db.getImportedRequirements())];
}
