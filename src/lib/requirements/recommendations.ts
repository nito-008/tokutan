import type {
  Course,
  CourseCatalog,
  GraduationRequirements,
  RequirementStatus,
  UserCourseRecord,
} from "~/types";
import {
  creditShortageAmount as missing,
  meetsGraduationRequirements,
  isCreditSatisfied,
} from "./credits";
import { createRequirementCalculator } from "../calculator/requirements";
import { type Candidate, normalizeName } from "../calculator/rules";
import type { CourseTypeMaster } from "../db/courseTypeMaster";
import { getGroupLabel } from "./condition";
import { getPhysicalEducationLabel } from "./label";
import { getSubcategoryLabel } from "./subcategory";

interface Recommendation {
  label: string;
  missingCredits: number;
  courses: Course[];
}

type Shortage = Omit<Recommendation, "courses"> & {
  allowSameName?: boolean;
  improves: (status: RequirementStatus) => boolean;
} & ({ electiveSlots: ElectiveSlot[] } | { matches: (course: Candidate) => boolean });

interface ElectiveSlot {
  matches: (course: Candidate) => boolean;
  fits: (credits: number) => boolean;
  hasMinimum: boolean;
}

type Choice = {
  course: Course;
  record: Candidate;
  name: string;
  local: boolean;
  namedRequired: boolean;
  takenSameName: boolean;
};
type Calculator = ReturnType<typeof createRequirementCalculator>;

const maxCandidatesPerShortage = 16;
const maxCoursesPerShortage = 3;

/**
 * @param requirements 卒業要件
 * @param baseline 履修中を修得とした判定
 * @param calculator 基準判定と共有する照合条件
 * @returns 子の不足を埋めた後も単位不足が残る場合は、その差分
 */
