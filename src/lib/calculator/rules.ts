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

export type Candidate = UserCourseRecord & { possibleIds?: string[]; needsReview?: boolean };

/**
 * @param course 確定分、または空き枠への仮算入を検討する認定科目
 * @param accepts 一つの番号が包含・除外などの条件をすべて満たすか
 * @returns 確定分は全候補、仮算入は一部の候補だけが条件を満たすか
 */
export function matchesIds(course: Candidate, accepts: (id: string) => boolean): boolean {
  if (!course.possibleIds) return accepts(course.courseId);
  const all = course.possibleIds.every(accepts);
  return course.needsReview ? !all && course.possibleIds.some(accepts) : all;
}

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
  const matchesId = (course: Candidate, id: string) =>
    allowed(id, rule) &&
    ((empty && mode === "include") ||
      (names.size > 0 && names.has(normalizeName(course.courseName))) ||
      names.has(id) ||
      prefixes.some((p) => id.startsWith(p)) ||
      categories.some((contains) => contains(course.year, id)));
  const matches = (course: Candidate) => {
    if (!course.possibleIds) return matchesId(course, course.courseId);
    return mode === "include"
      ? course.possibleIds.every((id) => matchesId(course, id))
      : course.possibleIds.some((id) => matchesId(course, id));
  };
  return { matches, matchesId, categories };
}

/** @returns 他学類の同名科目を除くための番号制約を満たすか */
function allowed(id: string, rule?: IncludeRules): boolean {
  return !rule?.allowedPrefixes?.length || rule.allowedPrefixes.some((p) => id.startsWith(p));
}

type NamedCourse = Candidate | (MatchedCourse & { isUnregistered: true });

/**
 * @param group 指定科目を含む必修グループ
 * @param context 判定対象と未履修時の科目情報
 * @param excluded 同じ番号が除外条件にも該当するか
 * @param previous 確定分を再配分しないための指定科目と修得単位
 * @returns 必修科目ごとに履修記録を1件、未履修なら表示用の科目情報を返す
 */
export function namedRequirements(
  group: RequirementGroup,
  context: { records: Candidate[]; catalog: Course[]; used: Set<string>; preferred?: string[] },
  excluded: (course: Candidate, id: string) => boolean,
  previous?: { named: NamedCourse[]; status: { earnedCredits: number } },
): NamedCourse[] {
  const { records, catalog, used, preferred } = context;
  const rules = group.includeRules;
  let remaining = previous
    ? (group.requiredCredits ?? Infinity) - previous.status.earnedCredits
    : Infinity;
  const matches: NamedCourse[] = [];
  for (const [index, raw] of (rules?.courseNames ?? []).entries()) {
    const names = raw.split(",").map(normalizeName).filter(Boolean);
    if (!names.length) continue;
    const prior = previous?.named[matches.length];
    if (prior?.isPassed) {
      matches.push(prior);
      continue;
    }
    const accepts = (id: string, name: string) =>
      allowed(id, rules) && (names.includes(id) || names.includes(normalizeName(name)));
    const expected = group.courseCredits?.[index];
    const record = records.find(
      (c) =>
        !used.has(c.id) &&
        c.credits <= remaining &&
        (expected === undefined || c.credits === expected) &&
        matchesIds(c, (id) => accepts(id, c.courseName) && !excluded(c, id)),
    );
    if (record) {
      if (prior && "id" in prior) used.delete(prior.id);
      remaining -= record.credits;
      used.add(record.id);
      matches.push(record);
      continue;
    }
    if (prior) {
      matches.push(prior);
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

/** @returns 同一の候補番号で包含・除外と区分を満たす算入先、および区分ごとの残り科目数 */
export function categoryLimits(
  maximum: number | undefined,
  included: ReturnType<typeof compileRule>,
  excluded: ReturnType<typeof compileRule>,
) {
  if (!maximum) return;
  const limits = { remaining: included.categories.map(() => maximum), categoriesFor, reserve };
  function categoriesFor(c: Candidate) {
    return included.categories.flatMap((contains, index) =>
      matchesIds(
        c,
        (id) => contains(c.year, id) && included.matchesId(c, id) && !excluded.matchesId(c, id),
      )
        ? [index]
        : [],
    );
  }
  function reserve(c: Candidate) {
    const [index] = categoriesFor(c);
    if (index === undefined || limits.remaining[index] <= 0) return false;
    limits.remaining[index]--;
    return true;
  }
  return limits;
}

/** @returns 上限内で目標以上になる最小の組合せ。届かない場合は最大の組合せ */
export function selectCredits(
  records: Candidate[],
  target: number,
  limit: number,
  limits?: ReturnType<typeof categoryLimits>,
): Candidate[] {
  if (target <= 0 || limit <= 0) return [];
  if (!limits && limit === Infinity && target === Infinity) return records;
  // CSV順に詰めると、例えば上限4に対する3・2・2単位で1単位が余る。
  type Choice = { sum: number; selected: Candidate[]; remaining: number[] };
  let best: Choice = { sum: 0, selected: [], remaining: limits?.remaining ?? [] };
  const choices = new Map<string | number, Choice>([[0, best]]);
  for (const course of records) {
    const categories = limits?.categoriesFor(course) ?? [undefined];
    // 追加中の組合せまで反復すると同じ科目を複数回使ってしまう。
    for (const { sum, selected, remaining } of Array.from(choices.values())) {
      const next = sum + course.credits;
      if (sum >= target || next > limit) continue;
      for (const index of categories) {
        // 同じ単位数でも空き区分が違えば、次の科目を追加できる組合せが異なる。
        if (index !== undefined && !remaining[index]) continue;
        const rest = index === undefined ? remaining : remaining.with(index, remaining[index] - 1);
        const key = limits ? [next, ...rest].join(",") : next;
        if (choices.has(key)) continue;
        const result = { sum: next, selected: [...selected, course], remaining: rest };
        if (next === target) {
          if (limits) limits.remaining = rest;
          return result.selected;
        }
        choices.set(key, result);
        if (best.sum < target ? next > best.sum : next >= target && next < best.sum) best = result;
      }
    }
  }
  if (limits) limits.remaining = best.remaining;
  return best.selected;
}
