import type {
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
import { creditShortageAmount, isCreditSatisfied } from "../requirements/credits";
import {
  type Candidate,
  candidatesFor,
  compareRecords,
  normalizeName,
  compileGroup,
  latestYear,
  matchesIds,
  normalizedPrefixes,
  namedRequirements,
  selectCredits,
  uniqueRecords,
} from "./rules";

type Compiled = ReturnType<typeof compileGroup>;
type Context = {
  records: Candidate[];
  used: Set<string>;
  compiled: Map<RequirementGroup, Compiled>;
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

/**
 * @param group 必修科目群
 * @param ctx 今回の判定対象と照合条件
 * @param previous 仮算入前の配分
 * @returns 必修の指定科目と、互いに混ぜられない履修方法のうち最も充足したもの */
function required(
  group: RequirementGroup,
  ctx: Context,
  previous?: RequiredAllocation,
): RequiredAllocation {
  const compiled = ctx.compiled.get(group)!;
  const { excluded, routes } = compiled;
  const named = namedRequirements(group, ctx, compiled, previous);
  const namedTotals = totals(named);
  const requiredCredits = group.requiredCredits ?? named.reduce((sum, c) => sum + c.credits, 0);
  const fixed = previous?.selected.filter((c) => c.isPassed) ?? [];
  const pendingBefore = previous?.selected.filter((c) => c.isInProgress) ?? [];
  const allocated = namedTotals.earnedCredits + totals(fixed).earnedCredits;
  const target = creditShortageAmount(allocated, requiredCredits);
  let best: Candidate[] = [];
  let bestEarned = 0,
    bestPending = 0;
  let route = previous?.route;
  for (const { rule, included, limits } of routes) {
    if (!target) break;
    if (!rule || (fixed.length && rule !== previous?.route)) continue;
    const completed: Candidate[] = [];
    const ongoing: Candidate[] = [];
    for (const c of ctx.records) {
      if (ctx.used.has(c.id) || (!c.isPassed && !c.isInProgress)) continue;
      if (
        !(limits
          ? limits.categoriesFor(c).length
          : matchesIds(c, (id) => included.matchesId(c, id) && !excluded.matchesId(c, id)))
      )
        continue;
      if (c.isPassed) completed.push(c);
      if (c.isInProgress) ongoing.push(c);
    }
    if (rule === previous?.route) ongoing.push(...pendingBefore);
    const passed = !completed.length
      ? []
      : selectCredits(
          completed,
          target,
          (sum) => isCreditSatisfied(requiredCredits, allocated + sum),
          limits,
          fixed,
        );
    const earned = totals(passed).earnedCredits;
    const needed = creditShortageAmount(allocated + earned, requiredCredits);
    const pending =
      needed && ongoing.length
        ? selectCredits(
            ongoing,
            needed,
            (sum) => isCreditSatisfied(requiredCredits, allocated + earned + sum),
            limits,
            [...fixed, ...passed],
          )
        : [];
    const inProgress = totals(pending).inProgressCredits;
    if (earned > bestEarned || (earned === bestEarned && inProgress > bestPending)) {
      best = [...passed, ...pending];
      bestEarned = earned;
      bestPending = inProgress;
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
    namedInProgressCredits: namedTotals.inProgressCredits,
    matchedCourses,
    ...credits,
    isSatisfied:
      named.every((c) => c.isPassed) && isCreditSatisfied(credits.earnedCredits, requiredCredits),
  };
  return { status, named, selected, route };
}

/**
 * @param subs 判定対象の区分
 * @param ctx 今回の判定対象と照合条件
 * @param results 科目群ごとの配分結果
 * @returns 確定分と仮算入分で上限を共有する選択科目の算入枠 */
function electiveSlots(
  subs: RequirementSubcategory[],
  ctx: Context,
  results: Map<RequirementGroup, GroupStatus>,
) {
  return subs.flatMap((sub) => {
    if (sub.type === "required") return [];
    const budget = { maximum: sub.maxCredits ?? Infinity, minimum: sub.minCredits, allocated: 0 };
    return sub.groups.map((group) => {
      const { routes, excluded } = ctx.compiled.get(group)!;
      const [{ included, limits }] = routes;
      const accepts = (c: Candidate) =>
        !ctx.used.has(c.id) &&
        (limits
          ? limits.categoriesFor(c).length > 0
          : matchesIds(c, (id) => included.matchesId(c, id) && !excluded.matchesId(c, id)));
      const status: GroupStatus & { matchedCourses: Candidate[] } = {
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

  for (const pool of pools)
    pool.candidates.sort((a, b) => (choices.get(a.id) ?? 0) - (choices.get(b.id) ?? 0));
  return { pools, choices };
}

/**
 * @param slots 上限と下限を共有する算入枠
 * @param records 今回の配分対象
 * @param used 全区分で算入済みの履修記録ID
 * @param phase 修得済みまたは履修中
 * @returns 配分結果を各算入枠に反映する
 */
function allocateElectives(
  slots: ReturnType<typeof electiveSlots>,
  records: Candidate[],
  used: Set<string>,
  phase: "earned" | "pending",
) {
  const eligible = records.filter((c) => (phase === "earned" ? c.isPassed : c.isInProgress));
  if (!eligible.length) return;
  distribute(electivePools(slots, eligible).pools, used, phase);
}

/** @param pools 算入枠ごとに優先順を確定した候補
 * @param used 算入済みの記録
 * @param phase 修得済みまたは履修中
 * @returns 各枠の下限、区分の下限、残りの順で配分を反映する */
function distribute(
  pools: ReturnType<typeof electivePools>["pools"],
  used: Set<string>,
  phase: "earned" | "pending",
) {
  pools.sort((a, b) => a.candidates.length - b.candidates.length);
  for (const pass of ["group", "subcategory", "extra"]) {
    for (const { status, budget, candidates, limits } of pools) {
      const allocated = status.earnedCredits + status.inProgressCredits;
      const limit = Math.min(
        budget.maximum - budget.allocated,
        (status.maxCredits ?? Infinity) - allocated,
      );
      const target =
        pass === "group"
          ? creditShortageAmount(allocated, status.requiredCredits)
          : pass === "subcategory"
            ? creditShortageAmount(budget.allocated, budget.minimum)
            : limit;
      if (target <= 0 || limit <= 0) continue;
      const available = candidates.filter((c) => !used.has(c.id));
      const fits = (sum: number) =>
        isCreditSatisfied(budget.maximum, budget.allocated + sum) &&
        isCreditSatisfied(status.maxCredits ?? Infinity, allocated + sum);
      for (const c of selectCredits(
        available,
        Math.min(target, limit),
        fits,
        limits,
        status.matchedCourses,
      )) {
        used.add(c.id);
        status.matchedCourses.push(c);
        budget.allocated += c.credits;
        if (phase === "pending") status.inProgressCredits += c.credits;
        else status.earnedCredits += c.credits;
      }
      status.isSatisfied = isCreditSatisfied(status.earnedCredits, status.requiredCredits);
    }
  }
}

/**
 * @param sub 集計対象の区分
 * @param results 科目群の配分結果
 * @returns グループごとの下限と区分全体の必要単位を両方考慮した判定 */
function summarize(
  sub: RequirementSubcategory,
  results: Map<RequirementGroup, GroupStatus>,
  simulation: boolean,
): SubcategoryStatus {
  const groupStatuses = sub.groups.map((g) => {
    const status = results.get(g);
    if (!status) throw new Error("判定結果のないグループです");
    return status;
  });
  let matchedCourses = simulation ? undefined : groupStatuses.flatMap((g) => g.matchedCourses);
  const requiredCredits =
    sub.type === "required"
      ? groupStatuses.reduce((sum, g) => sum + g.requiredCredits, 0)
      : sub.minCredits;
  const credits = matchedCourses
    ? totals(matchedCourses)
    : { earnedCredits: 0, inProgressCredits: 0 };
  if (!matchedCourses)
    for (const group of groupStatuses)
      for (const c of group.matchedCourses) {
        if (c.isPassed) credits.earnedCredits += c.credits;
        else if (c.isInProgress) credits.inProgressCredits += c.credits;
      }
  return {
    subcategoryId: sub.id,
    subcategoryType: sub.type,
    groupStatuses,
    /** @returns 全科目の一覧は推薦の比較には不要なので参照時にまとめる */
    get matchedCourses() {
      return (matchedCourses ??= groupStatuses.flatMap((g) => g.matchedCourses));
    },
    requiredCredits,
    ...credits,
    maxCredits: sub.type === "required" ? undefined : sub.maxCredits,
    isSatisfied:
      isCreditSatisfied(credits.earnedCredits, requiredCredits) &&
      groupStatuses.every((g) => g.isSatisfied),
  };
}

/**
 * @param requirements 卒業要件
 * @param results 科目群の配分結果
 * @returns 算入済みの科目に基づく区分別の集計と全体の充足状況 */
function summarizeRequirements(
  requirements: GraduationRequirements,
  results: Map<RequirementGroup, GroupStatus>,
  simulation = false,
) {
  const categoryStatuses = requirements.categories.map((category) => {
    const subcategoryStatuses = category.subcategories.map((s) =>
      summarize(s, results, simulation),
    );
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
      isCreditSatisfied(totalEarnedCredits, requirements.totalCredits) &&
      categoryStatuses.every((c) => c.isSatisfied),
    categoryStatuses,
  };
}

/** @param records 優先順の候補
 * @param record 末尾から追加される科目
 * @param count 算入可能な枠数
 * @param choices 既存の候補の枠数
 * @returns 同順位の既存科目を優先する挿入後の配列 */
function insertRecord(
  records: Candidate[],
  record: Candidate,
  count = 0,
  choices?: Map<string, number>,
) {
  let i = 0;
  for (; i < records.length; i++) {
    const c = records[i];
    const order = (choices?.get(c.id) ?? 0) - count || compareRecords(c, record);
    if (order > 0) break;
  }
  return records.toSpliced(i, 0, record);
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
  return createRequirementCalculator(requirements, catalog, master).evaluate(courses);
}

/** @param prior 追加前に算入された履修記録のID
 * @param used 再判定で算入された履修記録のID
 * @returns 追加前の記録がすべて引き続き算入されているか */
function preservesAssignments(prior: ReadonlySet<string>, used: ReadonlySet<string>): boolean {
  for (const id of prior) if (!used.has(id)) return false;
  return true;
}

/**
 * @param requirements 卒業要件
 * @param catalog 年度別の科目一覧
 * @param master 年度別の科目区分
 * @returns 配分状態を毎回作り直す判定関数と、推薦にも使える照合条件
 */
export function createRequirementCalculator(
  requirements: GraduationRequirements,
  catalog: CourseCatalog,
  master: CourseTypeMaster,
) {
  const year = latestYear(catalog);
  const latest = { year: year ?? 0, courses: year === undefined ? [] : catalog[year] };
  const subs = requirements.categories.flatMap((c) => c.subcategories);
  const cache = new Map<string, string>();
  const preferred = normalizedPrefixes(requirements.prefixes);
  const compiled = new Map<RequirementGroup, Compiled>();
  for (const sub of subs)
    for (const group of sub.groups)
      compiled.set(
        group,
        compileGroup(group, sub.type === "required", master, cache, latest, preferred),
      );

  /**
   * @param courses 今回の履修記録
   * @returns 卒業判定と各科目の配分
   */
  function calculate(courses: UserCourseRecord[], capture = false) {
    const records = uniqueRecords(courses);
    const used = new Set<string>();
    const ctx = {
      records: candidatesFor(records, catalog, cache),
      used,
      compiled,
    };
    const results = new Map<RequirementGroup, GroupStatus>();
    const mandatory = new Map<RequirementGroup, RequiredAllocation>();
    const checkpoints: Set<string>[] = [];
    for (const sub of subs) {
      if (sub.type !== "required") continue;
      for (const group of sub.groups) {
        const allocation = required(group, ctx);
        if (capture) checkpoints.push(new Set(used));
        mandatory.set(group, allocation);
        results.set(group, allocation.status);
      }
    }
    const slots = electiveSlots(subs, ctx, results);
    const prepared = electivePools(
      slots,
      ctx.records.filter((c) => c.isPassed),
    );
    distribute(capture ? [...prepared.pools] : prepared.pools, used, "earned");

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
      allocateElectives(slots, review, used, "earned");
    }
    allocateElectives(slots, ctx.records, used, "pending");
    const status = finish(results, () => records.filter((c) => !used.has(c.id)), confirmed, false);
    return { status, records, results, ctx, mandatory, checkpoints, prepared, slots, review };
  }

  /** @returns 判定と科目配分。推薦時は未算入一覧を参照時に作る */
  function finish(
    results: Map<RequirementGroup, GroupStatus>,
    unmatched: () => UserCourseRecord[],
    confirmed?: boolean,
    simulation = true,
  ) {
    const { isSatisfied, ...summary } = summarizeRequirements(requirements, results, simulation);
    let unused = simulation ? undefined : unmatched();
    return {
      requirementsId: requirements.id,
      totalRequiredCredits: requirements.totalCredits,
      ...summary,
      isGraduationEligible: confirmed ?? isSatisfied,
      ...(isSatisfied && confirmed === false && { isProvisionallyEligible: true }),
      /** @returns 算入先のなかった履修記録 */
      get unmatchedCourses() {
        return (unused ??= unmatched());
      },
      calculatedAt: new Date().toISOString(),
    };
  }
  /** @param courses 今回の履修記録
   * @returns 通常の卒業判定 */
  function evaluate(courses: UserCourseRecord[]): RequirementStatus {
    return calculate(courses).status;
  }

  /** @param projected 履修中を修得済みとした固定の履修記録
   * @returns 基準判定と、候補一件を追加した場合の判定関数 */
  function createSimulationEvaluator(projected: UserCourseRecord[]) {
    const {
      status: baseline,
      records,
      results,
      ctx,
      mandatory,
      checkpoints,
      prepared,
      slots,
      review,
    } = calculate(projected, true);
    const groups = [...mandatory.keys()];
    const ids = new Set(projected.map((c) => c.id));
    const keys = new Set(projected.map((c) => c.courseId || `row:${c.id}`));
    const recognized = new Set(
      projected
        .filter((c) => !c.courseId && c.grade === "認")
        .map((c) => normalizeName(c.courseName, cache)),
    );
    const ambiguous = ctx.records.filter((c) => c.isPassed && (c.possibleIds?.length ?? 0) > 1);
    const fallback =
      review.length > 0 || projected.some((c) => c.isInProgress) || ids.size !== projected.length;
    /** @param record 追加する一科目
     * @returns 既存の配分を再利用した卒業判定 */
    function simulate(record: UserCourseRecord): RequirementStatus {
      const full = () => evaluate([...projected, record]);
      if (
        fallback ||
        !record.courseId ||
        !record.isPassed ||
        record.isInProgress ||
        ids.has(record.id) ||
        keys.has(record.courseId) ||
        recognized.has(normalizeName(record.courseName, cache))
      )
        return full();
      const start = groups.findIndex((group) => {
        const { named, routes, excluded } = compiled.get(group)!;
        return (
          !excluded.matches(record) &&
          (named.some(
            (n) =>
              (n.expectedCredits === undefined || record.credits === n.expectedCredits) &&
              n.matchesId(record, record.courseId),
          ) ||
            routes.some((r) => r.included.matches(record)))
        );
      });
      const next = new Map(results);
      const used = new Set(
        start === 0 ? undefined : checkpoints[start < 0 ? groups.length - 1 : start - 1],
      );
      const context = { compiled, used, records: ctx.records };
      let changed = false;
      if (start >= 0) {
        context.records = insertRecord(ctx.records, record);
        for (let i = start; i < groups.length; i++) {
          const group = groups[i];
          next.set(group, required(group, context).status);
          const prior = checkpoints[i];
          const preserved = preservesAssignments(prior, used);
          if (used.size === prior.size + 1 && used.has(record.id) && preserved) {
            return finish(next, () => baseline.unmatchedCourses);
          }
          changed = !preserved || prior.size !== used.size;
        }
      }
      const unmatched = () => insertRecord(records, record).filter((c) => !used.has(c.id));
      if (changed) {
        allocateElectives(electiveSlots(subs, context, next), context.records, used, "earned");
      } else {
        const matches = slots.map((slot) => slot.accepts(record));
        let count = 0;
        for (const match of matches) if (match) count++;
        if (!count) {
          if (start >= 0)
            return finish(next, () => insertRecord(baseline.unmatchedCourses, record));
          return {
            ...baseline,
            get unmatchedCourses() {
              return insertRecord(baseline.unmatchedCourses, record);
            },
          };
        }
        const pools = electiveSlots(subs, context, next).map((slot, i) => {
          const prior = prepared.pools[i].candidates;
          return {
            ...slot,
            candidates: matches[i] ? insertRecord(prior, record, count, prepared.choices) : prior,
          };
        });
        distribute(pools, used, "earned");
      }
      // 選択枠から押し出された認定科目は、新たに仮算入の対象になり得る。
      if (ambiguous.some((c) => !used.has(c.id))) return full();
      return finish(next, unmatched);
    }
    return { baseline, simulate };
  }
  return { evaluate, createSimulationEvaluator, compiled, year, cache, preferred };
}
