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
  const response = await fetch(MASTER_DATA_URL, { cache: "no-store", signal });
  if (!response.ok) throw new Error(`Failed to fetch master data: ${response.status}`);
  return response.json();
}

/**
 * 指定されたカテゴリ階層に該当する科目番号のリストを取得
 */
export function getCourseIdsFromCategory(
  master: CourseTypeMasterNode[],
  majorCategory: string,
  middleCategory?: string,
  minorCategory?: string,
): string[] {
  const courseIds: string[] = [];

  // 大項目を探す
  const majorNode = master.find((node) => node.name === majorCategory);
  if (!majorNode) {
    return courseIds;
  }

  // 中項目が指定されていない場合、大項目配下すべてを収集
  if (!middleCategory) {
    collectCourseIds(majorNode.children, courseIds);
    return courseIds;
  }

  // 中項目を探す
  const middleNode = majorNode.children.find(
    (child): child is CourseTypeMasterNode =>
      typeof child !== "string" && child.name === middleCategory,
  );
  if (!middleNode) {
    return courseIds;
  }

  // 小項目が指定されていない場合、中項目配下すべてを収集
  if (!minorCategory) {
    collectCourseIds(middleNode.children, courseIds);
    return courseIds;
  }

  // 小項目を探す
  const minorNode = middleNode.children.find(
    (child): child is CourseTypeMasterNode =>
      typeof child !== "string" && child.name === minorCategory,
  );
  if (!minorNode) {
    return courseIds;
  }

  // 小項目配下の科目番号を収集
  collectCourseIds(minorNode.children, courseIds);
  return courseIds;
}

/**
 * 再帰的に科目番号を収集するヘルパー関数
 */
function collectCourseIds(children: (CourseTypeMasterNode | string)[], courseIds: string[]): void {
  for (const child of children) {
    if (typeof child === "string") {
      courseIds.push(child);
    } else {
      collectCourseIds(child.children, courseIds);
    }
  }
}
