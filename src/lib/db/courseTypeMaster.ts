import { fetchDistributedJson } from "./kdb";

const MASTER_DATA_URL = "/data/course-types.json";

export type CourseTypeMaster = Record<number, CourseTypeMasterNode[]>;

export interface CourseTypeMasterNode {
  name: string;
  children: (CourseTypeMasterNode | string)[];
}

/**
 * @param signal 判定が不要になったときに取得を中断するシグナル
 * @returns 大学公式KdBから生成した学群の科目区分
 */
export async function getCourseTypeMaster(signal?: AbortSignal): Promise<CourseTypeMaster> {
  return fetchDistributedJson(MASTER_DATA_URL, "master data", signal);
}

const categoryCache = new WeakMap<
  CourseTypeMaster | CourseTypeMasterNode[],
  Map<string, ReadonlySet<string>>
>();

/**
 * @param master 年度別の科目区分、または単年度の大分類一覧
 * @param majorCategory 大分類
 * @param middleCategory 中分類。省略時は大分類全体
 * @param minorCategory 小分類。中分類の指定時のみ有効
 * @param year 年度別データの開講年度
 * @returns 指定範囲内の科目番号の集合
 */
export function getCourseIdSetFromCategory(
  master: CourseTypeMaster | CourseTypeMasterNode[],
  majorCategory: string,
  middleCategory?: string,
  minorCategory?: string,
  year?: number,
): ReadonlySet<string> {
  let cache = categoryCache.get(master);
  if (!cache) {
    cache = new Map();
    categoryCache.set(master, cache);
  }
  const key = `${year ?? ""}\0${majorCategory}\0${middleCategory ?? ""}\0${middleCategory ? (minorCategory ?? "") : ""}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const path = [majorCategory];
  if (middleCategory) {
    path.push(middleCategory);
    if (minorCategory) path.push(minorCategory);
  }
  let children: CourseTypeMasterNode["children"] = Array.isArray(master)
    ? master
    : year === undefined
      ? []
      : (master[year] ?? []);
  for (const name of path) {
    const node = children.find(
      (child): child is CourseTypeMasterNode => typeof child !== "string" && child.name === name,
    );
    children = node?.children ?? [];
  }
  const ids = new Set<string>();
  collectCourseIds(children, ids);
  cache.set(key, ids);
  return ids;
}

/**
 * @param master 単年度の大分類一覧または年度別の科目区分
 * @param majorCategory 大分類
 * @param middleCategory 中分類
 * @param minorCategory 小分類
 * @param year 年度別データの開講年度
 * @returns キャッシュと独立した科目番号の配列
 */
export function getCourseIdsFromCategory(
  master: CourseTypeMasterNode[] | CourseTypeMaster,
  majorCategory: string,
  middleCategory?: string,
  minorCategory?: string,
  year?: number,
): string[] {
  return Array.from(
    getCourseIdSetFromCategory(master, majorCategory, middleCategory, minorCategory, year),
  );
}

/**
 * @param children 対象区分の子要素
 * @param courseIds 科目番号の追加先
 * @returns 配下の科目番号を追加して終了
 */
function collectCourseIds(
  children: (CourseTypeMasterNode | string)[],
  courseIds: Set<string>,
): void {
  for (const child of children) {
    if (typeof child === "string") {
      courseIds.add(child);
    } else {
      collectCourseIds(child.children, courseIds);
    }
  }
}
