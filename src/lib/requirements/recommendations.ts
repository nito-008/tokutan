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
import { catalogIndex, compilePrefixes, normalizeName } from "../calculator/rules";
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
  requiredKeys?: string[];
  categoryIds?: ReadonlySet<string>;
  improves: (status: RequirementStatus) => boolean;
} & ({ electiveSlots: ElectiveSlot[] } | { matches: (choice: Choice) => boolean });

interface ElectiveSlot {
  matches: (choice: Choice) => boolean;
  fits: (credits: number) => boolean;
  hasMinimum: boolean;
}

type Choice = {
  course: Course;
  index: number;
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
        const year = calculator.year ?? 0;
        const exclude = excluded.matcherForYear(year);
        const matchers = routes.map(({ included }) => included.matcherForYear(year));
        const categoryIds =
          routes.length === 1 ? routes[0].included.categoryIdsForYear?.(year) : undefined;
        const matches = ({ course, name }: Choice) => {
          if (course.credits <= 0 || exclude(course.id, name)) return false;
          for (const match of matchers) if (match(course.id, name)) return true;
          return false;
        };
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
            { alternatives, expectedCredits, matchesName },
          ] of named.entries()) {
            const course = result.matchedCourses[courseIndex];
            if (course.isPassed) continue;
            namedShortage += course.credits;
            required.push({
              requiredKeys: alternatives,
              label: alternatives.join("／"),
              missingCredits: course.credits,
              matches: ({ course, name }) =>
                (expectedCredits === undefined || course.credits === expectedCredits) &&
                matchesName(course.id, name) &&
                !exclude(course.id, name),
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
          categoryIds,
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
        for (let index = 0; index < namedCount; index++)
          if (group.matchedCourses[index].isPassed && !nextGroup.matchedCourses[index].isPassed)
            return false;
        return true;
      });
    }),
  );
}

type ChoiceIndex = {
  candidates: Choice[];
  choicesByRequiredKey: Map<string, Choice[]>;
  choiceById: Map<string, Choice[]>;
};

/** @param sizes 科目名ごとに最後に掲載された単位数
 * @returns 単位数の第75百分位 */
function usualCredits(sizes: Map<string, number>) {
  const frequencies = new Map<number, number>();
  for (const credits of sizes.values())
    frequencies.set(credits, (frequencies.get(credits) ?? 0) + 1);
  let position = Math.floor((sizes.size - 1) * 0.75);
  for (const credits of [...frequencies.keys()].sort((a, b) => a - b)) {
    position -= frequencies.get(credits)!;
    if (position < 0) return credits;
  }
  return Infinity;
}

/** @param shortage 不足条件
 * @param index 掲載順と検索用の索引
 * @returns 該当し得る候補を掲載順に並べた一覧 */
function narrowChoices(shortage: Shortage, index: ChoiceIndex) {
  const { requiredKeys, categoryIds } = shortage;
  if (!requiredKeys && (!categoryIds || categoryIds.size >= index.candidates.length / 4))
    return index.candidates;
  const lookup = requiredKeys ? index.choicesByRequiredKey : index.choiceById;
  if (requiredKeys?.length === 1) return lookup.get(requiredKeys[0]) ?? [];
  const unique = new Set<Choice>();
  for (const key of requiredKeys ?? categoryIds!) {
    const list = lookup.get(key);
    if (list) for (const choice of list) unique.add(choice);
  }
  return [...unique].sort((a, b) => a.index - b.index);
}

/**
 * @param shortage 不足している条件
 * @param index 未履修の候補と索引
 * @returns 算入枠と同名科目の偏りを考慮した再判定順
 */
function orderChoices(shortage: Shortage, index: ChoiceIndex) {
  const needed = shortage.missingCredits;
  const localSizes = new Map<string, number>();
  const allSizes = new Map<string, number>();
  const buckets = new Map<number, Map<number, Choice[]>>();
  for (const choice of narrowChoices(shortage, index)) {
    if (!shortage.requiredKeys && choice.takenSameName) continue;
    let priority = 0;
    const credits = choice.course.credits;
    if ("matches" in shortage) {
      if (!shortage.matches(choice)) continue;
    } else {
      let matched = false,
        open = false,
        scoped = false;
      for (const slot of shortage.electiveSlots) {
        if (!slot.matches(choice)) continue;
        matched = true;
        if (!slot.fits(credits)) continue;
        open = true;
        if (slot.hasMinimum) {
          scoped = true;
          break;
        }
      }
      if (!matched) continue;
      if (open && !choice.namedRequired) {
        allSizes.set(choice.name, credits);
        if (choice.local) localSizes.set(choice.name, credits);
      }
      priority =
        Number(!open) * 16 +
        Number(choice.namedRequired) * 8 +
        Number(!choice.local) * 2 +
        Number(!scoped);
    }
    let byCredits = buckets.get(priority);
    if (!byCredits) buckets.set(priority, (byCredits = new Map()));
    const bucket = byCredits.get(credits);
    if (bucket) bucket.push(choice);
    else byCredits.set(credits, [choice]);
  }
  const usual = usualCredits(localSizes.size ? localSizes : allSizes);
  const ordered: { rank: number; credits: number; choices: Choice[] }[] = [];
  for (const [priority, byCredits] of buckets)
    for (const [credits, choices] of byCredits)
      ordered.push({ rank: priority + Number(credits > usual) * 4, credits, choices });
  ordered.sort(
    (a, b) =>
      a.rank - b.rank ||
      Number(a.credits < needed) - Number(b.credits < needed) ||
      Math.abs(a.credits - needed) - Math.abs(b.credits - needed),
  );
  const seen = new Set<string>();
  const first: Choice[] = [];
  const repeat: Choice[] = [];
  for (const { choices } of ordered)
    for (const choice of choices) {
      if (seen.has(choice.name)) {
        if (repeat.length < maxCandidatesPerShortage) repeat.push(choice);
      } else {
        seen.add(choice.name);
        first.push(choice);
        if (first.length === maxCandidatesPerShortage) return first;
      }
    }
  return first.concat(repeat.slice(0, maxCandidatesPerShortage - first.length));
}

