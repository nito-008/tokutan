import type {
  Course,
  CourseCatalog,
  GraduationRequirements,
  RequirementGroup,
  RequirementStatus,
  UserCourseRecord,
} from "~/types";
import { calculateRequirementStatus } from "../calculator/requirements";
import { type Candidate, compileRule, normalizeName } from "../calculator/rules";
import type { CourseTypeMaster } from "../db/courseTypeMaster";
import { getPhysicalEducationLabel } from "./label";
import { getSubcategoryLabel } from "./subcategory";

interface Recommendation {
  label: string;
  missingCredits: number;
  courses: Course[];
}

interface Shortage extends Omit<Recommendation, "courses"> {
  matches: (course: Candidate) => boolean;
  improves: (status: RequirementStatus) => boolean;
  electiveSlots?: ElectiveSlot[];
}

interface ElectiveSlot {
  matches: Shortage["matches"];
  availableCredits: number;
  hasMinimum: boolean;
}

type Choice = [Course, Candidate];

const missing = (earned: number, required: number) => {
  const gap = required - earned;
  return gap > required * Number.EPSILON ? gap : 0;
};

const maxCandidatesPerShortage = 16;
const maxCoursesPerShortage = 3;

/** @returns 選択科目または必修の選択肢として算入できる科目の照合条件 */
function groupMatcher(group: RequirementGroup, required: boolean, master: CourseTypeMaster) {
  const exclude = compileRule(group.excludeRules, master, "exclude").matches;
  const includes = required
    ? [group.includeRules, ...(group.alternativeRules ?? [])]
        .filter((rule) => rule?.categories?.length || rule?.prefixes?.length)
        .map((rule) => ({ ...rule, courseNames: [] }))
    : [group.includeRules];
  const matches = includes.map((rule) => compileRule(rule, master, "include").matches);
  return (course: Candidate) =>
    course.credits > 0 && !exclude(course) && matches.some((match) => match(course));
}

