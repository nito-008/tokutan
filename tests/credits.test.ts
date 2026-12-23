import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import {
  creditShortage,
  creditTotals,
  formatCreditPercentage,
  hasUnmetBreakdown,
  requirementShortage,
} from "../src/lib/requirements/credits";
import { effectiveCredits } from "../src/lib/requirements/display";
import type { GraduationRequirements, RequirementStatus, UserCourseRecord } from "../src/types";
import { catalog, master } from "./catalog";

test("必要単位または修得単位が0なら達成率は0%になる", () => {
  assert.equal(formatCreditPercentage(1, 0), "0%");
  assert.equal(formatCreditPercentage(0, 4), "0%");
});

test("未達の割合は100%に丸めず、100%を超えた割合も表示する", () => {
  assert.equal(formatCreditPercentage(124.5, 125), "99.6%");
  assert.equal(formatCreditPercentage(999.9, 1000), "99.9%");
  assert.equal(formatCreditPercentage(14, 6), "233.3%");
});

test("必修・選択・自由の合計上限は、全区分の上限が定まり下限を超える場合だけ設定する", () => {
  const date = "2026-01-01T00:00:00.000Z";
  const cases = [
    { electiveMax: 3, freeMax: 2, expectedMax: 7 },
    { electiveMax: undefined, freeMax: 2, expectedMax: undefined },
    { electiveMax: 3, freeMax: undefined, expectedMax: undefined },
    { electiveMax: 1, freeMax: 0, expectedMax: undefined },
  ];
  for (const { electiveMax, freeMax, expectedMax } of cases) {
    const requirements: GraduationRequirements = {
      id: "requ_example",
      year: 2024,
      department: "学類",
      totalCredits: 3,
      version: "1.0.0",
      createdAt: date,
      updatedAt: date,
      categories: [
        {
          id: "ctgy_example",
          name: "専門科目",
          subcategories: [
            {
              id: "sbct_core",
              type: "required",
              groups: [{ id: "grup_core", requiredCredits: 2 }],
            },
            {
              id: "sbct_elective",
              type: "elective",
              minCredits: 1,
              maxCredits: electiveMax,
              groups: [{ id: "grup_elective", minCredits: 1, maxCredits: 3 }],
            },
            {
              id: "sbct_free",
              type: "free",
              minCredits: 0,
              maxCredits: freeMax,
              groups: [{ id: "grup_free", maxCredits: 2 }],
            },
          ],
        },
      ],
    };
    const [status] = calculateRequirementStatus(requirements, [], {}, {}).categoryStatuses;
    assert.equal(status.requiredCredits, 3);
    assert.equal(status.maxCredits, expectedMax);
  }
});

test("履修中の単位は必修計と選択計に配分され、修得済み単位には含まれない", () => {
  const requirements: GraduationRequirements = JSON.parse(
    readFileSync("public/data/requirements/2024-esys-ies.json", "utf8"),
  );
  const records = ["FG29213", "FG21261", "2211273"].map((id): UserCourseRecord => {
    const course = catalog[2026].find((course) => course.id === id);
    assert.ok(course);
    return {
      id,
      courseId: id,
      courseName: course.name,
      credits: course.credits,
      year: 2026,
      category: "C",
      semester: "full",
      grade: "履修中",
      isPassed: false,
      isInProgress: true,
    };
  });
  const totals = creditTotals(calculateRequirementStatus(requirements, records, catalog, master));
  assert.deepEqual(
    totals.map((total) => total.inProgressCredits),
    [6.5, 2, 8.5],
  );
  assert.deepEqual(
    totals.map((total) => total.earnedCredits),
    [0, 0, 0],
  );
});

test("履修中の単位を差し引き、下限のない区分や端数誤差は不足にしない", () => {
  const credits = { earnedCredits: 1, inProgressCredits: 2, requiredCredits: 4 };
  assert.equal(creditShortage(credits), 1);
  assert.equal(creditShortage({ ...credits, requiredCredits: 3 }), 0);
  assert.equal(creditShortage({ ...credits, requiredCredits: 0 }), 0);
  assert.equal(
    creditShortage({ earnedCredits: 0.7, inProgressCredits: 0.1, requiredCredits: 0.8 }),
    0,
  );
});

