import type {
  Course,
  CourseCatalog,
  IncludeRules,
  MatchedCourse,
  RequirementGroup,
  UserCourseRecord,
} from "~/types";
import { type CourseTypeMaster, getCourseIdsFromCategory } from "../db/courseTypeMaster";

/** @returns 全半角と余分な空白を揃えた名前。卒業研究Aとaは区別する。 */
export function normalizeName(name: string): string {
  return name.normalize("NFKC").replace(/\s+/g, " ").trim();
}

/** @returns 同じ科目番号の再履修では合格を優先した、判定対象の一覧 */
export function uniqueRecords(records: UserCourseRecord[]): UserCourseRecord[] {
  const rank = (c: MatchedCourse) => (c.isPassed ? 0 : c.isInProgress ? 1 : 2);
  const sorted = [...records].sort(
    (a, b) => rank(a) - rank(b) || b.credits - a.credits || a.courseId.localeCompare(b.courseId),
  );
  const unique = new Map<string, UserCourseRecord>();
  for (const record of sorted) {
    const key = record.courseId || `row:${record.id}`;
    if (!unique.has(key)) unique.set(key, record);
  }
  return [...unique.values()];
}

export type Candidate = UserCourseRecord & { possibleIds?: string[] };

/**
 * @param records 判定対象の成績
 * @param catalog 開講年度別の公式KdBの科目
 * @param passed 科目番号付きの合格済み科目の正規化名
 * @returns 番号なし認定行ごとに正規化名と同年度・同名の科目候補
 */
function recognizedCourses(
  records: UserCourseRecord[],
  catalog: CourseCatalog,
  passed: ReadonlySet<string>,
) {
  const byYear = new Map<number, Map<string, Course[]>>();
  const recognized = new Map<UserCourseRecord, { name: string; courses: Course[] }>();
  for (const record of records) {
    if (record.courseId || record.grade !== "認" || record.credits <= 0) continue;
    const name = normalizeName(record.courseName);
    if (!name || passed.has(name)) continue;
    const byName = byYear.get(record.year) ?? new Map<string, Course[]>();
    const courses = byName.get(name) ?? [];
    byName.set(name, courses);
    byYear.set(record.year, byName);
    recognized.set(record, { name, courses });
  }
  // 全科目を索引化すると、認定科目が少ない場合まで不要な索引を持つことになる。
  for (const [year, byName] of byYear) {
    for (const course of catalog[year] ?? []) {
      byName.get(normalizeName(course.name))?.push(course);
    }
  }
  return recognized;
}

/**
 * @param records 重複した再履修を除いた成績
 * @param catalog 公式KdBの科目
 * @returns 認定行には全候補を保持する。照合できない行は別途、未算入として表示する。
 */
export function candidatesFor(records: UserCourseRecord[], catalog: CourseCatalog): Candidate[] {
  const passed = new Set(
    records.filter((c) => c.courseId && c.isPassed).map((c) => normalizeName(c.courseName)),
  );
  const recognized = recognizedCourses(records, catalog, passed);
  const candidates: Candidate[] = [];
  for (const record of records) {
    if (record.courseId) {
      candidates.push(record);
      continue;
    }
    const match = recognized.get(record);
    if (!match || passed.has(match.name)) continue;
    const possibleIds = match.courses.filter((c) => c.credits === record.credits).map((c) => c.id);
    if (!possibleIds.length) continue;
    // 代表の番号を割り振ると、同名科目の開設学類や対象クラスを誤って確定してしまう。
    candidates.push({ ...record, possibleIds });
    passed.add(match.name);
  }
  return candidates;
}