/** @returns 子の不足を埋めた後も単位不足が残る場合は、その差分 */
function collectShortages(
  requirements: GraduationRequirements,
  baseline: RequirementStatus,
  master: CourseTypeMaster,
): Shortage[] {
  const required: Shortage[] = [];
  const groups: Shortage[] = [];
  const columns: Shortage[] = [];
  const electiveSlots: ElectiveSlot[] = [];
  for (const [categoryIndex, category] of requirements.categories.entries()) {
    for (const [subIndex, sub] of category.subcategories.entries()) {
      const readSub = (status: RequirementStatus) =>
        status.categoryStatuses[categoryIndex].subcategoryStatuses[subIndex];
      const isRequired = sub.type === "required";
      const label = `${category.name}・${getSubcategoryLabel(sub.type)}`;
      const columnSlots: ElectiveSlot[] = [];
      const before = readSub(baseline);
      for (const [groupIndex, group] of sub.groups.entries()) {
        const readGroup = (status: RequirementStatus) => readSub(status).groupStatuses[groupIndex];
        const result = readGroup(baseline);
        const matches = groupMatcher(group, isRequired, master);
        if (!isRequired) {
          const slot = {
            matches,
            availableCredits: Math.min(
              (before.maxCredits ?? Infinity) - before.earnedCredits,
              (result.maxCredits ?? Infinity) - result.earnedCredits,
            ),
            hasMinimum: result.requiredCredits > 0,
          };
          columnSlots.push(slot);
          electiveSlots.push(slot);
        }
        if (result.isSatisfied) continue;

        const names = (group.includeRules?.courseNames ?? [])
          .map((raw, index) => ({
            alternatives: raw.split(",").map(normalizeName).filter(Boolean),
            expectedCredits: group.courseCredits?.[index],
          }))
          .filter(({ alternatives }) => alternatives.length > 0);
        let namedShortage = 0;
        if (isRequired) {
          const exclude = compileRule(group.excludeRules, master, "exclude").matches;
          for (const [courseIndex, { alternatives, expectedCredits }] of names.entries()) {
            const course = result.matchedCourses[courseIndex];
            if (course.isPassed) continue;
            namedShortage += course.credits;
            const match = compileRule(
              { courseNames: alternatives, allowedPrefixes: group.includeRules?.allowedPrefixes },
              master,
              "include",
            ).matches;
            required.push({
              label: alternatives.join("／"),
              missingCredits: course.credits,
              matches: (candidate) =>
                (expectedCredits === undefined || candidate.credits === expectedCredits) &&
                match(candidate) &&
                !exclude(candidate),
              improves: (status) => readGroup(status).matchedCourses[courseIndex].isPassed,
            });
          }
        }

        const missingCredits = missing(
          result.earnedCredits + namedShortage,
          result.requiredCredits,
        );
        if (!missingCredits) continue;
        const groupLabel =
          getPhysicalEducationLabel(group) ??
          `${label}（${groupTitle(group, groupIndex, sub.groups)}）`;
        (isRequired ? required : groups).push({
          label: groupLabel,
          missingCredits,
          matches,
          improves: (status) => readGroup(status).earnedCredits > result.earnedCredits,
        });
      }
      if (isRequired) continue;
      const remaining = (status: RequirementStatus) => {
        const column = readSub(status);
        const groupShortages = column.groupStatuses.reduce(
          (sum, group) => sum + missing(group.earnedCredits, group.requiredCredits),
          0,
        );
        return missing(column.earnedCredits + groupShortages, column.requiredCredits);
      };
      const missingCredits = remaining(baseline);
      if (missingCredits) {
        columns.push({
          label,
          missingCredits,
          matches: (course) => columnSlots.some((slot) => slot.matches(course)),
          electiveSlots: columnSlots,
          improves: (status) => remaining(status) < missingCredits,
        });
      }
    }
  }

  const missingCredits = missing(baseline.totalEarnedCredits, baseline.totalRequiredCredits);
  if (missingCredits && baseline.categoryStatuses.every((category) => category.isSatisfied)) {
    columns.push({
      label: "卒業に必要な合計単位",
      missingCredits,
      matches: (course) => electiveSlots.some((slot) => slot.matches(course)),
      electiveSlots,
      improves: (status) => status.totalEarnedCredits > baseline.totalEarnedCredits,
    });
  }
  return [...required, ...groups, ...columns];
}

/** @returns 要覧で共通の見出しを持つ科目群でも、個々の条件が分かる名前 */
function groupTitle(group: RequirementGroup, index: number, siblings: RequirementGroup[]) {
  const heading = group.handbookLabel?.replaceAll("\n", "・");
  if (
    heading &&
    siblings.filter((sibling) => sibling.handbookLabel === group.handbookLabel).length === 1
  )
    return heading;

  const rule = group.includeRules;
  const categories = rule?.categories?.map(
    (c) => c.minorCategory ?? c.middleCategory ?? c.majorCategory,
  );
  if (categories?.length) {
    const qualifiers = categories.map((name) => /（([^（）]+)）$/.exec(name)?.[1] ?? name);
    return heading ? `${heading}・${[...new Set(qualifiers)].join("・")}` : categories.join("・");
  }
  return rule?.courseNames?.join("・") || rule?.prefixes?.join("・") || `科目群 ${index + 1}`;
}

