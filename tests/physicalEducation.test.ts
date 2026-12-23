import assert from "node:assert/strict";
import { test } from "node:test";
import { loadAllBundledRequirements, createTestRecord } from "./helpers";
import { catalog, master } from "./catalog";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import { getCourseIdsFromCategory } from "../src/lib/db/courseTypeMaster";
import type { UserCourseRecord } from "../src/types";

test("工シス・応理の発展体育は春秋それぞれの科目番号を収録する", () => {
  const spring = getCourseIdsFromCategory(master[2026], "体育", "工シス、応理（春学期3年次）");
  const fall = getCourseIdsFromCategory(master[2026], "体育", "工シス、応理（秋学期3年次）");
  assert.ok(spring.includes("2334303"));
  assert.ok(fall.includes("2334313"));
  assert.ok(!spring.includes("2334313"));
  assert.ok(!fall.includes("2334303"));
});

for (const { file, requirement: requirements } of loadAllBundledRequirements()) {
  const groups = requirements.categories.flatMap((category) =>
    category.subcategories.flatMap((sub) => sub.groups ?? []),
  );

  test(`${file} の要件が参照する科目区分はすべて公式データに存在する`, () => {
    for (const [year, annual] of Object.entries(master))
      for (const group of groups) {
        for (const rules of [
          group.includeRules,
          group.excludeRules,
          ...(group.alternativeRules ?? []),
        ]) {
          for (const entry of rules?.categories ?? []) {
            if (!entry.majorCategory) continue;
            const ids = getCourseIdsFromCategory(
              annual,
              entry.majorCategory,
              entry.middleCategory,
              entry.minorCategory,
            );
            assert.ok(ids.length > 0, year + JSON.stringify(entry));
          }
        }
      }
  });

  test(`${file} で発展体育バスケットボールの春・秋を体育に各0.5単位だけ計上する`, () => {
    const records: UserCourseRecord[] = ["2334303", "2334313"].map((courseId, index) =>
      createTestRecord({
        id: courseId,
        courseId,
        courseName: `発展体育バスケットボール(${index ? "秋" : "春"})`,
        credits: 0.5,
        semester: index ? "fall" : "spring",
        year: 2026,
        grade: "A",
        category: "A",
      }),
    );
    const result = calculateRequirementStatus(requirements, records, catalog, master);
    const common = result.categoryStatuses.find((c) => c.categoryName === "基礎科目共通科目");
    const type = requirements.department === "工学システム学類" ? "required" : "elective";
    const sports = common?.subcategoryStatuses.find((s) => s.subcategoryType === type);
    const statuses = result.categoryStatuses.flatMap((category) =>
      category.subcategoryStatuses.flatMap((sub) => sub.groupStatuses),
    );
    assert.equal(sports?.earnedCredits, 1);
    assert.deepEqual(
      statuses
        .flatMap((entry) => entry.matchedCourses)
        .filter((course) => course.isPassed)
        .map((course) => course.courseId)
        .sort(),
      ["2334303", "2334313"],
    );
  });
}
