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

const courseIdCollator = new Intl.Collator();

/** @returns 再履修の優先順位 */
function rank(c: MatchedCourse) {
  return c.isPassed ? 0 : c.isInProgress ? 1 : 2;
}

/** @returns 配分の優先順。追加候補の安定挿入にも使う */
export function compareRecords(a: UserCourseRecord, b: UserCourseRecord) {
  return (
    rank(a) - rank(b) || b.credits - a.credits || courseIdCollator.compare(a.courseId, b.courseId)
  );
}

/** @returns 同じ科目番号の再履修では合格を優先した、判定対象の一覧 */
export function uniqueRecords(records: UserCourseRecord[]): UserCourseRecord[] {
  const unique = new Map<string, UserCourseRecord>();
  for (const record of records) {
    const key = record.courseId || `row:${record.id}`;
    const previous = unique.get(key);
    if (!previous) unique.set(key, record);
    else if (compareRecords(record, previous) < 0) {
      unique.delete(key);
      unique.set(key, record);
    }
  }
  return [...unique.values()].sort(compareRecords);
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

export type CatalogIndex = {
  normalizedNames: string[];
  byId: Map<string, Course[]>;
  byNormalizedName: Map<string, Course[]>;
  position: Map<Course, number>;
};
const indexes = new WeakMap<readonly Course[], CatalogIndex>();

/**
 * @param courses 年度別の開講科目
 * @returns 同名・同番号の全クラスと掲載順を保持する索引
 */
export function catalogIndex(courses: readonly Course[]) {
  const cached = indexes.get(courses);
  if (cached) return cached;
  const index: CatalogIndex = {
    normalizedNames: [],
    byId: new Map(),
    byNormalizedName: new Map(),
    position: new Map(),
  };
  const names = new Map<string, string>();
  for (let i = 0; i < courses.length; i++) {
    const course = courses[i];
    const name = normalizeName(course.name, names);
    index.normalizedNames.push(name);
    if (!index.position.has(course)) index.position.set(course, i);
    const byId = index.byId.get(course.id);
    if (byId) byId.push(course);
    else index.byId.set(course.id, [course]);
    const byName = index.byNormalizedName.get(name);
    if (byName) byName.push(course);
    else index.byNormalizedName.set(name, [course]);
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

/** @param prefixes 正規化済み接頭辞
 * @returns 先頭文字で絞り込む照合関数。指定なしの場合は未定義 */
export function compilePrefixes(prefixes: string[]) {
  if (!prefixes.length) return;
  if (prefixes.length < 4)
    return (id: string) => {
      for (let i = 0; i < prefixes.length; i++) if (id.startsWith(prefixes[i])) return true;
      return false;
    };
  const keyLen = Math.min(2, ...prefixes.map((p) => p.length));
  const buckets = new Map<string, string[]>();
  for (const prefix of prefixes) {
    const key = prefix.slice(0, keyLen);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(prefix);
    else buckets.set(key, [prefix]);
  }
  return (id: string) => {
    const bucket = buckets.get(id.slice(0, keyLen));
    if (bucket) for (const prefix of bucket) if (id.startsWith(prefix)) return true;
    return false;
  };
}

type CategoryUnion = { sources: ReadonlySet<string>[]; ids: ReadonlySet<string> };
const categoryUnions = new WeakMap<
  NonNullable<IncludeRules["categories"]>,
  Map<number, CategoryUnion>
>();

type Matcher = (id: string, normalizedName: string) => boolean;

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
  const prefix = compilePrefixes(normalizedPrefixes(rule?.prefixes));
  const allowed = compilePrefixes(normalizedPrefixes(rule?.allowedPrefixes));
  const sets = ruleCategories(rule).map(({ majorCategory, middleCategory, minorCategory }) => {
    const byYear = new Map<number, ReadonlySet<string>>();
    return (year: number) => {
      let ids = byYear.get(year);
      if (!ids) {
        ids = getCourseIdSetFromCategory(
          master,
          majorCategory,
          middleCategory,
          minorCategory,
          year,
        );
        byYear.set(year, ids);
      }
      return ids;
    };
  });
  const categories = sets.map((get) => (year: number, id: string) => get(year).has(id));
  const unions = new Map<number, ReadonlySet<string>>();
  /** @returns 年度内の全対象区分に載る科目番号の和集合 */
  function union(year: number) {
    if (sets.length === 1) return sets[0](year);
    const cached = unions.get(year);
    if (cached) return cached;
    const key = rule!.categories!;
    let byYear = categoryUnions.get(key);
    if (!byYear) categoryUnions.set(key, (byYear = new Map()));
    const previous = byYear.get(year);
    const sources = sets.map((get) => get(year));
    // 同じ要件でも区分マスターが切り替われば科目の集合は異なる。
    if (
      previous &&
      sources.length === previous.sources.length &&
      sources.every((set, i) => set === previous.sources[i])
    ) {
      unions.set(year, previous.ids);
      return previous.ids;
    }
    const ids = new Set<string>();
    for (const source of sources) for (const id of source) ids.add(id);
    byYear.set(year, { sources, ids });
    unions.set(year, ids);
    return ids;
  }
  const hasOtherCriteria = !!names.size || !!prefix;
  const empty = !hasOtherCriteria && !sets.length;
  const isAlwaysFalse = empty && mode === "exclude";
  const constant: Matcher | undefined = isAlwaysFalse
    ? () => false
    : empty && !allowed
      ? () => true
      : undefined;
  const matchers = new Map<number, Matcher>();
  /** @param year 開講年度
   * @returns 科目番号と正規化名で判定する年度別関数 */
  function matcherForYear(year: number): Matcher {
    if (constant) return constant;
    const cached = matchers.get(year);
    if (cached) return cached;
    const ids = sets.length ? union(year) : undefined;
    const match: Matcher = (id, name) =>
      (!allowed || allowed(id)) &&
      (empty ||
        (names.size > 0 && (names.has(name) || names.has(id))) ||
        !!prefix?.(id) ||
        !!ids?.has(id));
    matchers.set(year, match);
    return match;
  }
  const matchesId = constant
    ? () => !isAlwaysFalse
    : (course: Pick<Candidate, "year" | "courseName">, id: string) =>
        matcherForYear(course.year)(id, names.size ? normalizeName(course.courseName, cache) : "");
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
    hasOtherCriteria,
    isAlwaysFalse,
    matcherForYear,
    categoryIdsForYear: !hasOtherCriteria && sets.length ? union : undefined,
  };
}

/**
 * @param rule 番号制限を含む条件
 * @returns 有効な接頭辞がなければ全番号を許可する判定関数
 */
function allowedIds(rule?: IncludeRules) {
  return compilePrefixes(normalizedPrefixes(rule?.allowedPrefixes)) ?? (() => true);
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
    routes: routes.map((rule) => {
      const included = compileRule(
        required ? { ...rule, courseNames: [] } : rule,
        master,
        "include",
        cache,
      );
      return {
        rule,
        included,
        limits: categoryLimits(rule?.maxCoursesPerCategory, included, excluded),
      };
    }),
    named: (required ? namedCourses(group) : []).map(({ alternatives, expectedCredits }) => {
      let placeholder: ReturnType<typeof unregisteredCourse> | undefined;
      const matchesName: Matcher = (id, name) =>
        allowed(id) && (alternatives.includes(id) || alternatives.includes(name));
      return {
        alternatives,
        expectedCredits,
        matchesName,
        /** @returns 未履修の場合だけ最新年度の候補を検索した表示用科目 */
        get placeholder() {
          return (placeholder ??= unregisteredCourse(
            alternatives,
            expectedCredits,
            latest,
            preferred,
            allowed,
            excluded,
          ));
        },
        matchesId: (course: Candidate, id: string) =>
          matchesName(id, normalizeName(course.courseName, cache)),
      };
    }),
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
  for (const entry of named) {
    const { expectedCredits: expected, matchesId } = entry;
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
    matches.push(prior ?? entry.placeholder);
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
  const categoryCache = new WeakMap<Candidate, (number | undefined)[]>();
  /**
   * @param c 履修候補
   * @returns 同じ番号で条件を満たす区分の位置。区分外の一致は枠を消費しない
   */
  function categoriesFor(c: Candidate) {
    const cached = categoryCache.get(c);
    if (cached) return cached;
    const indices: (number | undefined)[] = [];
    if (!c.possibleIds) {
      if (included.matchesId(c, c.courseId) && !excluded.matchesId(c, c.courseId)) {
        for (let i = 0; i < included.categories.length; i++)
          if (included.categories[i](c.year, c.courseId)) indices.push(i);
        if (!indices.length && included.hasOtherCriteria) indices.push(undefined);
      }
    } else {
      const accepts = (id: string) => included.matchesId(c, id) && !excluded.matchesId(c, id);
      for (let i = 0; i < included.categories.length; i++) {
        if (matchesIds(c, (id) => included.categories[i](c.year, id) && accepts(id)))
          indices.push(i);
      }
      if (
        included.hasOtherCriteria &&
        (!indices.length || c.needsReview) &&
        matchesIds(
          c,
          (id) => accepts(id) && !included.categories.some((contains) => contains(c.year, id)),
        )
      )
        indices.push(undefined);
    }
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
  let best: Choice = { sum: 0 };
  if (limits) best = selectLimited(positive, target, fits, limits, fixed);
  else {
    const states = [best];
    const seen = new Set([0]);
    let satisfied = isCreditSatisfied(0, target);
    search: for (const course of positive) {
      const len = states.length;
      for (let i = 0; i < len; i++) {
        const prev = states[i];
        const next = prev.sum + course.credits;
        if ((satisfied && next >= best.sum) || !fits(next)) continue;
        const rounded = roundCredits(next);
        if (seen.has(rounded)) continue;
        seen.add(rounded);
        const result = { sum: next, course, prev };
        if (isCreditSatisfied(next, target)) {
          best = result;
          if (isCreditSatisfied(target, next)) break search;
          satisfied = true;
        } else {
          states.push(result);
          if (!satisfied && next > best.sum) best = result;
        }
      }
    }
  }
  const selected: Candidate[] = [];
  for (let node: Choice | undefined = best; node?.course; node = node.prev)
    selected.push(node.course);
  return selected.reverse();
}

type Choice = { sum: number; course?: Candidate; prev?: Choice };
type Remaining = number | number[];

/**
 * @param courses 正の単位を持つ候補
 * @param target 目標単位
 * @param fits 上限の判定
 * @param limits 区分別の枠
 * @param fixed 算入済みの科目
 * @returns 各区分の上限を守った最適な配分の末尾
 */
function selectLimited(
  courses: Candidate[],
  target: number,
  fits: (sum: number) => boolean,
  limits: NonNullable<ReturnType<typeof categoryLimits>>,
  fixed: Candidate[],
): Choice {
  const base = limits.remaining[0] + 1;
  const size = base ** limits.remaining.length;
  const packed = Number.isSafeInteger(base) && size <= 0x40000000;
  const weights = packed ? limits.remaining.map((_, i) => base ** i) : [];
  const initial = packed ? size - 1 : limits.remaining;
  /** @returns 指定区分を消費した残り枠。空きがなければ未定義 */
  function consume(rest: Remaining, index: number | undefined) {
    if (index === undefined) return rest;
    if (typeof rest === "number") {
      const weight = weights[index];
      return Math.floor(rest / weight) % base ? rest - weight : undefined;
    }
    return rest[index] ? rest.with(index, rest[index] - 1) : undefined;
  }
  const key = (rest: Remaining) => (typeof rest === "number" ? rest : rest.join(","));
  let assignments = new Map<number | string, Remaining>([[key(initial), initial]]);
  for (const course of fixed) {
    const next = new Map<number | string, Remaining>();
    for (const rest of assignments.values())
      for (const index of limits.categoriesFor(course)) {
        const remaining = consume(rest, index);
        if (remaining !== undefined) next.set(key(remaining), remaining);
      }
    assignments = next;
  }
  const states: (Choice & { remaining: Remaining })[] = [];
  for (const remaining of assignments.values()) states.push({ sum: 0, remaining });
  const seen = new Map<number, Set<number | string>>();
  let best: Choice = { sum: 0 };
  let satisfied = isCreditSatisfied(0, target);
  for (const course of courses) {
    const categories = limits.categoriesFor(course);
    const len = states.length;
    for (let i = 0; i < len; i++) {
      const prev = states[i];
      const sum = prev.sum + course.credits;
      if ((satisfied && sum >= best.sum) || !fits(sum)) continue;
      const rounded = roundCredits(sum);
      let visited = seen.get(rounded);
      if (!visited) seen.set(rounded, (visited = new Set()));
      for (const index of categories) {
        const remaining = consume(prev.remaining, index);
        if (remaining === undefined) continue;
        const id = key(remaining);
        if (visited.has(id)) continue;
        visited.add(id);
        const result = { sum, course, prev, remaining };
        if (isCreditSatisfied(sum, target)) {
          best = result;
          if (isCreditSatisfied(target, sum)) return best;
          satisfied = true;
          break;
        }
        states.push(result);
        if (!satisfied && sum > best.sum) best = result;
      }
    }
  }
  return best;
}
