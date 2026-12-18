import type {
  Course,
  CourseCatalog,
  GraduationRequirements,
  GroupStatus,
  MatchedCourse,
  RequirementGroup,
  RequirementStatus,
  RequirementSubcategory,
  SubcategoryStatus,
  UserCourseRecord,
} from "~/types";
import type { CourseTypeMaster } from "../db/courseTypeMaster";
import {
  type Candidate,
  candidatesFor,
  compileRule,
  namedRequirements,
  selectCredits,
  uniqueRecords,
} from "./rules";

type Context = {
  records: Candidate[];
  used: Set<string>;
  catalog: Course[];
  master: CourseTypeMaster;
  preferred?: string[];
};

/** @returns 修得済み・履修中の単位数。履修中は卒業判定に加算しない。 */
function totals(items: Pick<MatchedCourse, "credits" | "isPassed" | "isInProgress">[]) {
  let earnedCredits = 0,
    inProgressCredits = 0;
  for (const item of items) {
    if (item.isPassed) earnedCredits += item.credits;
    else if (item.isInProgress) inProgressCredits += item.credits;
  }
  return { earnedCredits, inProgressCredits };
}

/** @returns 必修の指定科目と、互いに混ぜられない履修方法のうち最も充足したもの */
function required(group: RequirementGroup, ctx: Context): GroupStatus {
  const excluded = compileRule(group.excludeRules, ctx.master, "exclude");
  const eligible = ctx.records.filter((c) => !excluded.matches(c));
  const named = namedRequirements(group, eligible, ctx.catalog, ctx.used, ctx.preferred);
  const requiredCredits = group.requiredCredits ?? named.reduce((sum, c) => sum + c.credits, 0);
  const target = Math.max(0, requiredCredits - totals(named).earnedCredits);
  let best: UserCourseRecord[] = [];
  for (const rule of [group.includeRules, ...(group.alternativeRules ?? [])]) {
    if (!rule?.categories?.length && !rule?.prefixes?.length) continue;
    const { matches, categories } = compileRule(
      { ...rule, courseNames: [] },
      ctx.master,
      "include",
    );
    const counts = new Map<(typeof categories)[number], number>();
    const candidates = eligible.filter((c) => {
      if (ctx.used.has(c.id) || !matches(c)) return false;
      if (!rule.maxCoursesPerCategory) return true;
      const category = categories.find((contains) =>
        (c.possibleIds ?? [c.courseId]).every((id) => contains(c.year, id)),
      );
      if (!category) return false;
      const count = counts.get(category) ?? 0;
      if (count >= rule.maxCoursesPerCategory) return false;
      counts.set(category, count + 1);
      return true;
    });
    const passed = selectCredits(
      candidates.filter((c) => c.isPassed),
      target,
      target,
    );
    const pending = selectCredits(
      candidates.filter((c) => c.isInProgress),
      target - totals(passed).earnedCredits,
      target - totals(passed).earnedCredits,
    );
    const option = [...passed, ...pending];
    const a = totals(option),
      b = totals(best);
    if (
      a.earnedCredits > b.earnedCredits ||
      (a.earnedCredits === b.earnedCredits && a.inProgressCredits > b.inProgressCredits)
    )
      best = option;
  }
  for (const c of best) ctx.used.add(c.id);
  const matchedCourses = [...named, ...best];
  const credits = totals(matchedCourses);
  return {
    groupId: group.id,
    requiredCredits,
    matchedCourses,
    ...credits,
    isSatisfied: named.every((c) => c.isPassed) && credits.earnedCredits >= requiredCredits,
  };
}

