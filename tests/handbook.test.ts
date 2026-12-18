import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import {
  buildHandbook,
  creditGauge,
  formatPercentage,
  hasUnmetBreakdown,
} from "../src/lib/requirements/handbook";
import type { CourseTypeMasterNode } from "../src/lib/db/courseTypeMaster";
import type { GraduationRequirements, KdbCourse, UserCourseRecord } from "../src/types";
import { convertKdbCourse } from "../src/types/course";

const master: CourseTypeMasterNode[] = JSON.parse(
  readFileSync("public/data/course-types.json", "utf8"),
);
const catalog: KdbCourse[] = JSON.parse(readFileSync("public/data/kdb.json", "utf8"));
const courses = catalog.map(convertKdbCourse);

/**
 * @param courseId 公式KdBの科目番号
 * @param pending 履修中かどうか
 * @returns 体育や情報の分割欄を検証する履修例
 */
function record(courseId: string, pending = false): UserCourseRecord {
  const course = courses.find((course) => course.id === courseId);
  assert.ok(course);
  return {
    id: courseId,
    courseId,
    courseName: course.name,
    credits: course.credits,
    year: 2026,
    category: "C",
    semester: "full",
    grade: pending ? "履修中" : "A",
    isPassed: !pending,
    isInProgress: pending,
  };
}

for (const major of ["coins-software", "coins-isys", "coins-iim", "esys-ies", "esys-eme"]) {
  const definition: GraduationRequirements = JSON.parse(
    readFileSync(`public/data/requirements/2024-${major}.json`, "utf8"),
  );
  const esys = major.startsWith("esys");

  test(major + "の必修・選択の必要単位と共通必修4欄が履修要覧に一致する", () => {
    const ids = esys ? ["6116101", "6416102", "6516102"] : ["6124101", "6424102", "6524102"];
    const rows = ids.map((id) => record(id));
    if (major === "esys-ies")
      rows.push(record("FG29213", true), record("FG21261", true), record("2211273", true));
    const status = calculateRequirementStatus(definition, rows, courses, master);
    const { categories, totals } = buildHandbook(definition, status);
    assert.deepEqual(
      totals.map((t) => t.requiredCredits),
      esys ? [69, 56, 125] : [54, 71, 125],
    );
    assert.deepEqual(
      totals.map((t) => t.earnedCredits),
      [4, 0, 4],
    );
    const common = categories
      .find((c) => c.label === "共通科目")
      ?.columns.find((c) => c.type === "required");
    assert.deepEqual(
      common?.blocks.map((b) => [b.earnedCredits, b.requiredCredits]),
      [
        [0, 2],
        [0, esys ? 3 : 2],
        [0, 4],
        [4, 4],
      ],
    );
    assert.equal(common?.blocks.at(-1)?.isSatisfied, true);
    if (major === "esys-ies") {
      assert.deepEqual(
        totals.map((t) => t.inProgressCredits),
        [6.5, 2, 8.5],
      );
      const sports = common?.blocks[1];
      assert.ok(sports);
      assert.equal(sports.inProgressCredits, 0.5);
      assert.deepEqual(creditGauge(sports), {
        kind: "earned",
        achievementPercent: 0,
        percent: 0,
        pendingPercent: 50 / 3,
        missingCredits: 2.5,
        missingPercent: 250 / 3,
      });
      const pending = categories[0].columns[0].blocks.find((b) => b.inProgressCredits > 0);
      assert.equal(pending?.requiredCredits, 6);
      assert.equal(pending?.earnedCredits, 0);
      assert.equal(pending?.isSatisfied, false);
    }
  });

  test(major + "は要件に存在する列だけを修得0単位でも残す", () => {
    const status = calculateRequirementStatus(definition, [], courses, master);
    const { categories, columns, totals } = buildHandbook(definition, status);
    const both = ["required", "elective"];
    assert.deepEqual(
      categories.map((category) => category.columns.map((column) => column.type)),
      [both, esys ? ["required"] : both, both, ["elective"]],
    );
    assert.deepEqual(
      columns.map((column) => column.credits.requiredCredits),
      esys ? [25, 40, 31, 13, 1, 6] : [16, 34, 26, 26, 12, 1, 6],
    );
    assert.ok(columns.every((column) => column.credits.earnedCredits === 0));
    assert.deepEqual(
      totals.map((total) => total.label),
      ["必修", "選択", "合計"],
    );
  });
}

test("下限なしは上限の使用率を使い、分母なしは計算せず、下限超過は塗りだけ100%に留める", () => {
  const optional = {
    earnedCredits: 1,
    inProgressCredits: 4,
    requiredCredits: 0,
    isSatisfied: true,
  };
  assert.equal(creditGauge(optional), undefined);
  assert.equal(creditGauge({ ...optional, maxCredits: 0 }), undefined);
  assert.deepEqual(creditGauge({ ...optional, maxCredits: 4 }), {
    kind: "capacity",
    achievementPercent: 25,
    percent: 25,
    pendingPercent: 75,
    missingCredits: 0,
    missingPercent: 0,
  });
  assert.deepEqual(creditGauge({ ...optional, earnedCredits: 49, requiredCredits: 40 }), {
    kind: "complete",
    achievementPercent: 122.5,
    percent: 100,
    pendingPercent: 0,
    missingCredits: 0,
    missingPercent: 0,
  });
  assert.equal(
    creditGauge({ ...optional, requiredCredits: 1, isSatisfied: false })?.kind,
    "earned",
  );
});

test("履修中で下限を満たす欄や任意枠の空きは不足にしない", () => {
  const base = { earnedCredits: 1, inProgressCredits: 2, requiredCredits: 4, isSatisfied: false };
  assert.deepEqual(creditGauge(base), {
    kind: "earned",
    achievementPercent: 25,
    percent: 25,
    pendingPercent: 50,
    missingCredits: 1,
    missingPercent: 25,
  });
  for (const credits of [
    { ...base, requiredCredits: 3 },
    { ...base, requiredCredits: 0, maxCredits: 4, isSatisfied: true },
    { ...base, requiredCredits: 0.8, earnedCredits: 0.7, inProgressCredits: 0.1 },
  ]) {
    const gauge = creditGauge(credits);
    assert.equal(gauge?.missingCredits, 0);
    assert.equal(gauge?.missingPercent, 0);
  }
});

test("残り0.5単位を100%に丸めず、超過分も表示する", () => {
  assert.equal(formatPercentage((124.5 * 100) / 125), "99.6%");
  assert.equal(formatPercentage((14 * 100) / 6), "233.3%");
});

test("他の科目で合計が足りても、履修中で埋まらない条件だけが内訳未達となる", () => {
  const base = { requiredCredits: 2, earnedCredits: 2, inProgressCredits: 1, isSatisfied: false };
  const group = { ...base, groupId: "grup_example", matchedCourses: [], earnedCredits: 1 };
  assert.ok(!hasUnmetBreakdown({ ...base, groupStatuses: [group] }));
  assert.ok(hasUnmetBreakdown({ ...base, groupStatuses: [{ ...group, inProgressCredits: 0 }] }));
});
