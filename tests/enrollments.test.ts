import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import {
  type Credits,
  creditShortage,
  creditTotals,
  hasUnmetBreakdown,
  reviewCourses,
} from "../src/lib/requirements/credits";
import { displayAssessment, graduationSummary } from "../src/lib/requirements/display";
import {
  majorLabels,
  scenarioRecords,
  type Major,
  type Scenario,
} from "../src/stories/enrollments";
import type { GraduationRequirements, UserCourseRecord } from "../src/types";
import { catalog, master } from "./catalog";

for (const major of Object.keys(majorLabels) as Major[]) {
  const requirements: GraduationRequirements = JSON.parse(
    readFileSync(`public/data/requirements/2024-${major}.json`, "utf8"),
  );

  /** @returns Storybookに渡す架空データを本体の判定で集計した結果 */
  function evaluate(scenario: Scenario) {
    const records = scenarioRecords(catalog, major, scenario);
    assert.equal(new Set(records.map((record) => record.id)).size, records.length);
    const status = calculateRequirementStatus(requirements, records, catalog, master);
    return {
      status,
      totals: creditTotals(status),
      matched: status.categoryStatuses.flatMap((category) =>
        category.subcategoryStatuses.flatMap((sub) => sub.matchedCourses),
      ),
    };
  }

  test(`${major} のStorybookで9つの異なる履修状況を確認できる`, () => {
    const empty = evaluate("empty");
    assert.equal(empty.status.totalEarnedCredits, 0);
    assert.equal(empty.status.totalInProgressCredits, 0);
    assert.equal(empty.status.isGraduationEligible, false);

    const inProgress = evaluate("inProgress");
    assert.ok(inProgress.status.totalEarnedCredits > 0);
    assert.ok(inProgress.matched.some((course) => course.grade === "D"));
    assert.ok(inProgress.status.totalInProgressCredits > 0);
    assert.ok(creditShortage(inProgress.totals[2]) > 0);

    const onTrack = evaluate("onTrack");
    assert.ok(onTrack.status.totalInProgressCredits > 0);
    assert.equal(onTrack.status.isGraduationEligible, false);
    assert.deepEqual(onTrack.totals.map(creditShortage), [0, 0, 0]);
    assert.ok(onTrack.totals.every((total) => !hasUnmetBreakdown(total)));
    assert.equal(onTrack.status.totalEarnedCredits + onTrack.status.totalInProgressCredits, 125);

    const shortTotal = evaluate("shortTotal");
    assert.ok(shortTotal.status.categoryStatuses.every((category) => category.isSatisfied));
    assert.equal(shortTotal.status.isGraduationEligible, false);
    assert.ok(creditShortage(shortTotal.totals[2]) > 0);

    const missingRequired = evaluate("missingRequired");
    assert.equal(missingRequired.status.totalEarnedCredits, 125);
    assert.equal(missingRequired.status.isGraduationEligible, false);
    assert.ok(creditShortage(missingRequired.totals[0]) > 0);

    const recognized = evaluate("recognized");
    const accepted = recognized.matched.filter(
      (course) => course.grade === "認" && !course.needsReview,
    );
    const provisional = recognized.matched.filter((course) => course.needsReview);
    assert.ok(accepted.length > 1);
    assert.ok(provisional.length > 0);
    assert.ok([...accepted, ...provisional].every((course) => !course.courseId));
    assert.equal(
      recognized.status.unmatchedCourses?.filter((course) => course.grade === "認").length,
      2,
    );
    assert.equal(recognized.status.isGraduationEligible, false);
    assert.ok(!recognized.status.isProvisionallyEligible);

    const provisionalComplete = evaluate("provisional");
    assert.equal(provisionalComplete.status.totalEarnedCredits, 125);
    assert.equal(provisionalComplete.status.isGraduationEligible, false);
    assert.equal(provisionalComplete.status.isProvisionallyEligible, true);
    assert.ok(provisionalComplete.totals.every((total) => total.isSatisfied));
    assert.ok(provisionalComplete.matched.some((course) => course.needsReview));

    const complete = evaluate("complete");
    assert.equal(complete.status.totalEarnedCredits, 125);
    assert.ok(complete.status.isGraduationEligible);
    assert.ok(complete.totals.every((total) => reviewCourses(total).length === 0));

    const surplus = evaluate("surplus");
    assert.ok(surplus.status.totalEarnedCredits > 125);
    assert.ok(surplus.status.isGraduationEligible);
  });
}

test("履修中表示を切り替えても元の記録を保持し、非表示時だけ履修中を除いて再判定する", () => {
  const requirements: GraduationRequirements = JSON.parse(
    readFileSync("public/data/requirements/2024-esys-ies.json", "utf8"),
  );
  const records = scenarioRecords(catalog, "esys-ies", "inProgress");
  const originalRecords = structuredClone(records);
  const input = { requirements, records, catalog, master };
  const status = calculateRequirementStatus(requirements, records, catalog, master);
  const assessment = { input, status };
  const visible = displayAssessment(assessment, true);
  assert.equal(visible, assessment);

  const hidden = displayAssessment(assessment, false);
  const completedRecords = records.filter((record) => !record.isInProgress);
  assert.deepEqual(hidden.input.records, completedRecords);
  assert.ok(hidden.input.records.some((record) => record.grade === "D"));
  assert.equal(hidden.status.totalInProgressCredits, 0);
  const expected = calculateRequirementStatus(requirements, completedRecords, catalog, master);
  assert.deepEqual(creditTotals(hidden.status), creditTotals(expected));
  assert.equal(displayAssessment(hidden, false), hidden);
  assert.equal(displayAssessment(assessment, true), assessment);
  assert.deepEqual(records, originalRecords);
  assert.ok(status.totalInProgressCredits > 0);
});

