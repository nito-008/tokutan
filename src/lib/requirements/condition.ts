import type { IncludeRules, RequirementSubcategory } from "~/types";
import {
  normalizeName,
  ruleCategories,
  normalizedPrefixes,
  namedCourses,
  requiredRoutes,
} from "../calculator/rules";
import { getPhysicalEducationLabel } from "./label";

type GroupContext = Pick<RequirementSubcategory, "type" | "groups">;

interface ConditionRow {
  label: string;
  value: string;
}

/** @returns 同じ桁数で末尾の数字が連続する番号だけを範囲にまとめた表記 */
function formatPrefixes(prefixes: string[]) {
  const values = [...new Set(prefixes)];
  const ranges: string[] = [];
  for (let i = 0; i < values.length; i++) {
    const first = values[i];
    const stem = first.slice(0, -1);
    let last = i;
    while (
      last + 1 < values.length &&
      /[0-8]$/.test(values[last]) &&
      values[last + 1] === stem + (Number(values[last].slice(-1)) + 1)
    ) {
      last++;
    }
    // 2件だけの場合も列挙すれば、番号が欠けていないことを確認しやすい。
    if (last - i >= 2) {
      ranges.push(`${first}〜${values[last]}`);
      i = last;
    } else {
      ranges.push(first);
    }
  }
  return ranges.join("、");
}

/**
 * @param rule 科目条件
 * @returns 指定された科目区分の階層 */
function formatCategories(rule?: IncludeRules) {
  return ruleCategories(rule).map(({ majorCategory, middleCategory, minorCategory }) =>
    [majorCategory, middleCategory, minorCategory].filter(Boolean).join(" › "),
  );
}

/**
 * @param subcategory 同じ見出しを使う科目群を含む区分
 * @param index 区分内の科目群の位置
 * @returns 要覧の見出し。同じ見出しが複数ある場合は学期や個別の区分名で区別する
 */
export function getGroupLabel(subcategory: GroupContext, index: number) {
  const group = subcategory.groups[index];
  const rule = group.includeRules;
  const heading = group.handbookLabel?.trim().replaceAll("\n", "・");
  const entries = ruleCategories(rule);
  if (entries.length && entries.every((c) => c.majorCategory === "体育")) {
    const physical = getPhysicalEducationLabel({ ...group, excludeRules: undefined });
    if (physical) return physical;
  }
  if (
    heading &&
    !subcategory.groups.some(
      (other) => other !== group && other.handbookLabel === group.handbookLabel,
    )
  ) {
    return heading;
  }

  const categories = [
    ...new Set(
      entries
        .map(
          (category) => category.minorCategory ?? category.middleCategory ?? category.majorCategory,
        )
        .filter(Boolean),
    ),
  ];
  if (categories.length)
    return categories.length > 2 ? `${categories[0]}など` : categories.join("・");
  const names = rule?.courseNames?.filter((name) => normalizeName(name)) ?? [];
  const prefixes = normalizedPrefixes(rule?.prefixes);
  if (prefixes.length) return `${formatPrefixes(prefixes)}で始まる科目`;
  if (names.length) return names.length > 2 ? `${names[0]}など` : names.join("・");
  return heading ? `${heading}（${index + 1}）` : `科目群 ${index + 1}`;
}

/**
 * @param rule 科目条件
 * @param nameRows 指定科目名
 * @param suffix 履修方法の識別子
 * @returns 科目名・科目番号の条件と、各条件に共通する追加制限 */
function includeRows(rule: IncludeRules | undefined, nameRows: string[], suffix = "") {
  const rows: ConditionRow[] = [];
  const add = (label: string, value: string) => rows.push({ label: label + suffix, value });
  const categories = formatCategories(rule);
  const prefixes = normalizedPrefixes(rule?.prefixes);
  const criteriaCount = [categories, prefixes, nameRows].filter((values) => values.length).length;
  if (criteriaCount > 1) add("対象", "次のいずれかに該当する科目");
  if (categories.length) add(criteriaCount > 1 ? "対象の区分" : "対象", categories.join("、"));
  if (prefixes.length) add("対象の科目番号", `${formatPrefixes(prefixes)} で始まる科目`);
  if (nameRows.length) add("指定科目", nameRows.join("、"));
  if (!criteriaCount) add("対象", "すべての科目");
  const allowed = normalizedPrefixes(rule?.allowedPrefixes);
  if (allowed.length) add("科目番号の制限", `${formatPrefixes(allowed)} で始まる科目に限る`);
  if (categories.length && rule?.maxCoursesPerCategory)
    add("算入科目数", `各区分 ${rule.maxCoursesPerCategory} 科目まで`);
  return rows;
}

/**
 * @param subcategory 必修・選択・自由科目の区分
 * @param index 区分内の科目群の位置
 * @returns 科目群の表示名と、算入条件を説明する行
 */
export function getGroupCondition(subcategory: GroupContext, index: number) {
  const group = subcategory.groups[index];
  const isRequired = subcategory.type === "required";
  const rows: ConditionRow[] = [];
  const primary = group.includeRules;
  let namedOnly = false;
  if (isRequired) {
    const names = namedCourses(group).map(
      ({ alternatives, expectedCredits: credits }) =>
        `${alternatives.join(" または ")}${credits === undefined ? "" : `（${credits}単位）`}`,
    );
    if (names.length) {
      rows.push({ label: "指定必修科目", value: names.join("、") });
      const allowed = normalizedPrefixes(primary?.allowedPrefixes);
      if (allowed.length) {
        rows.push({
          label: "指定必修科目の番号制限",
          value: `${formatPrefixes(allowed)} で始まる科目に限る`,
        });
      }
    }
    const routes = requiredRoutes(group);
    namedOnly = names.length > 0 && !routes.length && !group.handbookLabel;
    if (routes.length > 1) rows.push({ label: "履修方法", value: "次のいずれかの方法で履修" });
    routes.forEach((rule, routeIndex) => {
      rows.push(...includeRows(rule, [], routes.length > 1 ? `（方法${routeIndex + 1}）` : ""));
    });
  } else {
    const names = primary?.courseNames?.map((n) => normalizeName(n)).filter(Boolean) ?? [];
    rows.push(...includeRows(primary, names));
  }

  const exclude = group.excludeRules;
  const excludedPrefixes = normalizedPrefixes(exclude?.prefixes);
  const excludedCategories = formatCategories(exclude);
  const excludedNames = exclude?.courseNames?.map((n) => normalizeName(n)).filter(Boolean) ?? [];
  if (excludedPrefixes.length)
    rows.push({
      label: "除外する科目番号",
      value: `${formatPrefixes(excludedPrefixes)} で始まる科目`,
    });
  if (excludedCategories.length)
    rows.push({ label: "除外する区分", value: excludedCategories.join("、") });
  if (excludedNames.length) rows.push({ label: "除外する科目名", value: excludedNames.join("、") });

  return { label: namedOnly ? undefined : getGroupLabel(subcategory, index), rows };
}
