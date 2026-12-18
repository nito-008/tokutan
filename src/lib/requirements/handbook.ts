import type {
  GraduationRequirements,
  GroupStatus,
  RequirementGroup,
  RequirementStatus,
  SubcategoryStatus,
} from "~/types";
import { getSubcategoryLabel } from "./subcategory";

export type Credits = Pick<
  GroupStatus,
  "earnedCredits" | "inProgressCredits" | "requiredCredits" | "maxCredits" | "isSatisfied"
> & {
  subcategoryStatuses?: SubcategoryStatus[];
  groupStatuses?: GroupStatus[];
  matchedCourses?: GroupStatus["matchedCourses"];
};

export interface HandbookBlock extends Credits {
  label: string;
  singleCourse?: boolean;
}

/** @param percent 達成率 @returns 端数の四捨五入で未達が100%にならない表記 */
export function formatPercentage(percent: number) {
  return `${Math.floor(percent * 10) / 10}%`;
}

/**
 * @param credits 科目群、集計欄または合計
 * @returns 履修中を加えれば数値上は足りても、必修の欠落や下位の不足が残るか
 */
export function hasUnmetBreakdown(credits: Credits): boolean {
  if (credits.isSatisfied || creditGauge(credits)?.missingCredits) return false;
  const children = credits.subcategoryStatuses ?? credits.groupStatuses;
  if (children) {
    return children.some((child) => creditGauge(child)?.missingCredits || hasUnmetBreakdown(child));
  }
  return !credits.inProgressCredits || !!credits.matchedCourses?.some((c) => c.isUnregistered);
}

/**
 * @param credits 表の1区画に算入された単位と履修条件
 * @returns 修得・履修中の割合と、履修中をすべて修得しても残る不足分。独立した単位枠がなければ算出しない
 */
export function creditGauge(credits: Credits) {
  const target = credits.requiredCredits || credits.maxCredits;
  if (!target) return;
  const achievementPercent = (credits.earnedCredits * 100) / target;
  const percent = Math.min(100, achievementPercent);
  // 百分率同士の引き算では端数が残り、充足済みでも不足に見えることがある。
  const remaining = credits.requiredCredits - (credits.earnedCredits + credits.inProgressCredits);
  const missingCredits = remaining > target * Number.EPSILON ? remaining : 0;
  return {
    achievementPercent,
    percent,
    pendingPercent: Math.min(100 - percent, (credits.inProgressCredits * 100) / target),
    missingCredits,
    missingPercent: Math.min(100, (missingCredits * 100) / target),
    kind: !credits.requiredCredits ? "capacity" : credits.isSatisfied ? "complete" : "earned",
  } as const;
}

/**
 * @param sub 判定済みの必修・選択区分
 * @param definitions 卒業要件に記載された表の見出し
 * @returns 科目別の必修行と、要覧で同じ欄にまとまる複数の判定条件を集約した行
 */
function blocksFor(sub: SubcategoryStatus, definitions: Map<string, RequirementGroup>) {
  const rows: HandbookBlock[] = [];
  for (const group of sub.groupStatuses) {
    const definition = definitions.get(group.groupId);
    const label = definition?.handbookLabel;
    const names = definition?.includeRules?.courseNames;
    if (sub.subcategoryType === "required" && !label && names?.length) {
      for (const [index, course] of group.matchedCourses.entries()) {
        rows.push({
          label: names[index]?.replaceAll(",", "／") ?? course.courseName,
          singleCourse: true,
          earnedCredits: course.isPassed ? course.credits : 0,
          requiredCredits: course.credits,
          isSatisfied: course.isPassed,
          inProgressCredits: course.isInProgress ? course.credits : 0,
        });
      }
      continue;
    }
    const previous = rows.at(-1);
    // 体育などは学期ごとに判定するため、単位の合計だけでは履修条件の充足を判断できない。
    if (sub.subcategoryType === "required" && label && previous?.label === label) {
      previous.earnedCredits += group.earnedCredits;
      previous.inProgressCredits += group.inProgressCredits;
      previous.requiredCredits += group.requiredCredits;
      previous.isSatisfied &&= group.isSatisfied;
    } else {
      rows.push({
        ...group,
        label: label ?? names?.join("\n") ?? getSubcategoryLabel(sub.subcategoryType),
      });
    }
  }
  return rows;
}

/**
 * @param definition 表の掲載ページと見出しを持つ卒業要件
 * @param status 科目の割り当てまで完了した判定結果
 * @returns 履修要覧の列、欄ごとの進捗、必修・選択・総単位の計
 */
export function buildHandbook(definition: GraduationRequirements, status: RequirementStatus) {
  const groups = new Map(
    definition.categories.flatMap((category) =>
      category.subcategories.flatMap((sub) =>
        sub.groups.map((group) => [group.id, group] as const),
      ),
    ),
  );
  const categories = status.categoryStatuses.map((category) => ({
    label: category.categoryName.replace(/^基礎科目(?=共通科目|関連科目)/, ""),
    columns: category.subcategoryStatuses.map((sub) => ({
      label: getSubcategoryLabel(sub.subcategoryType),
      type: sub.subcategoryType,
      credits: sub,
      blocks: blocksFor(sub, groups),
    })),
  }));
  const columns = categories.flatMap((category) => category.columns);
  return { categories, columns, totals: creditTotals(status) };
}

/** @param status 卒業判定結果 @returns 履修要覧と詳細表示に共通の必修計、選択計、合計 */
export function creditTotals(status: RequirementStatus): HandbookBlock[] {
  const columns = status.categoryStatuses.flatMap((category) => category.subcategoryStatuses);
  const required = columns.filter((c) => c.subcategoryType === "required");
  const requiredCredits = required.reduce((sum, c) => sum + c.requiredCredits, 0);
  const earnedRequired = required.reduce((sum, c) => sum + c.earnedCredits, 0);
  const pendingRequired = required.reduce((sum, c) => sum + c.inProgressCredits, 0);
  // 選択各欄の下限を合計しても、卒業に必要な選択単位には届かない。
  const electiveCredits = status.totalRequiredCredits - requiredCredits;
  const earnedElective = status.totalEarnedCredits - earnedRequired;
  return [
    {
      label: "必修",
      subcategoryStatuses: required,
      earnedCredits: earnedRequired,
      inProgressCredits: pendingRequired,
      requiredCredits,
      isSatisfied: required.every((c) => c.isSatisfied),
    },
    {
      label: "選択",
      subcategoryStatuses: columns.filter((c) => c.subcategoryType !== "required"),
      earnedCredits: earnedElective,
      inProgressCredits: status.totalInProgressCredits - pendingRequired,
      requiredCredits: electiveCredits,
      isSatisfied:
        earnedElective >= electiveCredits &&
        columns.every((c) => c.subcategoryType === "required" || c.isSatisfied),
    },
    {
      label: "合計",
      subcategoryStatuses: columns,
      earnedCredits: status.totalEarnedCredits,
      inProgressCredits: status.totalInProgressCredits,
      requiredCredits: status.totalRequiredCredits,
      isSatisfied: status.isGraduationEligible,
    },
  ];
}
