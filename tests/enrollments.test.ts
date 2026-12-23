import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import {
  type Credits,
  creditShortage,
  creditTotals,
  hasUnmetBreakdown,
  requirementShortage,
  reviewCourses,
} from "../src/lib/requirements/credits";
import {
  displayAssessment,
  effectiveCredits,
  graduationSummary,
} from "../src/lib/requirements/display";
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
    const totals = creditTotals(status);
    const effective = effectiveCredits(status);
    const { earnedCredits, inProgressCredits, remainingCredits, surplusCredits, categoryCredits } =
      effective;
    assert.ok(earnedCredits >= 0 && earnedCredits <= status.totalEarnedCredits);
    assert.ok(inProgressCredits >= 0 && inProgressCredits <= status.totalInProgressCredits);
    assert.ok(remainingCredits >= 0 && surplusCredits >= 0);
    for (const category of status.categoryStatuses) {
      const breakdown = category.subcategoryStatuses.reduce(
        (sum, sub) => sum + requirementShortage(sub),
        0,
      );
      assert.equal(requirementShortage(category), breakdown);
      for (const sub of category.subcategoryStatuses) {
        const groups = sub.groupStatuses.reduce(
          (sum, group) => sum + requirementShortage(group),
          0,
        );
        assert.equal(requirementShortage(sub), Math.max(creditShortage(sub), groups));
      }
    }
    const totalShortage = requirementShortage(totals[2]);
    assert.equal(totalShortage, graduationSummary(status).remainingCredits);
    assert.equal(remainingCredits, Math.min(status.totalRequiredCredits, totalShortage));
    assert.equal(earnedCredits + inProgressCredits + remainingCredits, status.totalRequiredCredits);
    assert.equal(
      earnedCredits + inProgressCredits + surplusCredits,
      status.totalEarnedCredits + status.totalInProgressCredits,
    );
    assert.equal(categoryCredits.length, status.categoryStatuses.length);
    assert.equal(
      categoryCredits.reduce((sum, credits) => sum + credits, 0),
      earnedCredits,
    );
    assert.ok(
      categoryCredits.every(
        (credits, index) => credits >= 0 && credits <= status.categoryStatuses[index].earnedCredits,
      ),
    );
    return {
      input: { requirements, records, catalog, master },
      status,
      effective,
      totals,
      matched: status.categoryStatuses.flatMap((category) =>
        category.subcategoryStatuses.flatMap((sub) => sub.matchedCourses),
      ),
    };
  }

  test(`${major} は未履修、履修途中、合計単位不足を判定できる`, () => {
    const empty = evaluate("empty");
    assert.equal(empty.status.totalEarnedCredits, 0);
    assert.equal(empty.status.totalInProgressCredits, 0);
    assert.equal(empty.status.isGraduationEligible, false);

    const inProgress = evaluate("inProgress");
    assert.ok(inProgress.status.totalEarnedCredits > 0);
    assert.ok(inProgress.matched.some((course) => course.grade === "D"));
    assert.ok(inProgress.status.totalInProgressCredits > 0);
    assert.ok(creditShortage(inProgress.totals[2]) > 0);

    const shortTotal = evaluate("shortTotal");
    assert.ok(shortTotal.status.categoryStatuses.every((category) => category.isSatisfied));
    assert.equal(shortTotal.status.isGraduationEligible, false);
    assert.ok(creditShortage(shortTotal.totals[2]) > 0);
    assert.deepEqual(graduationSummary(shortTotal.status), {
      remainingCredits:
        shortTotal.status.totalRequiredCredits - shortTotal.status.totalEarnedCredits,
      eligible: false,
      projected: false,
    });
  });

  test(`${major} は履修中の単位による卒業見込みと非表示時の不足を判定できる`, () => {
    const onTrack = evaluate("onTrack");
    assert.ok(onTrack.status.totalInProgressCredits > 0);
    assert.equal(onTrack.status.isGraduationEligible, false);
    assert.deepEqual(onTrack.totals.map(creditShortage), [0, 0, 0]);
    assert.ok(onTrack.totals.every((total) => !hasUnmetBreakdown(total)));
    assert.equal(onTrack.status.totalEarnedCredits + onTrack.status.totalInProgressCredits, 125);
    assert.deepEqual(graduationSummary(onTrack.status), {
      remainingCredits: 0,
      eligible: false,
      projected: true,
    });
    const hiddenOnTrack = displayAssessment(onTrack, false).status;
    assert.deepEqual(graduationSummary(hiddenOnTrack), {
      remainingCredits: onTrack.status.totalInProgressCredits,
      eligible: false,
      projected: false,
    });
    const hiddenEffective = effectiveCredits(hiddenOnTrack);
    assert.equal(onTrack.effective.earnedCredits, hiddenEffective.earnedCredits);
    assert.equal(onTrack.effective.inProgressCredits, onTrack.status.totalInProgressCredits);
    assert.equal(hiddenEffective.inProgressCredits, 0);
    assert.equal(hiddenEffective.remainingCredits, onTrack.effective.inProgressCredits);
  });

  test(`${major} は合計単位を満たしても指定必修の未履修と履修中を区別する`, () => {
    const missingRequired = evaluate("missingRequired");
    assert.equal(missingRequired.status.totalEarnedCredits, 125);
    assert.equal(missingRequired.status.isGraduationEligible, false);
    assert.ok(creditShortage(missingRequired.totals[0]) > 0);
    assert.equal(missingRequired.effective.earnedCredits, 124);
    assert.equal(missingRequired.effective.remainingCredits, 1);
    assert.equal(missingRequired.effective.surplusCredits, 1);
    assert.deepEqual(graduationSummary(missingRequired.status), {
      remainingCredits: 1,
      eligible: false,
      projected: false,
    });
    const recordsWithPending = missingRequired.input.records.map((record, index) =>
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

    const pendingRequired = evaluate("pendingRequired");
    assert.equal(pendingRequired.status.totalEarnedCredits, 125);
    assert.equal(pendingRequired.status.totalInProgressCredits, 1);
    assert.equal(pendingRequired.effective.earnedCredits, 124);
    assert.equal(pendingRequired.effective.inProgressCredits, 1);
    assert.equal(pendingRequired.effective.remainingCredits, 0);
    assert.equal(pendingRequired.effective.surplusCredits, 1);
    assert.deepEqual(graduationSummary(pendingRequired.status), {
      remainingCredits: 0,
      eligible: false,
      projected: true,
    });
    assert.deepEqual(graduationSummary(displayAssessment(pendingRequired, false).status), {
      remainingCredits: 1,
      eligible: false,
      projected: false,
    });
  });

  test(`${major} は認定の確定分と仮算入を区別して卒業判定する`, () => {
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
    assert.deepEqual(graduationSummary(provisionalComplete.status), {
      remainingCredits: 0,
      eligible: true,
      projected: false,
    });
  });

  test(`${major} は修得済みで卒業要件を満たした場合に追加履修中と余剰を判定する`, () => {
    const complete = evaluate("complete");
    assert.equal(complete.status.totalEarnedCredits, 125);
    assert.ok(complete.status.isGraduationEligible);
    assert.ok(complete.totals.every((total) => reviewCourses(total).length === 0));
    assert.deepEqual(graduationSummary(complete.status), {
      remainingCredits: 0,
      eligible: true,
      projected: false,
    });

    const completeWithPending = evaluate("completeWithPending");
    assert.ok(completeWithPending.status.totalInProgressCredits > 0);
    assert.equal(completeWithPending.effective.earnedCredits, 125);
    assert.equal(completeWithPending.effective.inProgressCredits, 0);
    for (const on of [true, false]) {
      assert.deepEqual(graduationSummary(displayAssessment(completeWithPending, on).status), {
        remainingCredits: 0,
        eligible: true,
        projected: false,
      });
    }

    const surplus = evaluate("surplus");
    assert.ok(surplus.status.totalEarnedCredits > 125);
    assert.ok(surplus.status.isGraduationEligible);
    assert.equal(surplus.effective.earnedCredits, 125);
  });
}