/** @returns 科目の再割り当てで総単位・各下限・指定必修が悪化していないか */
function preservesRequirements(
  baseline: RequirementStatus,
  next: RequirementStatus,
  requirements: GraduationRequirements,
) {
  if (missing(next.totalEarnedCredits, baseline.totalEarnedCredits)) return false;
  return baseline.categoryStatuses.every((category, i) =>
    category.subcategoryStatuses.every((sub, j) => {
      const nextSub = next.categoryStatuses[i].subcategoryStatuses[j];
      if (
        missing(nextSub.earnedCredits, sub.requiredCredits) >
        missing(sub.earnedCredits, sub.requiredCredits)
      )
        return false;
      return sub.groupStatuses.every((group, k) => {
        const nextGroup = nextSub.groupStatuses[k];
        if (group.isSatisfied && !nextGroup.isSatisfied) return false;
        if (
          missing(nextGroup.earnedCredits, group.requiredCredits) >
          missing(group.earnedCredits, group.requiredCredits)
        )
          return false;
        if (sub.subcategoryType !== "required") return true;

        const groupDefinition = requirements.categories[i].subcategories[j].groups[k];
        const names = groupDefinition.includeRules?.courseNames ?? [];
        const namedCount = names.filter((raw) =>
          raw.split(",").some((name) => normalizeName(name)),
        ).length;
        return group.matchedCourses
          .slice(0, namedCount)
          .every((course, index) => !course.isPassed || nextGroup.matchedCourses[index].isPassed);
      });
    }),
  );
}

/** @returns 要件に記載された必修の科目名と科目番号 */
function requiredCourseKeys(requirements: GraduationRequirements) {
  return new Set(
    requirements.categories
      .flatMap((category) => category.subcategories)
      .filter((sub) => sub.type === "required")
      .flatMap((sub) => sub.groups.flatMap((group) => group.includeRules?.courseNames ?? []))
      .flatMap((name) => name.split(",").map(normalizeName).filter(Boolean)),
  );
}

/** @returns 再判定時に参照する、必修の指定科目と認定科目の照合に必要なKdB項目 */
function lookupCatalog(
  names: Set<string>,
  records: UserCourseRecord[],
  catalog: CourseCatalog,
  latest: number,
): CourseCatalog {
  const recognizedByYear = new Map<number, Set<string>>();
  for (const record of records) {
    if (record.courseId || record.grade !== "認") continue;
    const recognized = recognizedByYear.get(record.year) ?? new Set<string>();
    recognized.add(normalizeName(record.courseName));
    recognizedByYear.set(record.year, recognized);
  }
  return Object.fromEntries(
    Object.entries(catalog).map(([year, courses]) => {
      const recognized = recognizedByYear.get(Number(year));
      const filter = (course: Course) => {
        const name = normalizeName(course.name);
        return (
          recognized?.has(name) ||
          (Number(year) === latest && (names.has(name) || names.has(course.id)))
        );
      };
      return [year, Number(year) === latest || recognized ? courses.filter(filter) : []];
    }),
  );
}

/** @returns 不足を埋める候補を、算入枠と同名科目の偏りを見て再判定する順 */
function orderChoices(
  shortage: Shortage,
  candidates: Choice[],
  prefixes: string[],
  requiredKeys: Set<string>,
) {
  const eligible = candidates.filter(([, record]) => shortage.matches(record));
  const needed = shortage.missingCredits;
  const slots = shortage.electiveSlots;
  const compareCredits = ([a]: Choice, [b]: Choice) =>
    Number(a.credits < needed) - Number(b.credits < needed) ||
    Math.abs(a.credits - needed) - Math.abs(b.credits - needed);

  if (!slots) {
    eligible.sort(compareCredits);
  } else {
    const choices = eligible.map((choice) => {
      const [course, record] = choice;
      const name = normalizeName(course.name);
      const open = slots.filter(
        (slot) => course.credits <= slot.availableCredits && slot.matches(record),
      );
      return {
        choice,
        name,
        open: open.length > 0,
        scoped: open.some((slot) => slot.hasMinimum),
        local: prefixes.some((prefix) => course.id.startsWith(prefix)),
        namedRequired: requiredKeys.has(name) || requiredKeys.has(course.id),
      };
    });
    const creditSizes = (preferredOnly: boolean) =>
      [
        ...new Map(
          choices
            .filter(
              (course) => course.open && !course.namedRequired && (!preferredOnly || course.local),
            )
            .map((course) => [course.name, course.choice[0].credits]),
        ).values(),
      ].sort((a, b) => a - b);
    const preferredSizes = creditSizes(true);
    const sizes = preferredSizes.length ? preferredSizes : creditSizes(false);
    const usualCredits = sizes.length ? sizes[Math.floor((sizes.length - 1) * 0.75)] : Infinity;
    choices.sort(
      (a, b) =>
        Number(b.open) - Number(a.open) ||
        Number(a.namedRequired) - Number(b.namedRequired) ||
        Number(a.choice[0].credits > usualCredits) - Number(b.choice[0].credits > usualCredits) ||
        Number(b.local) - Number(a.local) ||
        Number(b.scoped) - Number(a.scoped) ||
        compareCredits(a.choice, b.choice),
    );
    eligible.splice(0, eligible.length, ...choices.map((course) => course.choice));
  }

  const seen = new Set<string>();
  const first: Choice[] = [];
  const repeat: Choice[] = [];
  // 同じ科目の別クラスで再判定の枠を使い切ると、異なる科目を見落とす。
  for (const choice of eligible) {
    const [course] = choice;
    const key = normalizeName(course.name);
    (seen.has(key) ? repeat : first).push(choice);
    seen.add(key);
  }
  return first.concat(repeat);
}

