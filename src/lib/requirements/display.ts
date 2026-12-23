import type { RequirementStatus } from "~/types";
import { calculateRequirementStatus } from "../calculator/requirements";
import {
  roundCredits,
  meetsGraduationRequirements,
  creditShortage,
  hasUnmetBreakdown,
  requirementShortage,
} from "./credits";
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

const projectedShortages = new WeakMap<RequirementStatus, number>();

/**
 * @param status 表示対象の履修記録による卒業判定
 * @returns 履修中を含めた残り単位
 */
function projectedRemaining(status: RequirementStatus) {
  const known = projectedShortages.get(status);
  if (known !== undefined) return known;
  const { remainingCredits } = graduationShortage(status, true);
  projectedShortages.set(status, remainingCredits);
  return remainingCredits;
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
    requirementShortage(category, includeInProgress),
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
  const projected =
    totalInProgressCredits > 0 ? projectedRemaining(status) : earned.remainingCredits;
  const remainingCredits = Math.min(totalRequiredCredits, projected);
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
  const round = (value: number) => roundCredits(value, scale);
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
  const remainingCredits = projectedRemaining(status);
  const eligible = meetsGraduationRequirements(status);
  const projected =
    !eligible &&
    status.totalInProgressCredits > 0 &&
    remainingCredits === 0 &&
    !status.categoryStatuses.some(hasUnmetBreakdown);
  return {
    remainingCredits: roundCredits(
      remainingCredits,
      Math.max(
        status.totalRequiredCredits,
        status.totalEarnedCredits + status.totalInProgressCredits,
      ),
    ),
    eligible,
    projected,
  };
}
