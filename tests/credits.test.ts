import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import {
  creditShortage,
  creditTotals,
  formatCreditPercentage,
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