/** @returns 区分の科目番号を展開した照合条件と、各区分の科目一覧 */
export function compileRule(
  rule: IncludeRules | undefined,
  master: CourseTypeMaster,
  mode: "include" | "exclude",
) {
  const names = new Set(rule?.courseNames?.map(normalizeName).filter(Boolean));
  const prefixes = rule?.prefixes?.map((p) => p.trim()).filter(Boolean) ?? [];
  const categories = (rule?.categories ?? [])
    .filter((c) => c.majorCategory)
    .map((c) => {
      const byYear = new Map(
        Object.entries(master).map(
          ([year, nodes]) =>
            [
              Number(year),
              new Set(
                getCourseIdsFromCategory(nodes, c.majorCategory, c.middleCategory, c.minorCategory),
              ),
            ] as const,
        ),
      );
      return (year: number, id: string) => byYear.get(year)?.has(id) ?? false;
    });
  const empty = !names.size && !prefixes.length && !categories.length;
  const matches = (course: Candidate) => {
    const nameMatches = names.has(normalizeName(course.courseName));
    const matchesId = (id: string) =>
      allowed(id, rule) &&
      ((empty && mode === "include") ||
        nameMatches ||
        names.has(id) ||
        prefixes.some((p) => id.startsWith(p)) ||
        categories.some((contains) => contains(course.year, id)));
    if (!course.possibleIds) return matchesId(course.courseId);
    return mode === "include"
      ? course.possibleIds.every(matchesId)
      : course.possibleIds.some(matchesId);
  };
  return { matches, categories };
}

/** @returns 他学類の同名科目を除くための番号制約を満たすか */
function allowed(id: string, rule?: IncludeRules): boolean {
  return !rule?.allowedPrefixes?.length || rule.allowedPrefixes.some((p) => id.startsWith(p));
}

/** @returns 必修科目ごとに履修記録を1件、未履修なら表示用の科目情報を返す */
export function namedRequirements(
  group: RequirementGroup,
  records: Candidate[],
  catalog: Course[],
  used: Set<string>,
  preferred?: string[],
): MatchedCourse[] {
  const rules = group.includeRules;
  const matches: MatchedCourse[] = [];
  for (const [index, raw] of (rules?.courseNames ?? []).entries()) {
    const names = raw.split(",").map(normalizeName).filter(Boolean);
    if (!names.length) continue;
    const accepts = (id: string, name: string) =>
      allowed(id, rules) && (names.includes(id) || names.includes(normalizeName(name)));
    const expected = group.courseCredits?.[index];
    const record = records.find(
      (c) =>
        !used.has(c.id) &&
        (c.possibleIds ?? [c.courseId]).every((id) => accepts(id, c.courseName)) &&
        (expected === undefined || c.credits === expected),
    );
    if (record) {
      used.add(record.id);
      matches.push(record);
      continue;
    }
    const choices = catalog.filter((c) => accepts(c.id, c.name));
    const course = choices.find((c) => preferred?.some((p) => c.id.startsWith(p))) ?? choices[0];
    matches.push({
      courseId: course?.id ?? "",
      courseName: course?.name ?? names[0],
      credits: expected ?? course?.credits ?? 0,
      grade: "未履修",
      isPassed: false,
      isInProgress: false,
      isUnregistered: true,
    });
  }
  return matches;
}

/** @returns 上限内で目標以上になる最小の組合せ。届かない場合は最大の組合せ */
export function selectCredits(
  records: UserCourseRecord[],
  target: number,
  limit: number,
): UserCourseRecord[] {
  if (target <= 0 || limit <= 0) return [];
  if (limit === Infinity && target === Infinity) return records;
  // CSV順に詰めると、例えば上限4に対する3・2・2単位で1単位が余る。
  const choices = new Map<number, UserCourseRecord[]>([[0, []]]);
  for (const course of records) {
    // 追加中の組合せまで反復すると同じ科目を複数回使ってしまう。
    const previous = Array.from(choices);
    for (const [sum, selected] of previous) {
      const next = sum + course.credits;
      if (sum >= target || next > limit || choices.has(next)) continue;
      const result = [...selected, course];
      if (next === target) return result;
      choices.set(next, result);
    }
  }
  const totals = [...choices.keys()].sort((a, b) => a - b);
  return choices.get(totals.find((n) => n >= target) ?? totals[totals.length - 1]) ?? [];
}
