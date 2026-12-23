import type { CategoryStatus, RequirementStatus, SubcategoryStatus } from "~/types";
import { calculateRequirementStatus } from "../calculator/requirements";
import { creditShortage, hasUnmetBreakdown } from "./credits";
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
 * @param sub 必修または選択の判定結果
 * @returns 指定必修と各科目群の下限を考慮した不足単位
 */
function subcategoryShortage(sub: SubcategoryStatus): number {
  let groupShortage = 0;
  for (const group of sub.groupStatuses) {
    let namedShortage = 0;
    if (sub.subcategoryType === "required") {
      for (const course of group.matchedCourses) {
        if (!course.isPassed && !course.isInProgress) namedShortage += course.credits;
      }
    }
    groupShortage += Math.max(creditShortage(group), namedShortage);
  }
  // 下位の不足を埋めた単位は上位の下限にも算入されるため、両方の不足は足さない。
  return Math.max(creditShortage(sub), groupShortage);
}

/**
 * @param category 区分の判定結果
 * @returns 必修と選択の不足を互いの余剰で相殺しない区分の不足単位
 */
function categoryShortage(category: CategoryStatus): number {
  const breakdown = category.subcategoryStatuses.reduce(
    (sum, sub) => sum + subcategoryShortage(sub),
    0,
  );
  return Math.max(creditShortage(category), breakdown);
}

/**
 * @param status 表示対象の履修記録による卒業判定
 * @returns 内訳を含む卒業までの不足単位と、修得済みでの達成・履修中を含めた達成見込みの区別
 */
export function graduationSummary(status: RequirementStatus) {
  const totalShortage = creditShortage({
    requiredCredits: status.totalRequiredCredits,
    earnedCredits: status.totalEarnedCredits,
    inProgressCredits: status.totalInProgressCredits,
  });
  const breakdown = status.categoryStatuses.reduce(
    (sum, category) => sum + categoryShortage(category),
    0,
  );
  const remainingCredits = Math.max(totalShortage, breakdown);
  const eligible = status.isGraduationEligible || !!status.isProvisionallyEligible;
  const projected =
    !eligible &&
    status.totalInProgressCredits > 0 &&
    remainingCredits === 0 &&
    !status.categoryStatuses.some(hasUnmetBreakdown);
  return { remainingCredits, eligible, projected };
}
