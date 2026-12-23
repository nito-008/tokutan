import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import {
  creditShortage,
  creditTotals,
  formatCreditPercentage,
  graduationChartCredits,
  hasUnmetBreakdown,
} from "../src/lib/requirements/credits";
import type { GraduationRequirements, UserCourseRecord } from "../src/types";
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

test("円グラフの未修得部分は履修中と残りの不足に重複なく分かれる", () => {
  const cases = [
    { earned: 0, required: 124, pending: 0, chartPending: 0, remaining: 124 },
    { earned: 100.5, required: 124, pending: 13, chartPending: 13, remaining: 10.5 },
    { earned: 100, required: 124, pending: 24, chartPending: 24, remaining: 0 },
    { earned: 100, required: 124, pending: 30, chartPending: 24, remaining: 0 },
    { earned: 124, required: 124, pending: 2, chartPending: 0, remaining: 0 },
    { earned: 126, required: 124, pending: 2, chartPending: 0, remaining: 0 },
    { earned: 0, required: 0, pending: 2, chartPending: 0, remaining: 0 },
    { earned: 0.7, required: 0.8, pending: 0.1, chartPending: 0.1, remaining: 0 },
  ];
  for (const { earned, required, pending, chartPending, remaining } of cases) {
    const chart = graduationChartCredits({
      earnedCredits: earned,
      requiredCredits: required,
      inProgressCredits: pending,
    });
    assert.deepEqual(chart, { inProgressCredits: chartPending, remainingCredits: remaining });
    assert.ok(chart.inProgressCredits >= 0 && chart.inProgressCredits <= pending);
    assert.ok(chart.remainingCredits >= 0);
    const difference =
      chart.inProgressCredits + chart.remainingCredits - Math.max(0, required - earned);
    assert.ok(Math.abs(difference) <= required * Number.EPSILON);
  }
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
  assert.equal(hasUnmetBreakdown({ ...base, matchedCourses: [pending] }), false);
  assert.equal(hasUnmetBreakdown({ ...group, inProgressCredits: 0 }), false);
});