test("有効単位は必要単位を上限とし、超過分は余剰になる", () => {
  const cases = [
    [0, 0, 124, 0, 0, 124, 0],
    [100.5, 13, 124, 100.5, 13, 10.5, 0],
    [100, 24, 124, 100, 24, 0, 0],
    [100, 30, 124, 100, 24, 0, 6],
    [124, 2, 124, 124, 0, 0, 2],
    [126, 2, 124, 124, 0, 0, 4],
    [0, 2, 0, 0, 0, 0, 2],
    [0.7, 0.1, 0.8, 0.7, 0.1, 0, 0],
  ] as const;
  for (const [
    earned,
    pending,
    required,
    effectiveEarned,
    effectivePending,
    remaining,
    surplus,
  ] of cases) {
    const status: RequirementStatus = {
      requirementsId: "requ_example",
      totalRequiredCredits: required,
      totalEarnedCredits: earned,
      totalInProgressCredits: pending,
      categoryStatuses: [
        {
          categoryId: "ctgy_free",
          categoryName: "自由科目",
          requiredCredits: 0,
          earnedCredits: earned,
          inProgressCredits: pending,
          isSatisfied: true,
          subcategoryStatuses: [],
        },
      ],
      isGraduationEligible: earned >= required,
      calculatedAt: "2026-01-01T00:00:00.000Z",
    };
    const effective = effectiveCredits(status);
    assert.ok(Math.abs(effective.earnedCredits - effectiveEarned) <= Number.EPSILON);
    assert.ok(Math.abs(effective.inProgressCredits - effectivePending) <= Number.EPSILON);
    assert.equal(effective.remainingCredits, remaining);
    assert.equal(effective.surplusCredits, surplus);
    assert.deepEqual(effective.categoryCredits, [effective.earnedCredits]);
  }
});

test("各区分の下限に必要な有効単位を先に確保し、残りは定義順に配分する", () => {
  const effective = effectiveCredits({
    requirementsId: "requ_example",
    totalRequiredCredits: 8,
    totalEarnedCredits: 12,
    totalInProgressCredits: 0,
    categoryStatuses: [
      { name: "A", required: 2, earned: 5 },
      { name: "B", required: 3, earned: 4 },
      { name: "C", required: 1, earned: 3 },
    ].map(({ name, required, earned }) => ({
      categoryId: `ctgy_${name}`,
      categoryName: name,
      requiredCredits: required,
      earnedCredits: earned,
      inProgressCredits: 0,
      isSatisfied: true,
      subcategoryStatuses: [],
    })),
    isGraduationEligible: true,
    calculatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.deepEqual(effective, {
    earnedCredits: 8,
    inProgressCredits: 0,
    remainingCredits: 0,
    surplusCredits: 4,
    categoryCredits: [4, 3, 1],
  });
});

test("数値上は足りていても、指定科目や下位要件に不足が残っていれば内訳が未達になる", () => {
  const base = { requiredCredits: 2, earnedCredits: 2, inProgressCredits: 1, isSatisfied: false };
  const group = { ...base, groupId: "grup_example", matchedCourses: [], earnedCredits: 1 };
  assert.equal(hasUnmetBreakdown({ ...base, groupStatuses: [group] }), false);
  assert.equal(
    hasUnmetBreakdown({ ...base, groupStatuses: [{ ...group, inProgressCredits: 0 }] }),
    true,
  );

  const unregisteredCourse = {
    courseId: "example",
    courseName: "必修科目",
    credits: 1,
    grade: "",
    isPassed: false,
    isInProgress: false,
    isUnregistered: true,
  };
  assert.equal(hasUnmetBreakdown({ ...base, matchedCourses: [unregisteredCourse] }), true);
  const failed = { ...unregisteredCourse, grade: "D", isUnregistered: false };
  assert.equal(hasUnmetBreakdown({ ...base, matchedCourses: [failed] }), true);
  const pending = { ...failed, grade: "履修中", isInProgress: true };
  const named = { ...base, matchedCourses: [pending], namedInProgressCredits: pending.credits };
  assert.equal(hasUnmetBreakdown(named), false);
  assert.equal(requirementShortage(named), 0);
  assert.equal(requirementShortage(named, false), pending.credits);
  assert.equal(hasUnmetBreakdown({ ...group, inProgressCredits: 0 }), false);
});
