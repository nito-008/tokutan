import type { CourseCatalog } from "~/types";

const KDB_URL = "/data/kdb.json";

/**
 * @param signal 判定が不要になったときに取得を中断するシグナル
 * @returns 公式KdBの開講年度別科目一覧
 */
export async function fetchKdb(signal?: AbortSignal): Promise<CourseCatalog> {
  const response = await fetch(KDB_URL, { cache: "no-store", signal });
  if (!response.ok) throw new Error(`Failed to fetch kdb: ${response.status}`);
  return response.json();
}
