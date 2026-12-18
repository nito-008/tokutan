import type { GraduationRequirements, IncludeRules, RequirementGroup } from "~/types";

const formatProgramLabel = (department: string, major?: string) => {
  if (!major) {
    return department;
  }
  return `${department} ${major}`;
};

export const getRequirementLabel = (requirements: GraduationRequirements | null | undefined) => {
  if (!requirements) return "";
  const programLabel = formatProgramLabel(requirements.department, requirements.major);
  return `${requirements.year}年入学 ${programLabel}`;
};

/** @returns 条件が体育を含む場合の表示名。学期・年次が読み取れれば、学類の列挙を省く */
export function getPhysicalEducationLabel(group: RequirementGroup): string | undefined {
  const primary = group.includeRules;
  if (!primary?.categories?.some((category) => category.majorCategory === "体育")) return undefined;
  const routes = [primary, ...(group.alternativeRules ?? [])];
  const terms = routes.map(physicalEducationTerms);
  const parsed = terms.flat();
  const years = new Set(parsed.map((term) => term?.year));
  const year = parsed[0]?.year;

  let label: string;
  if (year && years.size === 1) {
    const choices = terms.map((route) => [...new Set(route.map((term) => term?.term))].join("・"));
    const [choice] = choices;
    label =
      choices.length === 1 && (choice === "春" || choice === "秋")
        ? `${year}年次${choice}学期体育`
        : `${year}年次体育（${choices.join("または")}）`;
  } else {
    label = routes.map(formatPhysicalEducationRule).join(" または ");
  }
  return group.excludeRules
    ? [label, formatPhysicalEducationRule(group.excludeRules)].filter(Boolean).join(" ・ 除外 ")
    : label;
}

/** @returns 学類名を取り除いても履修条件を伝えられる体育の区分 */
function physicalEducationTerms(rule: IncludeRules) {
  if (
    !rule.categories?.length ||
    rule.courseNames?.length ||
    rule.prefixes?.length ||
    rule.allowedPrefixes?.length
  )
    return [undefined];
  return rule.categories.map(({ majorCategory, middleCategory, minorCategory }) => {
    if (majorCategory !== "体育" || !middleCategory || minorCategory) return undefined;
    const semester = /[（(](春|秋)学期([0-9]+)年次[）)]$/.exec(middleCategory);
    if (semester) return { term: semester[1], year: semester[2] };
    const intensive = /([0-9]+)年次[（(](?:必修・)?集中[）)]$/.exec(middleCategory);
    return intensive ? { term: "集中", year: intensive[1] } : undefined;
  });
}

/** @returns 短縮できない体育の条件を、指定された区分と制限が分かる形にする */
function formatPhysicalEducationRule(rule: IncludeRules): string {
  const parts = [
    ...(rule.prefixes ?? []).map((prefix) => `「${prefix}」で始まる科目`),
    ...(rule.categories ?? []).map(
      (category) => category.minorCategory ?? category.middleCategory ?? category.majorCategory,
    ),
    ...(rule.courseNames ?? []),
  ];
  if (rule.allowedPrefixes?.length) parts.push(`対象科目番号 ${rule.allowedPrefixes.join("・")}`);
  if (rule.maxCoursesPerCategory) parts.push(`各区分${rule.maxCoursesPerCategory}科目まで`);
  return parts.join("、");
}