test("卒業の見込み、内訳不足、卒業要件の充足を区別する", () => {
  const requirements: GraduationRequirements = JSON.parse(
    readFileSync("public/data/requirements/2024-esys-ies.json", "utf8"),
  );
  const assess = (scenario: Scenario) => {
    const records = scenarioRecords(catalog, "esys-ies", scenario);
    return {
      input: { requirements, records, catalog, master },
      status: calculateRequirementStatus(requirements, records, catalog, master),
    };
  };
  const onTrack = assess("onTrack");
  assert.deepEqual(graduationSummary(onTrack.status), {
    remainingCredits: 0,
    eligible: false,
    projected: true,
  });
  assert.deepEqual(graduationSummary(displayAssessment(onTrack, false).status), {
    remainingCredits: onTrack.status.totalInProgressCredits,
    eligible: false,
    projected: false,
  });
  const missing = assess("missingRequired");
  assert.deepEqual(graduationSummary(missing.status), {
    remainingCredits: 1,
    eligible: false,
    projected: false,
  });
  const recordsWithPending = missing.input.records.map((record, index) =>
    index === 0
      ? { ...record, grade: "履修中" as const, isPassed: false, isInProgress: true }
      : record,
  );
  const missingWithPending = calculateRequirementStatus(
    requirements,
    recordsWithPending,
    catalog,
    master,
  );
  assert.ok(missingWithPending.totalInProgressCredits > 0);
  assert.deepEqual(graduationSummary(missingWithPending), {
    remainingCredits: 1,
    eligible: false,
    projected: false,
  });
  assert.deepEqual(graduationSummary(assess("shortTotal").status), {
    remainingCredits: 9,
    eligible: false,
    projected: false,
  });
  for (const scenario of ["complete", "provisional"] as const) {
    assert.deepEqual(graduationSummary(assess(scenario).status), {
      remainingCredits: 0,
      eligible: true,
      projected: false,
    });
  }
});

test("指定必修と複数の科目群の不足を合計し、各区分の下限と重複させない", () => {
  const records: UserCourseRecord[] = [
    {
      id: "failed",
      courseId: "A1",
      courseName: "指定科目A",
      credits: 1,
      year: 2024,
      semester: "full",
      grade: "D",
      category: "A",
      isPassed: false,
      isInProgress: false,
    },
    {
      id: "passed",
      courseId: "A3",
      courseName: "選択必修科目",
      credits: 2,
      year: 2024,
      semester: "full",
      grade: "A",
      category: "A",
      isPassed: true,
      isInProgress: false,
    },
  ];
  const date = "2026-01-01T00:00:00.000Z";
  for (const { minCredits, expected } of [
    { minCredits: 2, expected: 5 },
    { minCredits: 4, expected: 6 },
  ]) {
    const requirements: GraduationRequirements = {
      id: "requ_example",
      department: "学類",
      year: 2024,
      totalCredits: 5,
      version: "1.0.0",
      createdAt: date,
      updatedAt: date,
      categories: [
        {
          id: "ctgy_required",
          name: "必修区分",
          subcategories: [
            {
              id: "sbct_required",
              type: "required",
              groups: [
                {
                  id: "grup_required",
                  requiredCredits: 2,
                  includeRules: {
                    courseNames: ["指定科目A", "指定科目B"],
                    prefixes: ["A"],
                  },
                  courseCredits: [1, 1],
                },
              ],
            },
          ],
        },
        {
          id: "ctgy_elective",
          name: "選択区分",
          subcategories: [
            {
              id: "sbct_elective",
              type: "elective",
              minCredits,
              groups: [
                { id: "grup_b", minCredits: 2, includeRules: { prefixes: ["B"] } },
                { id: "grup_c", minCredits: 1, includeRules: { prefixes: ["C"] } },
              ],
            },
          ],
        },
      ],
    };
    const status = calculateRequirementStatus(requirements, records, {}, {});
    assert.equal(status.totalEarnedCredits, 2);
    assert.equal(status.categoryStatuses[0].requiredCredits, 2);
    assert.equal(status.categoryStatuses[0].isSatisfied, false);
    assert.deepEqual(graduationSummary(status), {
      remainingCredits: expected,
      eligible: false,
      projected: false,
    });
  }
});

test("仮算入科目は必修・選択の各計と、その科目を含む見出しで一度ずつ集計する", () => {
  const requirements: GraduationRequirements = JSON.parse(
    readFileSync("public/data/requirements/2024-esys-ies.json", "utf8"),
  );
  const records = [
    ["専門英語B", 1],
    ["電気回路", 2],
  ] as const;
  const courses = records.map(([courseName, credits]): UserCourseRecord => ({
    id: courseName,
    courseId: "",
    courseName,
    credits,
    year: 2026,
    semester: "full",
    grade: "認",
    category: "C",
    isPassed: true,
    isInProgress: false,
  }));
  const status = calculateRequirementStatus(requirements, courses, catalog, master);
  const categories = status.categoryStatuses;
  const subcategories = categories.flatMap((category) => category.subcategoryStatuses);
  const groups = subcategories.flatMap((subcategory) => subcategory.groupStatuses);
  const rows = (credits: Credits) =>
    reviewCourses(credits).map((course) => [course.courseName, course.credits]);
  const expected = [[records[0]], [records[1]]];
  assert.deepEqual(creditTotals(status).map(rows), [...expected, records]);
  assert.deepEqual(
    categories.map(rows).filter((row) => row.length),
    [records],
  );
  assert.deepEqual(
    subcategories.map(rows).filter((row) => row.length),
    expected,
  );
  assert.deepEqual(
    groups.map(rows).filter((row) => row.length),
    expected,
  );
});
