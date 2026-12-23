import type {
  Course,
  CourseCatalog,
  GraduationRequirements,
  GroupStatus,
  IncludeRules,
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
  categoryLimits,
  compileRule,
  matchesIds,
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

type RequiredAllocation = {
  status: GroupStatus;
  named: ReturnType<typeof namedRequirements>;
  selected: Candidate[];
  route?: IncludeRules;
};

/** @returns 必修の指定科目と、互いに混ぜられない履修方法のうち最も充足したもの */
function required(
  group: RequirementGroup,
  ctx: Context,
  previous?: RequiredAllocation,
): RequiredAllocation {
  const excluded = compileRule(group.excludeRules, ctx.master, "exclude");
  const named = namedRequirements(group, ctx, excluded.matchesId, previous);
  const requiredCredits = group.requiredCredits ?? named.reduce((sum, c) => sum + c.credits, 0);
  const fixed = previous?.selected.filter((c) => c.isPassed) ?? [];
  const pendingBefore = previous?.selected.filter((c) => c.isInProgress) ?? [];
  const target = Math.max(0, requiredCredits - totals([...named, ...fixed]).earnedCredits);
  let best: Candidate[] = [];
  let route = previous?.route;
  for (const rule of [group.includeRules, ...(group.alternativeRules ?? [])]) {
    if (!rule?.categories?.length && !rule?.prefixes?.length) continue;
    if (fixed.length && rule !== previous?.route) continue;
    const included = compileRule({ ...rule, courseNames: [] }, ctx.master, "include");
    const limits = categoryLimits(rule.maxCoursesPerCategory, included, excluded);
    for (const c of fixed) limits?.reserve(c);
    const candidates = ctx.records.filter((c) => {
      if (ctx.used.has(c.id)) return false;
      if (limits) return !!previous || limits.reserve(c);
      return matchesIds(c, (id) => included.matchesId(c, id) && !excluded.matchesId(c, id));
    });
    if (rule === previous?.route) candidates.push(...pendingBefore);
    const reviewLimits = previous && limits;
    const passed = selectCredits(
      candidates.filter((c) => c.isPassed),
      target,
      target,
      reviewLimits,
    );
    const pending = selectCredits(
      candidates.filter((c) => c.isInProgress),
      target - totals(passed).earnedCredits,
      target - totals(passed).earnedCredits,
      reviewLimits,
    );
    const option = [...passed, ...pending];
    const a = totals(option),
      b = totals(best);
    if (
      a.earnedCredits > b.earnedCredits ||
      (a.earnedCredits === b.earnedCredits && a.inProgressCredits > b.inProgressCredits)
    ) {
      best = option;
      route = rule;
    }
  }
  for (const c of pendingBefore) ctx.used.delete(c.id);
  for (const c of best) ctx.used.add(c.id);
  const selected = [...fixed, ...best];
  const matchedCourses = [...named, ...selected];
  const credits = totals(matchedCourses);
  const status = {
    groupId: group.id,
    requiredCredits,
    namedInProgressCredits: totals(named).inProgressCredits,
    matchedCourses,
    ...credits,
    isSatisfied: named.every((c) => c.isPassed) && credits.earnedCredits >= requiredCredits,
  };
  return { status, named, selected, route };
}

/** @returns 確定分と仮算入分で上限を共有する選択科目の算入枠 */
function electiveSlots(
  subs: RequirementSubcategory[],
  ctx: Context,
  results: Map<RequirementGroup, GroupStatus>,
) {
  return subs.flatMap((sub) => {
    if (sub.type === "required") return [];
    const budget = { remaining: sub.maxCredits ?? Infinity, needed: sub.minCredits };
    return sub.groups.map((group) => {
      const included = compileRule(group.includeRules, ctx.master, "include");
      const excluded = compileRule(group.excludeRules, ctx.master, "exclude");
      const limits = categoryLimits(group.includeRules?.maxCoursesPerCategory, included, excluded);
      const accepts = (c: Candidate) =>
        !ctx.used.has(c.id) &&
        (limits
          ? limits.categoriesFor(c).length > 0
          : matchesIds(c, (id) => included.matchesId(c, id) && !excluded.matchesId(c, id)));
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
      return { budget, accepts, status, limits };
    });
  });
}

/** @returns 算入可能な科目数と、各科目を算入できる枠の数で並べた選択科目の候補 */
function electivePools(slots: ReturnType<typeof electiveSlots>, records: Candidate[]) {
  const choices = new Map<string, number>();
  const pools = slots.map(({ accepts, budget, status, limits }) => {
    const candidates = records.filter(accepts);
    for (const c of candidates) choices.set(c.id, (choices.get(c.id) ?? 0) + 1);
    return { candidates, budget, status, limits };
  });
  // 条件の狭いグループから埋め、複数の区分に入る科目は後に残す。
  pools.sort((a, b) => a.candidates.length - b.candidates.length);
  for (const pool of pools)
    pool.candidates.sort((a, b) => (choices.get(a.id) ?? 0) - (choices.get(b.id) ?? 0));
  return pools;
}

/**
 * @param pools 下限と余剰の順で割り当てる選択科目の候補
 * @param used 全区分で算入済みの履修記録ID
 * @param phase 修得済み科目（仮算入を含む）と履修中科目のどちらを割り当てるか
 */
function allocateElectives(
  pools: ReturnType<typeof electivePools>,
  used: Set<string>,
  phase: "earned" | "pending",
) {
  const passes = phase === "pending" ? ["pending"] : ["group", "subcategory", "extra"];
  for (const pass of passes) {
    for (const { status, budget, candidates, limits } of pools) {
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
        (c) => !used.has(c.id) && (pass === "pending" ? c.isInProgress : c.isPassed),
      );
      for (const c of selectCredits(available, target, limit, limits)) {
        used.add(c.id);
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

/** @returns 算入済みの科目に基づく区分別の集計と全体の充足状況 */
function summarizeRequirements(
  requirements: GraduationRequirements,
  results: Map<RequirementGroup, GroupStatus>,
) {
  const categoryStatuses = requirements.categories.map((category) => {
    const subcategoryStatuses = category.subcategories.map((s) => summarize(s, results));
    const requiredCredits = subcategoryStatuses.reduce((n, s) => n + s.requiredCredits, 0);
    const maxCredits = subcategoryStatuses.reduce(
      (n, s) =>
        n + (s.subcategoryType === "required" ? s.requiredCredits : (s.maxCredits ?? Infinity)),
      0,
    );
    return {
      categoryId: category.id,
      categoryName: category.name,
      subcategoryStatuses,
      earnedCredits: subcategoryStatuses.reduce((n, s) => n + s.earnedCredits, 0),
      inProgressCredits: subcategoryStatuses.reduce((n, s) => n + s.inProgressCredits, 0),
      requiredCredits,
      maxCredits:
        Number.isFinite(maxCredits) && maxCredits > requiredCredits ? maxCredits : undefined,
      isSatisfied: subcategoryStatuses.every((s) => s.isSatisfied),
    };
  });
  const totalEarnedCredits = categoryStatuses.reduce((n, c) => n + c.earnedCredits, 0);
  return {
    totalEarnedCredits,
    totalInProgressCredits: categoryStatuses.reduce((n, c) => n + c.inProgressCredits, 0),
    isSatisfied:
      totalEarnedCredits >= requirements.totalCredits &&
      categoryStatuses.every((c) => c.isSatisfied),
    categoryStatuses,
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
  const ctx = {
    records: candidatesFor(records, catalog),
    used,
    catalog: catalog[Math.max(...Object.keys(catalog).map(Number))] ?? [],
    master,
    preferred: requirements.prefixes,
  };
  const subs = requirements.categories.flatMap((c) => c.subcategories);
  const results = new Map<RequirementGroup, GroupStatus>();
  const mandatory = new Map<RequirementGroup, RequiredAllocation>();
  for (const sub of subs) {
    if (sub.type !== "required") continue;
    for (const group of sub.groups) {
      const allocation = required(group, ctx);
      mandatory.set(group, allocation);
      results.set(group, allocation.status);
    }
  }
  const slots = electiveSlots(subs, ctx, results);
  const pools = electivePools(slots, ctx.records);
  allocateElectives(pools, used, "earned");

  // 仮算入の候補を先に混ぜると、他区分で確定できる科目や上限内の組合せが変わる。
  const review = ctx.records
    .filter((c) => !used.has(c.id) && c.isPassed && (c.possibleIds?.length ?? 0) > 1)
    .map((c) => ({ ...c, needsReview: true }));
  let confirmed: boolean | undefined;
  if (review.length) {
    confirmed = summarizeRequirements(requirements, results).isSatisfied;
    for (const [group, prior] of mandatory) {
      if (prior.status.isSatisfied) continue;
      results.set(group, required(group, { ...ctx, records: review }, prior).status);
    }
    allocateElectives(electivePools(slots, review), used, "earned");
  }
  allocateElectives(pools, used, "pending");
  const { isSatisfied, ...summary } = summarizeRequirements(requirements, results);
  return {
    requirementsId: requirements.id,
    totalRequiredCredits: requirements.totalCredits,
    ...summary,
    isGraduationEligible: confirmed ?? isSatisfied,
    ...(isSatisfied && confirmed === false && { isProvisionallyEligible: true }),
    unmatchedCourses: records.filter((c) => !used.has(c.id)),
    calculatedAt: new Date().toISOString(),
  };
}