/** @returns 掲載順を保ち、同じ番号の別クラスも保持する索引に追加する */
function addChoice(map: Map<string, Choice[]>, key: string, choice: Choice) {
  const list = map.get(key);
  if (list) list.push(choice);
  else map.set(key, [choice]);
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
  const { year, createSimulationEvaluator, compiled } = calculator;
  const { baseline, simulate } = createSimulationEvaluator(projected);
  if (meetsGraduationRequirements(baseline)) return [];
  const recordIds = new Set(records.map((course) => course.id));
  const simulations = new Map<string, RequirementStatus | null>();
  const results: Recommendation[] = [];
  for (const { shortage, eligible } of recommendationCandidates(
    requirements,
    projected,
    catalog,
    calculator,
    baseline,
  )) {
    const courses: Course[] = [];
    const names = new Set<string>();
    const needed = shortage.missingCredits;

    for (const { course, name } of eligible) {
      if (names.has(name)) continue;
      let id = `recommendation:${course.id}`;
      while (recordIds.has(id)) id += ":";
      if (!simulations.has(id)) {
        const next = simulate({
          id,
          year: year!,
          courseId: course.id,
          courseName: course.name,
          credits: course.credits,
          semester: "full",
          grade: "A",
          category: "A",
          isPassed: true,
          isInProgress: false,
        });
        const valid = preservesRequirements(baseline, next, requirements, compiled);
        simulations.set(id, valid ? next : null);
      }
      const next = simulations.get(id);
      if (!next || !shortage.improves(next)) continue;
      names.add(name);
      courses.push(course);
      if (courses.length === maxCoursesPerShortage) break;
    }
    results.push({ label: shortage.label, missingCredits: needed, courses });
  }
  return results;
}

/** @param requirements 卒業要件
 * @param projected 履修中を修得とした成績
 * @param catalog 年度別の科目一覧
 * @param calculator 判定時に作成した照合条件
 * @param baseline 追加前の判定
 * @returns 不足ごとのシミュレーション候補を判定順に返す */
export function* recommendationCandidates(
  requirements: GraduationRequirements,
  projected: UserCourseRecord[],
  catalog: CourseCatalog,
  calculator: Calculator,
  baseline: RequirementStatus,
) {
  const { year, compiled, cache, preferred } = calculator;
  const requiredKeys = new Set(
    [...compiled.values()].flatMap(({ named }) => named.flatMap((n) => n.alternatives)),
  );
  const enrolled = projected.filter((course) => course.isPassed);
  const enrolledIds = new Set(enrolled.map((course) => course.courseId));
  const enrolledNames = new Set(enrolled.map((course) => normalizeName(course.courseName, cache)));

  const index: ChoiceIndex = {
    candidates: [],
    choiceById: new Map(),
    choicesByRequiredKey: new Map(),
  };
  const local = compilePrefixes(preferred);
  if (year !== undefined) {
    const courses = catalog[year];
    const { normalizedNames } = catalogIndex(courses);
    for (let i = 0; i < courses.length; i++) {
      const course = courses[i];
      if (enrolledIds.has(course.id)) continue;
      const name = normalizedNames[i];
      const choice = {
        course,
        name,
        index: i,
        takenSameName: enrolledNames.has(name),
        local: local?.(course.id) ?? false,
        namedRequired: requiredKeys.has(name) || requiredKeys.has(course.id),
      };
      index.candidates.push(choice);
      addChoice(index.choiceById, course.id, choice);
      if (requiredKeys.has(name)) addChoice(index.choicesByRequiredKey, name, choice);
      if (name !== course.id && requiredKeys.has(course.id))
        addChoice(index.choicesByRequiredKey, course.id, choice);
    }
  }

  for (const shortage of collectShortages(requirements, baseline, calculator)) {
    yield { shortage, eligible: orderChoices(shortage, index) };
  }
}