test("主専攻の切り替えで選択が上限に達しても、必修と選択の指定科目群の不足はそれぞれ残る", () => {
  const requirements: GraduationRequirements = JSON.parse(
    readFileSync("public/data/requirements/2024-esys-eme.json", "utf8"),
  );
  const records = scenarioRecords(catalog, "esys-ies", "complete");
  const status = calculateRequirementStatus(requirements, records, catalog, master);
  const [professional] = status.categoryStatuses;
  const [required, elective] = professional.subcategoryStatuses;
  assert.equal(elective.earnedCredits, elective.maxCredits);
  assert.equal(creditShortage(elective), 0);
  const requiredGap = creditShortage(required);
  const groupGap = elective.groupStatuses.reduce((sum, group) => sum + creditShortage(group), 0);
  assert.ok(requiredGap > 0 && groupGap > 0);
  assert.equal(requirementShortage(elective), groupGap);
  assert.ok(creditShortage(professional) < requiredGap + groupGap);
  assert.equal(requirementShortage(professional), requiredGap + groupGap);
  assert.equal(graduationSummary(status).remainingCredits, requiredGap + groupGap);
});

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
  assert.equal(effectiveCredits(hidden.status).inProgressCredits, 0);
  const expected = calculateRequirementStatus(requirements, completedRecords, catalog, master);
  assert.deepEqual(creditTotals(hidden.status), creditTotals(expected));
  assert.equal(displayAssessment(hidden, false), hidden);
  assert.equal(displayAssessment(assessment, true), assessment);
  assert.deepEqual(records, originalRecords);
  assert.ok(status.totalInProgressCredits > 0);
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
    const [required, elective] = status.categoryStatuses;
    assert.equal(required.requiredCredits, 2);
    assert.equal(required.isSatisfied, false);
    assert.equal(creditShortage(required), 0);
    assert.equal(requirementShortage(required.subcategoryStatuses[0].groupStatuses[0]), 2);
    assert.equal(requirementShortage(required), 2);
    assert.equal(requirementShortage(elective), expected - 2);
    assert.deepEqual(graduationSummary(status), {
      remainingCredits: expected,
      eligible: false,
      projected: false,
    });
  }
});

