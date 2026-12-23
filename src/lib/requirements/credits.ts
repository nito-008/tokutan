import type { GroupStatus, MatchedCourse, RequirementStatus, SubcategoryStatus } from "~/types";

export type Credits = Pick<
  GroupStatus,
  | "earnedCredits"
  | "inProgressCredits"
  | "namedInProgressCredits"
  | "requiredCredits"
  | "maxCredits"
  | "isSatisfied"
> & {
  subcategoryStatuses?: SubcategoryStatus[];
  groupStatuses?: GroupStatus[];
  matchedCourses?: GroupStatus["matchedCourses"];
};

interface CreditTotal extends Credits {
  label: string;
}

/**
 * @param earnedCredits 修得済みの単位
 * @param requiredCredits 必要な単位
 * @returns 小数第1位までの達成率。必要単位が0なら0%
 */
export function formatCreditPercentage(earnedCredits: number, requiredCredits: number): string {
  if (!requiredCredits) return "0%";
  // 四捨五入では必要単位にわずかに届かない場合も100%になる。
  const percent = (earnedCredits * 100) / requiredCredits;
  return `${Math.floor(percent * 10) / 10}%`;
}

/**
 * @param credits 必要単位・修得済み単位・履修中単位
 * @returns 履修中の科目をすべて修得しても不足する単位数
 */
export function creditShortage({
  requiredCredits,
  earnedCredits,
  inProgressCredits,
}: Pick<Credits, "requiredCredits" | "earnedCredits" | "inProgressCredits">): number {
  return creditShortageAmount(earnedCredits + inProgressCredits, requiredCredits);
}

/**
 * @param value 表示または組合せの識別に使う単位数
 * @param scale 加減算に使った値の大きさ
 * @returns 計算精度を超える端数を除いた単位数
 */
export function roundCredits(value: number, scale = Math.abs(value)) {
  if (Number.isInteger(value) || (scale < 1e12 && Number.isInteger(value * 8))) return value;
  const decimals = Math.max(0, Math.floor(-Math.log10(Math.max(1, scale) * Number.EPSILON)));
  return Number(value.toFixed(decimals));
}

/**
 * @param earned 算入単位数
 * @param required 必要単位数
 * @returns 加算時の丸め誤差を除いた不足単位数
 */
export function creditShortageAmount(earned: number, required: number): number {
  const gap = required - earned;
  return gap > Math.max(1, Math.abs(required), Math.abs(earned)) * Number.EPSILON * 64 ? gap : 0;
}

/**
 * @param earned 算入単位数
 * @param required 必要単位数（上限なしの探索目標は無限大）
 * @returns 丸め誤差を考慮して必要単位に達したか
 */
export function isCreditSatisfied(earned: number, required: number): boolean {
  return (
    earned >= required ||
    (Number.isFinite(required) && creditShortageAmount(earned, required) === 0)
  );
}

/**
 * @param credits 判定済みの区分、必修・選択または科目群
 * @param includeInProgress 履修中の単位を含めるか
 * @returns 指定必修と下位要件の不足を他の要件の余剰で相殺しない不足単位
 */
export function requirementShortage(credits: Credits, includeInProgress = true): number {
  const minimum = creditShortage({
    requiredCredits: credits.requiredCredits,
    earnedCredits: credits.earnedCredits,
    inProgressCredits: includeInProgress ? credits.inProgressCredits : 0,
  });
  const children = credits.subcategoryStatuses ?? credits.groupStatuses;
  let breakdown = 0;
  if (children) {
    for (const child of children) breakdown += requirementShortage(child, includeInProgress);
  } else {
    // 選択肢からは修得済み・履修中だけが算入され、未履修・不合格が残るのは指定必修だけ。
    if (!includeInProgress) breakdown += credits.namedInProgressCredits ?? 0;
    for (const course of credits.matchedCourses ?? []) {
      if (!course.isPassed && !course.isInProgress) breakdown += course.credits;
    }
  }
  // 下位の不足を埋めた単位は上位の下限にも算入されるため、両方の不足は足さない。
  return Math.max(minimum, breakdown);
}

/**
 * @param credits 判定済みの科目群、区分または合計
 * @returns 履修中の単位を加えると必要単位に達するが、指定科目や下位要件に不足が残るか
 */
export function hasUnmetBreakdown(credits: Credits): boolean {
  if (credits.isSatisfied || creditShortage(credits) > 0) return false;
  const children = credits.subcategoryStatuses ?? credits.groupStatuses;
  if (children) {
    return children.some((child) => creditShortage(child) > 0 || hasUnmetBreakdown(child));
  }
  return (
    credits.inProgressCredits === 0 ||
    !!credits.matchedCourses?.some((course) => !course.isPassed && !course.isInProgress)
  );
}

/**
 * @param credits 判定済みの科目群、区分または合計
 * @returns その範囲で仮算入された科目
 */
export function reviewCourses(credits: Credits): MatchedCourse[] {
  // サブカテゴリの matchedCourses は科目群を集計済みなので、両階層は足さない。
  const courses =
    credits.matchedCourses ??
    credits.subcategoryStatuses?.flatMap((subcategory) => subcategory.matchedCourses) ??
    [];
  return courses.filter((course) => course.needsReview);
}

/**
 * @param status 卒業判定結果
 * @returns 認定科目の仮算入を含めて卒業要件を満たすか
 */
export function meetsGraduationRequirements(status: RequirementStatus) {
  return status.isGraduationEligible || !!status.isProvisionallyEligible;
}

/**
 * @param status 卒業判定結果
 * @returns 必修計、選択計、合計の単位数と充足状況
 */
export function creditTotals(status: RequirementStatus): CreditTotal[] {
  const subcategories = status.categoryStatuses.flatMap((category) => category.subcategoryStatuses);
  const required = subcategories.filter(
    (subcategory) => subcategory.subcategoryType === "required",
  );
  const elective = subcategories.filter(
    (subcategory) => subcategory.subcategoryType !== "required",
  );
  const requiredCredits = required.reduce(
    (sum, subcategory) => sum + subcategory.requiredCredits,
    0,
  );
  const earnedRequired = required.reduce((sum, subcategory) => sum + subcategory.earnedCredits, 0);
  const pendingRequired = required.reduce(
    (sum, subcategory) => sum + subcategory.inProgressCredits,
    0,
  );
  // 選択区分ごとの下限を合計しても、卒業に必要な選択単位には届かない。
  const electiveCredits = Math.max(0, status.totalRequiredCredits - requiredCredits);
  const earnedElective = status.totalEarnedCredits - earnedRequired;
  return [
    {
      label: "必修",
      earnedCredits: earnedRequired,
      inProgressCredits: pendingRequired,
      requiredCredits,
      isSatisfied: required.every((subcategory) => subcategory.isSatisfied),
      subcategoryStatuses: required,
    },
    {
      label: "選択",
      earnedCredits: earnedElective,
      inProgressCredits: status.totalInProgressCredits - pendingRequired,
      requiredCredits: electiveCredits,
      isSatisfied:
        isCreditSatisfied(earnedElective, electiveCredits) &&
        elective.every((subcategory) => subcategory.isSatisfied),
      subcategoryStatuses: elective,
    },
    {
      label: "合計",
      earnedCredits: status.totalEarnedCredits,
      inProgressCredits: status.totalInProgressCredits,
      requiredCredits: status.totalRequiredCredits,
      isSatisfied: meetsGraduationRequirements(status),
      subcategoryStatuses: subcategories,
    },
  ];
}
