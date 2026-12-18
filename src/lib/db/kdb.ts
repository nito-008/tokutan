import type { Course, KdbCourse } from "~/types";
import { convertKdbCourse } from "~/types";

const KDB_URL = "/data/kdb.json";

/**
 * @returns 最新のKDBをアプリの科目形式に変換した一覧
 */
export async function fetchKdb(): Promise<Course[]> {
  const response = await fetch(KDB_URL, { cache: "no-store" });
  if (!response.ok) throw new Error(`Failed to fetch kdb: ${response.status}`);
  const data: KdbCourse[] = await response.json();
  return data.map(convertKdbCourse);
}