function collectShortages(
  requirements: GraduationRequirements,
  baseline: RequirementStatus,
  calculator: Calculator,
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
        const { excluded, routes, named } = calculator.compiled.get(group)!;
        const exclude = excluded.matches;
        const matches = (course: Candidate) =>
          course.credits > 0 &&
          !exclude(course) &&
          routes.some(({ included }) => included.matches(course));
        if (!isRequired) {
          const slot = {
            matches,
            fits: (credits: number) =>
              isCreditSatisfied(before.maxCredits ?? Infinity, before.earnedCredits + credits) &&
              isCreditSatisfied(result.maxCredits ?? Infinity, result.earnedCredits + credits),
            hasMinimum: result.requiredCredits > 0,
          };
          columnSlots.push(slot);
          electiveSlots.push(slot);
        }
        if (result.isSatisfied) continue;

        let namedShortage = 0;
        if (isRequired) {
          for (const [
            courseIndex,
            { alternatives, expectedCredits, matchesId },
          ] of named.entries()) {
            const course = result.matchedCourses[courseIndex];
            if (course.isPassed) continue;
            namedShortage += course.credits;
            required.push({
              allowSameName: true,
              label: alternatives.join("／"),
              missingCredits: course.credits,
              matches: (candidate) =>
                (expectedCredits === undefined || candidate.credits === expectedCredits) &&
                matchesId(candidate, candidate.courseId) &&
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
          getPhysicalEducationLabel(group) ?? `${label}（${getGroupLabel(sub, groupIndex)}）`;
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
      electiveSlots,
      improves: (status) => status.totalEarnedCredits > baseline.totalEarnedCredits,
    });
  }
  return [...required, ...groups, ...columns];
}

/**
 * @param baseline 基準判定
 * @param next 推薦候補を追加した判定
 * @param requirements 卒業要件
 * @param compiled 科目群の照合条件
 * @returns 科目の再割り当てで総単位・各下限・指定必修が悪化していないか */
function preservesRequirements(
  baseline: RequirementStatus,
  next: RequirementStatus,
  requirements: GraduationRequirements,
  compiled: Calculator["compiled"],
) {
  if (missing(next.totalEarnedCredits, baseline.totalEarnedCredits)) return false;
  return baseline.categoryStatuses.every((category, i) =>
    category.subcategoryStatuses.every((sub, j) => {
      const nextSub = next.categoryStatuses[i].subcategoryStatuses[j];
      if (
        !isCreditSatisfied(nextSub.earnedCredits, Math.min(sub.earnedCredits, sub.requiredCredits))
      )
        return false;
      return sub.groupStatuses.every((group, k) => {
        const nextGroup = nextSub.groupStatuses[k];
        if (group.isSatisfied && !nextGroup.isSatisfied) return false;
        if (
          !isCreditSatisfied(
            nextGroup.earnedCredits,
            Math.min(group.earnedCredits, group.requiredCredits),
          )
        )
          return false;
        if (sub.subcategoryType !== "required") return true;

        const groupDefinition = requirements.categories[i].subcategories[j].groups[k];
        const namedCount = compiled.get(groupDefinition)!.named.length;
        return group.matchedCourses
          .slice(0, namedCount)
          .every((course, index) => !course.isPassed || nextGroup.matchedCourses[index].isPassed);
      });
    }),
  );
}

/**
 * @param shortage 不足している条件
 * @param candidates 未履修の候補
 * @returns 算入枠と同名科目の偏りを考慮した再判定順
 */
function orderChoices(shortage: Shortage, candidates: Choice[]) {
  let eligible: Choice[];
  const needed = shortage.missingCredits;

  const compareCredits = ({ course: a }: Choice, { course: b }: Choice) =>
    Number(a.credits < needed) - Number(b.credits < needed) ||
    Math.abs(a.credits - needed) - Math.abs(b.credits - needed);

  if ("matches" in shortage) {
    eligible = candidates
      .filter((c) => (shortage.allowSameName || !c.takenSameName) && shortage.matches(c.record))
      .sort(compareCredits);
  } else {
    const choices: (Choice & { open: boolean; scoped: boolean })[] = [];
    const localSizes = new Map<string, number>();
    const allSizes = new Map<string, number>();
    for (const choice of candidates) {
      if (choice.takenSameName) continue;
      let matched = false,
        open = false,
        scoped = false;
      for (const slot of shortage.electiveSlots) {
        if (!slot.matches(choice.record)) continue;
        matched = true;
        if (!slot.fits(choice.course.credits)) continue;
        open = true;
        if (slot.hasMinimum) {
          scoped = true;
          break;
        }
      }
      if (!matched) continue;
      choices.push({ ...choice, open, scoped });
      if (open && !choice.namedRequired) {
        allSizes.set(choice.name, choice.course.credits);
        if (choice.local) localSizes.set(choice.name, choice.course.credits);
      }
    }
    const sizes = [...(localSizes.size ? localSizes : allSizes).values()].sort((a, b) => a - b);
    const usualCredits = sizes.length ? sizes[Math.floor((sizes.length - 1) * 0.75)] : Infinity;
    choices.sort(
      (a, b) =>
        Number(b.open) - Number(a.open) ||
        Number(a.namedRequired) - Number(b.namedRequired) ||
        Number(a.course.credits > usualCredits) - Number(b.course.credits > usualCredits) ||
        Number(b.local) - Number(a.local) ||
        Number(b.scoped) - Number(a.scoped) ||
        compareCredits(a, b),
    );
    eligible = choices;
  }

  const seen = new Set<string>();
  const first: Choice[] = [];
  const repeat: Choice[] = [];
  // 同じ科目の別クラスで再判定の枠を使い切ると、異なる科目を見落とす。
  for (const choice of eligible) {
    const key = choice.name;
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
  const calculator = createRequirementCalculator(requirements, catalog, master);
  const { year, evaluate, compiled, cache, preferred } = calculator;
  const baseline = evaluate(projected);
  if (meetsGraduationRequirements(baseline)) return [];
  const requiredKeys = new Set(
    [...compiled.values()].flatMap(({ named }) => named.flatMap((n) => n.alternatives)),
  );
  const enrolled = projected.filter((course) => course.isPassed);
  const enrolledIds = new Set(enrolled.map((course) => course.courseId));
  const enrolledNames = new Set(enrolled.map((course) => normalizeName(course.courseName, cache)));
  const recordIds = new Set(records.map((course) => course.id));
  const candidates: Choice[] = [];
  if (year !== undefined)
    for (const course of catalog[year]) {
      if (enrolledIds.has(course.id)) continue;
      const name = normalizeName(course.name, cache);

      let id = `recommendation:${course.id}`;
      while (recordIds.has(id)) id += ":";
      candidates.push({
        course,
        name,
        takenSameName: enrolledNames.has(name),
        local: preferred.some((prefix) => course.id.startsWith(prefix)),
        namedRequired: requiredKeys.has(name) || requiredKeys.has(course.id),
        record: {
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
      });
    }
  const simulations = new Map<string, RequirementStatus | null>();
  const results: Recommendation[] = [];
  for (const shortage of collectShortages(requirements, baseline, calculator)) {
    const courses: Course[] = [];
    const names = new Set<string>();
    const needed = shortage.missingCredits;
    const eligible = orderChoices(shortage, candidates);
    for (const { course, record, name } of eligible.slice(0, maxCandidatesPerShortage)) {
      if (names.has(name)) continue;
      if (!simulations.has(record.id)) {
        const next = evaluate([...projected, record]);
        const valid = preservesRequirements(baseline, next, requirements, compiled);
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