test("任意の必修が履修中でも、修得済みの有効単位は表示切替で変わらない", () => {
  const date = "2026-01-01T00:00:00.000Z";
  const requirements: GraduationRequirements = {
    id: "requ_example",
    department: "学類",
    year: 2024,
    totalCredits: 3,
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
                includeRules: { courseNames: ["指定科目"], prefixes: ["A"] },
                courseCredits: [1],
              },
            ],
          },
        ],
      },
      {
        id: "ctgy_free",
        name: "自由区分",
        subcategories: [
          {
            id: "sbct_free",
            type: "free",
            minCredits: 0,
            groups: [{ id: "grup_free", includeRules: { prefixes: ["B"] } }],
          },
        ],
      },
    ],
  };
  const records = (
    [
      { id: "A1", name: "任意の必修科目", credits: 2, grade: "履修中" },
      { id: "B1", name: "自由科目", credits: 1, grade: "A" },
    ] as const
  ).map(({ id, name, credits, grade }): UserCourseRecord => ({
    id,
    courseId: id,
    courseName: name,
    credits,
    year: 2024,
    semester: "full",
    grade,
    category: "A",
    isPassed: grade === "A",
    isInProgress: grade === "履修中",
  }));
  const assessment = {
    input: { requirements, records, catalog: {}, master: {} },
    status: calculateRequirementStatus(requirements, records, {}, {}),
  };
  const [required] = assessment.status.categoryStatuses;
  assert.equal(requirementShortage(required), 1);
  assert.equal(requirementShortage(required, false), 2);
  assert.deepEqual(effectiveCredits(assessment.status), {
    earnedCredits: 1,
    inProgressCredits: 1,
    remainingCredits: 1,
    surplusCredits: 1,
    categoryCredits: [0, 1],
  });
  assert.deepEqual(effectiveCredits(displayAssessment(assessment, false).status), {
    earnedCredits: 1,
    inProgressCredits: 0,
    remainingCredits: 2,
    surplusCredits: 0,
    categoryCredits: [0, 1],
  });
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
