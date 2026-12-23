import type { CourseCatalog } from "~/types";

const KDB_URL = "/data/kdb.json";

/**
 * @param signal 判定が不要になったときに取得を中断するシグナル
 * @returns 公式KdBの開講年度別科目一覧
 */
export async function fetchKdb(signal?: AbortSignal): Promise<CourseCatalog> {
  return fetchDistributedJson(KDB_URL, "kdb", signal);
}

/**
 * @param url 配布JSONのパス
 * @param label 取得失敗時のデータ名
 * @param signal 取得を中断するシグナル
 * @returns 取得した配布データ
 */
export async function fetchDistributedJson<T>(
  url: string,
  label: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(url, { cache: "no-store", signal });
  if (!response.ok) throw new Error(`Failed to fetch ${label}: ${response.status}`);
  return response.json();
}