/**
 * @param requirements 入学年度の卒業要件
 * @param records 現在の履修記録
 * @param catalog 開講年度別の公式KdB
 * @param master 開講年度別の学群科目区分
 * @returns 履修中の科目をすべて修得しても残る不足と、その不足を減らす科目候補
 */
export function recommendCourses(
  requirements: GraduationRequirements,
  records: UserCourseRecord[],
  catalog: CourseCatalog,
  master: CourseTypeMaster,
): Recommendation[] {
  const projected = records.map((course) =>
    course.isInProgress ? { ...course, isPassed: true, isInProgress: false } : course,
  );
  const year = Math.max(...Object.keys(catalog).map(Number));
  const requiredKeys = requiredCourseKeys(requirements);
  const lookups = lookupCatalog(requiredKeys, projected, catalog, year);
  const evaluate = (input: UserCourseRecord[]) =>
    calculateRequirementStatus(requirements, input, lookups, master);
  const baseline = evaluate(projected);
  if (baseline.isGraduationEligible) return [];

  const enrolled = projected.filter((course) => course.isPassed || course.grade === "認");
  const enrolledIds = new Set(enrolled.map((course) => course.courseId));
  const enrolledNames = new Set(enrolled.map((course) => normalizeName(course.courseName)));
  const recordIds = new Set(records.map((course) => course.id));
  const candidates = (catalog[year] ?? [])
    .filter(
      (course) => !enrolledIds.has(course.id) && !enrolledNames.has(normalizeName(course.name)),
    )
    .map((course): Choice => {
      let id = `recommendation:${course.id}`;
      while (recordIds.has(id)) id += ":";
      return [
        course,
        {
          id,
          year,
          courseId: course.id,
          courseName: course.name,
          credits: course.credits,
          semester: "full",
          grade: "A",
          category: "A",
          isPassed: true,
          isInProgress: false,
        },
      ];
    });

  const simulations = new Map<string, RequirementStatus | null>();
  const results: Recommendation[] = [];
  for (const shortage of collectShortages(requirements, baseline, master)) {
    const courses: Course[] = [];
    const names = new Set<string>();
    const needed = shortage.missingCredits;
    const eligible = orderChoices(shortage, candidates, requirements.prefixes ?? [], requiredKeys);
    for (const [course, record] of eligible.slice(0, maxCandidatesPerShortage)) {
      const name = normalizeName(course.name);
      if (names.has(name)) continue;
      if (!simulations.has(record.id)) {
        const next = evaluate([...projected, record]);
        const valid = preservesRequirements(baseline, next, requirements);
        simulations.set(record.id, valid ? next : null);
      }
      const next = simulations.get(record.id);
      if (!next || !shortage.improves(next)) continue;
      names.add(name);
      courses.push(course);
      if (courses.length === maxCoursesPerShortage) break;
    }
    results.push({ label: shortage.label, missingCredits: needed, courses });
  }
  return results;
}