/** @returns 全区分の必修を確保した後、選択の各下限、区分下限、余剰の順に割り当てた結果 */
function allocate(subs: RequirementSubcategory[], ctx: Context) {
  const results = new Map<RequirementGroup, GroupStatus>();
  for (const sub of subs) {
    if (sub.type === "required")
      for (const group of sub.groups) results.set(group, required(group, ctx));
  }
  const choices = new Map<string, number>();
  const pools = subs.flatMap((sub) => {
    if (sub.type === "required") return [];
    const budget = { remaining: sub.maxCredits ?? Infinity, needed: sub.minCredits };
    return sub.groups.map((group) => {
      const included = compileRule(group.includeRules, ctx.master, "include");
      const excluded = compileRule(group.excludeRules, ctx.master, "exclude");
      const candidates = ctx.records.filter(
        (c) => !ctx.used.has(c.id) && included.matches(c) && !excluded.matches(c),
      );
      for (const c of candidates) choices.set(c.id, (choices.get(c.id) ?? 0) + 1);
      const status: GroupStatus = {
        groupId: group.id,
        requiredCredits: group.minCredits ?? 0,
        maxCredits: group.maxCredits,
        earnedCredits: 0,
        inProgressCredits: 0,
        isSatisfied: !group.minCredits,
        matchedCourses: [],
      };
      results.set(group, status);
      return { group, budget, candidates, status };
    });
  });
  // 条件の狭いグループから埋め、複数の区分に入る科目は後に残す。
  pools.sort((a, b) => a.candidates.length - b.candidates.length);
  for (const pool of pools)
    pool.candidates.sort((a, b) => (choices.get(a.id) ?? 0) - (choices.get(b.id) ?? 0));
  for (const pass of ["group", "subcategory", "extra", "pending"] as const) {
    for (const { status, budget, candidates } of pools) {
      const limit = Math.min(
        budget.remaining,
        (status.maxCredits ?? Infinity) - status.earnedCredits,
      );
      const target =
        pass === "group"
          ? status.requiredCredits - status.earnedCredits
          : pass === "subcategory"
            ? budget.needed
            : limit;
      const available = candidates.filter(
        (c) => !ctx.used.has(c.id) && (pass === "pending" ? c.isInProgress : c.isPassed),
      );
      for (const c of selectCredits(available, target, limit)) {
        ctx.used.add(c.id);
        status.matchedCourses.push(c);
        budget.remaining -= c.credits;
        if (pass === "pending") status.inProgressCredits += c.credits;
        else {
          status.earnedCredits += c.credits;
          budget.needed -= c.credits;
        }
      }
      status.isSatisfied = status.earnedCredits >= status.requiredCredits;
    }
  }
  return results;
}

/** @returns グループごとの下限と区分全体の必要単位を両方考慮した判定 */
function summarize(
  sub: RequirementSubcategory,
  results: Map<RequirementGroup, GroupStatus>,
): SubcategoryStatus {
  const groupStatuses = sub.groups.map((g) => {
    const status = results.get(g);
    if (!status) throw new Error("判定結果のないグループです");
    return status;
  });
  const matchedCourses = groupStatuses.flatMap((g) => g.matchedCourses);
  const requiredCredits =
    sub.type === "required"
      ? groupStatuses.reduce((sum, g) => sum + g.requiredCredits, 0)
      : sub.minCredits;
  const credits = totals(matchedCourses);
  return {
    subcategoryId: sub.id,
    subcategoryType: sub.type,
    groupStatuses,
    matchedCourses,
    requiredCredits,
    ...credits,
    maxCredits: sub.type === "required" ? undefined : sub.maxCredits,
    isSatisfied:
      credits.earnedCredits >= requiredCredits && groupStatuses.every((g) => g.isSatisfied),
  };
}

/**
 * 卒業要件の充足状況を判定する。
 * @param requirements 選択中の卒業要件
 * @param courses TWINSの履修記録
 * @param catalog 開講年度別の科目一覧
 * @param master 公式KdBの開講年度別の学群科目区分
 * @returns 全体、区分別の判定と算入しなかった科目
 */
export function calculateRequirementStatus(
  requirements: GraduationRequirements,
  courses: UserCourseRecord[],
  catalog: CourseCatalog,
  master: CourseTypeMaster,
): RequirementStatus {
  const records = uniqueRecords(courses);
  const used = new Set<string>();
  const results = allocate(
    requirements.categories.flatMap((c) => c.subcategories),
    {
      records: candidatesFor(records, catalog),
      used,
      catalog: catalog[Math.max(...Object.keys(catalog).map(Number))] ?? [],
      master,
      preferred: requirements.prefixes,
    },
  );
  const categoryStatuses = requirements.categories.map((category) => {
    const subcategoryStatuses = category.subcategories.map((s) => summarize(s, results));
    return {
      categoryId: category.id,
      categoryName: category.name,
      subcategoryStatuses,
      earnedCredits: subcategoryStatuses.reduce((n, s) => n + s.earnedCredits, 0),
      inProgressCredits: subcategoryStatuses.reduce((n, s) => n + s.inProgressCredits, 0),
      requiredCredits: subcategoryStatuses.reduce((n, s) => n + s.requiredCredits, 0),
      isSatisfied: subcategoryStatuses.every((s) => s.isSatisfied),
    };
  });
  const totalEarnedCredits = categoryStatuses.reduce((n, c) => n + c.earnedCredits, 0);
  return {
    requirementsId: requirements.id,
    totalEarnedCredits,
    totalRequiredCredits: requirements.totalCredits,
    totalInProgressCredits: categoryStatuses.reduce((n, c) => n + c.inProgressCredits, 0),
    isGraduationEligible:
      totalEarnedCredits >= requirements.totalCredits &&
      categoryStatuses.every((c) => c.isSatisfied),
    categoryStatuses,
    unmatchedCourses: records.filter((c) => !used.has(c.id)),
    calculatedAt: new Date().toISOString(),
  };
}
