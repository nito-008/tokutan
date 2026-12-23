import type { CategoryStatus, RequirementStatus, SubcategoryStatus } from "~/types";
import { calculateRequirementStatus } from "../calculator/requirements";
import { type Credits, creditShortage, hasUnmetBreakdown } from "./credits";
import type { RecommendationInput } from "./recommendations.worker";

interface Assessment {
  input: RecommendationInput;
  status: RequirementStatus;
}

/**
 * @param assessment 全履修記録による卒業判定とその入力
 * @param showInProgress 履修中の科目を表示に含めるか
 * @returns 表示と履修候補の両方に使う判定結果と入力
 */
export function displayAssessment(assessment: Assessment, showInProgress: boolean): Assessment {
  if (showInProgress) return assessment;
  const { input } = assessment;
  const records = input.records.filter((record) => !record.isInProgress);
  if (records.length === input.records.length) return assessment;

  // 判定後に行だけを隠すと、指定必修の未履修や重複した履修記録の割り当てを復元できない。
  return {
    input: { ...input, records },
    status: calculateRequirementStatus(input.requirements, records, input.catalog, input.master),
  };
}

/**
 * @param credits 判定済みの区分または科目群
 * @param includeInProgress 履修中の単位を含めるか
 * @returns 下限に対する不足単位
 */
function shortage(credits: Credits, includeInProgress: boolean): number {
  return creditShortage({
    requiredCredits: credits.requiredCredits,
    earnedCredits: credits.earnedCredits,
    inProgressCredits: includeInProgress ? credits.inProgressCredits : 0,
  });
}

/**
 * @param sub 必修または選択の判定結果
 * @param includeInProgress 履修中の単位を含めるか
 * @returns 指定必修と各科目群の下限を考慮した不足単位
 */
function subcategoryShortage(sub: SubcategoryStatus, includeInProgress: boolean): number {
  let groupShortage = 0;
  for (const group of sub.groupStatuses) {
    let namedShortage = 0;
    if (sub.subcategoryType === "required") {
      // 同じ必修群の選択肢まで指定科目に含めると、履修中を除いた不足が過大になる。
      if (!includeInProgress) namedShortage += group.namedInProgressCredits ?? 0;
      for (const course of group.matchedCourses) {
        if (!course.isPassed && !course.isInProgress) namedShortage += course.credits;
      }
    }
    groupShortage += Math.max(shortage(group, includeInProgress), namedShortage);
  }
  // 下位の不足を埋めた単位は上位の下限にも算入されるため、両方の不足は足さない。
  return Math.max(shortage(sub, includeInProgress), groupShortage);
}

/**
 * @param category 区分の判定結果
 * @param includeInProgress 履修中の単位を含めるか
 * @returns 必修と選択の不足を互いの余剰で相殺しない区分の不足単位
 */
function categoryShortage(category: CategoryStatus, includeInProgress: boolean): number {
  const breakdown = category.subcategoryStatuses.reduce(
    (sum, sub) => sum + subcategoryShortage(sub, includeInProgress),
    0,
  );
  return Math.max(shortage(category, includeInProgress), breakdown);
}

/**
 * @param status 表示対象の履修記録による卒業判定
 * @param includeInProgress 履修中の単位を含めるか
 * @returns 同じ科目配分での卒業までの不足単位と区分別の不足単位
 */
function graduationShortage(status: RequirementStatus, includeInProgress: boolean) {
  const totalShortage = creditShortage({
    requiredCredits: status.totalRequiredCredits,
    earnedCredits: status.totalEarnedCredits,
    inProgressCredits: includeInProgress ? status.totalInProgressCredits : 0,
  });
  const categoryShortages = status.categoryStatuses.map((category) =>
    categoryShortage(category, includeInProgress),
  );
  const breakdown = categoryShortages.reduce((sum, value) => sum + value, 0);
  return { remainingCredits: Math.max(totalShortage, breakdown), categoryShortages };
}

/**
 * @param status 表示対象の履修記録による卒業判定
 * @returns 円グラフに使う修得済み・履修中の有効単位、残り、余剰、修得済みの区分別内訳
 */
export function effectiveCredits(status: RequirementStatus) {
  const { totalRequiredCredits, totalEarnedCredits, totalInProgressCredits, categoryStatuses } =
    status;
  const earned = graduationShortage(status, false);
  const projected = totalInProgressCredits > 0 ? graduationShortage(status, true) : earned;
  const remainingCredits = Math.min(totalRequiredCredits, projected.remainingCredits);
  const earnedCredits = Math.min(
    totalEarnedCredits,
    Math.max(0, totalRequiredCredits - earned.remainingCredits),
  );
  const inProgressCredits = Math.min(
    totalInProgressCredits,
    Math.max(0, totalRequiredCredits - remainingCredits - earnedCredits),
  );
  const surplusCredits =
    totalEarnedCredits - earnedCredits + (totalInProgressCredits - inProgressCredits);

  // 区分順に修得分をすべて割り当てると、後の区分で下限を満たした分まで余剰になる。
  let available = earnedCredits;
  const categoryCredits = categoryStatuses.map((category, index) => {
    const minimum = Math.max(0, category.requiredCredits - earned.categoryShortages[index]);
    const credits = Math.min(available, category.earnedCredits, minimum);
    available -= credits;
    return credits;
  });
  for (const [index, category] of categoryStatuses.entries()) {
    const extra = Math.min(available, category.earnedCredits - categoryCredits[index]);
    categoryCredits[index] += extra;
    available -= extra;
  }
  // 合計同士の引き算で失われる精度を超えて表示すると、余剰がない場合も微小な値が残る。
  const scale = Math.max(1, totalRequiredCredits, totalEarnedCredits + totalInProgressCredits);
  const decimals = Math.max(0, Math.floor(-Math.log10(scale * Number.EPSILON)));
  const round = (value: number) => Number(value.toFixed(decimals));
  return {
    earnedCredits: round(earnedCredits),
    inProgressCredits: round(inProgressCredits),
    remainingCredits: round(remainingCredits),
    surplusCredits: round(surplusCredits),
    categoryCredits: categoryCredits.map(round),
  };
}

/**
 * @param status 表示対象の履修記録による卒業判定
 * @returns 内訳を含む卒業までの不足単位と、修得済みでの達成・履修中を含めた達成見込みの区別
 */
export function graduationSummary(status: RequirementStatus) {
  const { remainingCredits } = graduationShortage(status, true);
  const eligible = status.isGraduationEligible || !!status.isProvisionallyEligible;
  const projected =
    !eligible &&
    status.totalInProgressCredits > 0 &&
    remainingCredits === 0 &&
    !status.categoryStatuses.some(hasUnmetBreakdown);
  return { remainingCredits, eligible, projected };
}
