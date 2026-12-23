import type {
  Course,
  CourseCatalog,
  IncludeRules,
  MatchedCourse,
  RequirementGroup,
  UserCourseRecord,
} from "~/types";
import { type CourseTypeMaster, getCourseIdSetFromCategory } from "../db/courseTypeMaster";
import { roundCredits, isCreditSatisfied } from "../requirements/credits";

/**
 * @param name 元の科目名
 * @param cache 一連の判定で共有する正規化名
 * @returns 全半角と余分な空白を揃えた名前。卒業研究Aとaは区別する。 */
export function normalizeName(name: string, cache?: Map<string, string>): string {
  const known = cache?.get(name);
  if (known !== undefined) return known;
  const normalized = name.normalize("NFKC").replace(/\s+/g, " ").trim();
  cache?.set(name, normalized);
  return normalized;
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

type CatalogIndex = {
  byId: Map<string, Course[]>;
  byNormalizedName: Map<string, Course[]>;
  position: Map<Course, number>;
};
const indexes = new WeakMap<readonly Course[], CatalogIndex>();

/**
 * @param courses 年度別の開講科目
 * @returns 同名・同番号の全クラスと掲載順を保持する索引
 */
function catalogIndex(courses: readonly Course[]) {
  const cached = indexes.get(courses);
  if (cached) return cached;
  const index: CatalogIndex = { byId: new Map(), byNormalizedName: new Map(), position: new Map() };
  const names = new Map<string, string>();
  for (const [i, course] of courses.entries()) {
    if (!index.position.has(course)) index.position.set(course, i);
    for (const [map, key] of [
      [index.byId, course.id],
      [index.byNormalizedName, normalizeName(course.name, names)],
    ] as const) {
      const list = map.get(key);
      if (list) list.push(course);
      else map.set(key, [course]);
    }
  }
  indexes.set(courses, index);
  return index;
}

/**
 * @param catalog 開講年度別の科目一覧
 * @returns 登録された最新の開講年度。該当する年度がなければ未定義
 */
export function latestYear(catalog: CourseCatalog): number | undefined {
  let latest: number | undefined;
  for (const key of Object.keys(catalog)) {
    const year = Number(key);
    if (
      Number.isSafeInteger(year) &&
      year > 0 &&
      String(year) === key &&
      (latest === undefined || year > latest)
    )
      latest = year;
  }
  return latest;
}

/**
 * @param prefixes 科目番号の接頭辞
 * @returns 前後の空白と空の項目を除いた接頭辞
 */
export function normalizedPrefixes(prefixes?: string[]) {
  return prefixes?.map((p) => p.trim()).filter(Boolean) ?? [];
}

/**
 * @param rule 科目の条件
 * @returns 大分類を指定した区分
 */
export function ruleCategories(rule?: IncludeRules) {
  return rule?.categories?.filter((c) => c.majorCategory) ?? [];
}

/**
 * @param group 必修科目群
 * @returns 主条件と代替条件を要件の記載順に並べた一覧
 */
export function groupRoutes(group: RequirementGroup) {
  return [group.includeRules, ...(group.alternativeRules ?? [])].filter(
    (r): r is IncludeRules => !!r,
  );
}

/**
 * @param group 必修科目群
 * @returns 区分または接頭辞を指定した履修方法
 */
export function requiredRoutes(group: RequirementGroup) {
  return groupRoutes(group).filter(
    (rule) => ruleCategories(rule).length > 0 || normalizedPrefixes(rule.prefixes).length > 0,
  );
}

/**
 * @param group 必修科目群
 * @returns 指定必修ごとの代替名と、空行を除く前の位置に対応する単位数
 */
export function namedCourses(group: RequirementGroup) {
  return (group.includeRules?.courseNames ?? []).flatMap((raw, index) => {
    const alternatives = raw
      .split(",")
      .map((name) => normalizeName(name))
      .filter(Boolean);
    return alternatives.length
      ? [{ alternatives, expectedCredits: group.courseCredits?.[index] }]
      : [];
  });
}

/**
 * @param records 重複した再履修を除いた成績
 * @param catalog 公式KdBの科目
 * @param cache 判定で共有する正規化名
 * @returns 認定行には全候補を保持する。照合できない行は別途、未算入として表示する。
 */
export function candidatesFor(
  records: UserCourseRecord[],
  catalog: CourseCatalog,
  cache = new Map<string, string>(),
): Candidate[] {
  const passed = new Set(
    records.filter((c) => c.courseId && c.isPassed).map((c) => normalizeName(c.courseName, cache)),
  );

  const candidates: Candidate[] = [];
  for (const record of records) {
    if (record.courseId) {
      candidates.push(record);
      continue;
    }
    if (record.grade !== "認" || record.credits <= 0) continue;
    const name = normalizeName(record.courseName, cache);
    const courses = catalog[record.year];
    if (!name || passed.has(name) || !courses) continue;
    const possibleIds = (catalogIndex(courses).byNormalizedName.get(name) ?? [])
      .filter((c) => c.credits === record.credits)
      .map((c) => c.id);
    if (!possibleIds.length) continue;
    // 代表の番号を割り振ると、同名科目の開設学類や対象クラスを誤って確定してしまう。
    candidates.push({ ...record, possibleIds });
    passed.add(name);
  }
  return candidates;
}

/**
 * @param rule 包含または除外する条件
 * @param master 年度別の科目区分
 * @param mode 空の条件を包含と除外のどちらとして扱うか
 * @param cache 判定で共有する正規化名
 * @returns 区分の科目番号を展開した照合条件と、各区分の科目一覧
 */
export function compileRule(
  rule: IncludeRules | undefined,
  master: CourseTypeMaster,
  mode: "include" | "exclude",
  cache = new Map<string, string>(),
) {
  const names = new Set(rule?.courseNames?.map((n) => normalizeName(n, cache)).filter(Boolean));
  const prefixes = normalizedPrefixes(rule?.prefixes);
  const allowed = allowedIds(rule);
  const categories = ruleCategories(rule).map(
    ({ majorCategory, middleCategory, minorCategory }) => {
      const byYear = new Map<number, ReadonlySet<string>>();
      for (const [year, nodes] of Object.entries(master)) {
        byYear.set(
          Number(year),
          getCourseIdSetFromCategory(nodes, majorCategory, middleCategory, minorCategory),
        );
      }
      return (year: number, id: string) => byYear.get(year)?.has(id) ?? false;
    },
  );
  const empty = !names.size && !prefixes.length && !categories.length;
  const matchesId = (course: Pick<Candidate, "year" | "courseName">, id: string) =>
    allowed(id) &&
    ((empty && mode === "include") ||
      (names.size > 0 && names.has(normalizeName(course.courseName, cache))) ||
      names.has(id) ||
      prefixes.some((p) => id.startsWith(p)) ||
      categories.some((contains) => contains(course.year, id)));
  const matches = (course: Candidate) => {
    if (!course.possibleIds) return matchesId(course, course.courseId);
    return mode === "include"
      ? course.possibleIds.every((id) => matchesId(course, id))
      : course.possibleIds.some((id) => matchesId(course, id));
  };
  return {
    matches,
    matchesId,
    categories,
    hasOtherCriteria: names.size > 0 || prefixes.length > 0,
  };
}

/**
 * @param rule 番号制限を含む条件
 * @returns 有効な接頭辞がなければ全番号を許可する判定関数
 */
function allowedIds(rule?: IncludeRules) {
  const prefixes = normalizedPrefixes(rule?.allowedPrefixes);
  return (id: string) => !prefixes.length || prefixes.some((p) => id.startsWith(p));
}

/**
 * @param group 判定対象の科目群
 * @param required 必修の場合は指定科目と履修方法を分ける
 * @param master 年度別の科目区分
 * @param cache 一連の判定で共有する正規化名
 * @param latest 最新年度の科目一覧
 * @param preferred 優先する科目番号の接頭辞
 * @returns 配分状態を持たず再利用できる照合条件
 */
export function compileGroup(
  group: RequirementGroup,
  required: boolean,
  master: CourseTypeMaster,
  cache: Map<string, string>,
  latest: { courses: Course[]; year: number } = { courses: [], year: 0 },
  preferred: string[] = [],
) {
  const allowed = allowedIds(group.includeRules);
  const routes = required ? requiredRoutes(group) : [group.includeRules];
  const excluded = compileRule(group.excludeRules, master, "exclude", cache);
  return {
    excluded,
    routes: routes.map((rule) => ({
      rule,
      included: compileRule(
        required ? { ...rule, courseNames: [] } : rule,
        master,
        "include",
        cache,
      ),
    })),
    named: (required ? namedCourses(group) : []).map(({ alternatives, expectedCredits }) => ({
      alternatives,
      expectedCredits,
      placeholder: unregisteredCourse(
        alternatives,
        expectedCredits,
        latest,
        preferred,
        allowed,
        excluded,
      ),
      matchesId: (course: Candidate, id: string) =>
        allowed(id) &&
        (alternatives.includes(id) ||
          alternatives.includes(normalizeName(course.courseName, cache))),
    })),
  };
}

/**
 * @param names 代替名または番号
 * @param expected 指定単位数
 * @param catalog 最新年度の科目一覧
 * @param preferred 優先する接頭辞
 * @param allowed 科目番号の制限
 * @param excluded 除外条件
 * @returns 単位数、接頭辞、掲載順の順で選んだ未履修表示
 */
function unregisteredCourse(
  names: string[],
  expected: number | undefined,
  catalog: { courses: Course[]; year: number },
  preferred: string[],
  allowed: (id: string) => boolean,
  excluded: ReturnType<typeof compileRule>,
): MatchedCourse & { isUnregistered: true } {
  const index = catalogIndex(catalog.courses);
  let course: Course | undefined;
  let best = Infinity;
  for (const name of names) {
    for (const candidate of [
      ...(index.byId.get(name) ?? []),
      ...(index.byNormalizedName.get(name) ?? []),
    ]) {
      if (
        !allowed(candidate.id) ||
        excluded.matchesId({ courseName: candidate.name, year: catalog.year }, candidate.id)
      )
        continue;
      const rank =
        (expected !== undefined && candidate.credits !== expected ? 2 : 0) +
        (preferred.some((p) => candidate.id.startsWith(p)) ? 0 : 1);
      if (
        !course ||
        rank < best ||
        (rank === best && index.position.get(candidate)! < index.position.get(course)!)
      ) {
        course = candidate;
        best = rank;
      }
    }
  }
  return {
    courseId: course?.id ?? "",
    courseName: course?.name ?? names[0],
    credits: expected ?? course?.credits ?? 0,
    grade: "未履修",
    isPassed: false,
    isInProgress: false,
    isUnregistered: true,
  };
}

type NamedCourse = Candidate | (MatchedCourse & { isUnregistered: true });

/**
 * @param group 指定科目を含む必修グループ
 * @param context 判定対象と算入済みの記録
 * @param compiled 指定必修と番号制限、除外条件
 * @param previous 確定分を再配分しないための指定科目と修得単位
 * @returns 必修科目ごとに履修記録を1件、未履修なら表示用の科目情報を返す
 */
export function namedRequirements(
  group: RequirementGroup,
  context: {
    records: Candidate[];
    used: Set<string>;
  },
  compiled: ReturnType<typeof compileGroup>,
  previous?: { named: NamedCourse[]; status: { earnedCredits: number } },
): NamedCourse[] {
  const { records, used } = context;
  const { named, excluded } = compiled;
  const maximum = previous ? (group.requiredCredits ?? Infinity) : Infinity;
  let allocated = previous?.status.earnedCredits ?? 0;
  const matches: NamedCourse[] = [];
  for (const { placeholder, expectedCredits: expected, matchesId } of named) {
    const prior = previous?.named[matches.length];
    if (prior?.isPassed) {
      matches.push(prior);
      continue;
    }
    const record = records.find(
      (c) =>
        !used.has(c.id) &&
        isCreditSatisfied(maximum, allocated + c.credits) &&
        (expected === undefined || c.credits === expected) &&
        matchesIds(c, (id) => matchesId(c, id) && !excluded.matchesId(c, id)),
    );
    if (record) {
      if (prior && "id" in prior) used.delete(prior.id);
      allocated += record.credits;
      used.add(record.id);
      matches.push(record);
      continue;
    }
    matches.push(prior ?? placeholder);
  }
  return matches;
}

/**
 * @param maximum 区分別の科目数上限
 * @param included 包含条件
 * @param excluded 除外条件
 * @returns 同一の候補番号で包含・除外と区分を満たす算入先、および区分ごとの残り科目数 */
export function categoryLimits(
  maximum: number | undefined,
  included: ReturnType<typeof compileRule>,
  excluded: ReturnType<typeof compileRule>,
) {
  if (!maximum || !included.categories.length) return;
  const limits = { remaining: included.categories.map(() => maximum), categoriesFor };
  const categoryCache = new Map<Candidate, (number | undefined)[]>();
  /**
   * @param c 履修候補
   * @returns 同じ番号で条件を満たす区分の位置。区分外の一致は枠を消費しない
   */
  function categoriesFor(c: Candidate) {
    const cached = categoryCache.get(c);
    if (cached) return cached;
    const indices: (number | undefined)[] = included.categories.flatMap((contains, index) =>
      matchesIds(
        c,
        (id) => contains(c.year, id) && included.matchesId(c, id) && !excluded.matchesId(c, id),
      )
        ? [index]
        : [],
    );
    if (
      included.hasOtherCriteria &&
      (!indices.length || c.needsReview) &&
      matchesIds(
        c,
        (id) =>
          included.matchesId(c, id) &&
          !excluded.matchesId(c, id) &&
          !included.categories.some((contains) => contains(c.year, id)),
      )
    )
      indices.push(undefined);
    categoryCache.set(c, indices);
    return indices;
  }
  return limits;
}

/**
 * @param records 算入候補
 * @param target 目標単位数
 * @param fits 追加分を含む累計が上限内か
 * @param limits 区分別の初期枠と照合結果
 * @param fixed 区分の割り当てだけを再検討する修得済み科目
 * @returns 上限内で目標以上になる最小の組合せ。届かない場合は最大の組合せ */
export function selectCredits(
  records: Candidate[],
  target: number,
  fits: (credits: number) => boolean,
  limits?: ReturnType<typeof categoryLimits>,
  fixed: Candidate[] = [],
): Candidate[] {
  if (target <= 0) return [];
  const positive = records.filter((c) => c.credits > 0);
  if (!positive.length) return [];
  if (!limits) {
    if (target === Infinity && fits(Infinity)) return positive;
    const sum = positive.reduce((n, c) => n + c.credits, 0);
    if (isCreditSatisfied(target, sum) && fits(sum)) return positive;
  }
  // CSV順に詰めると、例えば上限4に対する3・2・2単位で1単位が余る。
  type Choice = { sum: number; course?: Candidate; prev?: Choice; remaining: number[] };
  let best: Choice = { sum: 0, remaining: limits?.remaining ?? [] };
  let choices = new Map<string | number, Choice>([[0, best]]);
  if (limits) {
    // 修得済み科目を通常の候補に戻すと、後続の科目に押し出される。
    for (const course of fixed) {
      const assignments = new Map<string | number, Choice>();
      for (const { remaining } of choices.values()) {
        for (const index of limits.categoriesFor(course)) {
          if (index !== undefined && !remaining[index]) continue;
          const rest =
            index === undefined ? remaining : remaining.with(index, remaining[index] - 1);
          assignments.set(rest.join(","), { sum: 0, remaining: rest });
        }
      }
      choices = assignments;
    }
  }
  search: for (const course of positive) {
    const categories = limits?.categoriesFor(course) ?? [undefined];
    // 追加中の組合せまで反復すると同じ科目を複数回使ってしまう。
    for (const prev of Array.from(choices.values())) {
      const { sum, remaining } = prev;
      const next = sum + course.credits;
      if (isCreditSatisfied(sum, target) || !fits(next)) continue;
      const rounded = roundCredits(next);
      for (const index of categories) {
        // 同じ単位数でも空き区分が違えば、次の科目を追加できる組合せが異なる。
        if (index !== undefined && !remaining[index]) continue;
        const rest = index === undefined ? remaining : remaining.with(index, remaining[index] - 1);
        const key = limits ? [rounded, ...rest].join(",") : rounded;
        if (choices.has(key)) continue;
        const result = { sum: next, course, prev, remaining: rest };
        if (isCreditSatisfied(next, target) && isCreditSatisfied(target, next)) {
          best = result;
          break search;
        }
        choices.set(key, result);
        if (
          !isCreditSatisfied(best.sum, target)
            ? next > best.sum
            : isCreditSatisfied(next, target) && next < best.sum
        )
          best = result;
      }
    }
  }
  const selected: Candidate[] = [];
  for (let node: Choice | undefined = best; node?.course; node = node.prev)
    selected.push(node.course);
  return selected.reverse();
}
