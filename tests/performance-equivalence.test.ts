import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequirementCalculator } from "../src/lib/calculator/requirements";
import {
  recommendationCandidates,
  recommendCourses,
} from "../src/lib/requirements/recommendations";
import {
  majorLabels,
  scenarioRecords,
  type Major,
  type Scenario,
} from "../src/stories/enrollments";
import type { RequirementStatus, UserCourseRecord } from "../src/types";
import { catalog, createCatalogRecord, master } from "./catalog";
import { createTestRequirement, createTestRecord, loadBundledRequirement } from "./helpers";

const scenarios: Record<Scenario, true> = {
  empty: true,
  inProgress: true,
  onTrack: true,
  shortTotal: true,
  missingRequired: true,
  pendingRequired: true,
  recognized: true,
  provisional: true,
  complete: true,
  completeWithPending: true,
  surplus: true,
};

/** @param status 判定結果
 * @returns 実行時刻以外の全フィールド */
function comparable(status: RequirementStatus) {
  return { ...status, calculatedAt: undefined };
}

for (const major of Object.keys(majorLabels) as Major[]) {
  const requirements = loadBundledRequirement(`2024-${major}.json`);
  const calculator = createRequirementCalculator(requirements, catalog, master);
  for (const scenario of [...Object.keys(scenarios), "mixed"] as (Scenario | "mixed")[]) {
    test(`${major} ${scenario} の全推薦候補で差分判定と全件判定が一致する`, () => {
      const rows =
        scenario === "mixed"
          ? [
              ...scenarioRecords(catalog, major, "recognized"),
              createCatalogRecord(2026, "GB19948", "D"),
            ]
          : scenarioRecords(catalog, major, scenario);
      const projected = rows.map((c) =>
        c.isInProgress ? { ...c, isPassed: true, isInProgress: false } : c,
      );
      const { baseline, simulate } = calculator.createSimulationEvaluator(projected);
      assert.deepEqual(comparable(baseline), comparable(calculator.evaluate(projected)));
      const sections = [
        ...recommendationCandidates(requirements, projected, catalog, calculator, baseline),
      ];
      const candidates = new Set(sections.flatMap((s) => s.eligible.map((c) => c.course)));
      const recommendations = recommendCourses(requirements, rows, catalog, master);
      if (baseline.isGraduationEligible || baseline.isProvisionallyEligible)
        assert.deepEqual(recommendations, []);
      else {
        assert.deepEqual(
          recommendations.map(({ label, missingCredits }) => ({ label, missingCredits })),
          sections.map(({ shortage: { label, missingCredits } }) => ({ label, missingCredits })),
        );
        for (const [i, { courses }] of recommendations.entries()) {
          const order = sections[i].eligible.map((c) => c.course);
          assert.deepEqual(
            order.filter((c) => courses.includes(c)),
            courses,
          );
          assert.ok(courses.length <= 3);
        }
      }
      const additions: UserCourseRecord[] = [...candidates].map((c) => ({
        ...createCatalogRecord(calculator.year!, c.id),
        courseName: c.name,
        credits: c.credits,
      }));
      // 不足がない場合も、既存の配分を変え得る科目を確認する。
      for (const c of scenarioRecords(catalog, major, "complete")) additions.push(c);
      for (const record of additions) {
        const added = { ...record, id: `recommendation:${record.courseId}` };
        assert.deepEqual(
          comparable(simulate(added)),
          comparable(calculator.evaluate([...projected, added])),
          added.courseId,
        );
      }
    });
  }
}

const elective = createTestRequirement(1, {
  id: "s",
  type: "elective",
  minCredits: 1,
  groups: [{ id: "g", maxCredits: 1, includeRules: { prefixes: ["X"] } }],
});
const passed = createTestRecord({
  id: "passed",
  courseId: "X1",
  courseName: "必修演習",
  credits: 1,
  grade: "A",
  category: "A",
  year: 2024,
});

/** @param requirements 判定する卒業要件
 * @param rows 追加前の履修記録
 * @param added 新たに修得した科目
 * @returns 全件判定と照合した追加前後の判定 */
function checkSimulation(
  requirements: typeof elective,
  rows: UserCourseRecord[],
  added: UserCourseRecord,
) {
  const calculator = createRequirementCalculator(
    requirements,
    {
      2024: [
        { id: "X1", name: "必修演習", credits: 1 },
        { id: "X2", name: "演習", credits: 1 },
        { id: "Y2", name: "演習", credits: 1 },
      ],
    },
    {},
  );
  const { baseline, simulate } = calculator.createSimulationEvaluator(rows);
  const result = simulate(added);
  assert.deepEqual(comparable(baseline), comparable(calculator.evaluate(rows)));
  assert.deepEqual(comparable(result), comparable(calculator.evaluate([...rows, added])));
  return { baseline, result };
}

test("0単位科目が混在しても追加順によらず有単位科目だけを算入する", () => {
  const zero = { ...passed, id: "zero", courseId: "X0", courseName: "実習", credits: 0 };
  for (const [first, second] of [
    [zero, passed],
    [passed, zero],
  ]) {
    const { result } = checkSimulation(elective, [first], second);
    assert.equal(result.totalEarnedCredits, 1);
    assert.deepEqual(
      result.unmatchedCourses?.map((c) => c.courseId),
      [zero.courseId],
    );
  }
});

test("選択上限に達すると確定科目が曖昧な認定科目を押し出す", () => {
  const recognized = createTestRecord({
    ...passed,
    id: "recognized",
    courseId: "",
    courseName: "演習",
    grade: "認",
  });
  const { baseline, result } = checkSimulation(elective, [recognized], passed);
  assert.ok(baseline.isProvisionallyEligible);
  assert.ok(result.isGraduationEligible);
  assert.deepEqual(
    result.unmatchedCourses?.map((c) => c.courseId),
    [recognized.courseId],
  );
});

test("指定必修で同名の別番号の合格科目で不合格科目を置き換える", () => {
  const required = createTestRequirement(1, {
    id: "s",
    type: "required",
    groups: [{ id: "g", courseCredits: [1], includeRules: { courseNames: [passed.courseName] } }],
  });
  const failed = createTestRecord({ ...passed, id: "failed", courseId: "X3", grade: "D" });
  const { baseline, result } = checkSimulation(required, [failed], passed);
  assert.deepEqual(baseline.unmatchedCourses, []);
  assert.equal(baseline.isGraduationEligible, false);
  assert.ok(result.isGraduationEligible);
  assert.deepEqual(
    result.unmatchedCourses?.map((c) => c.courseId),
    [failed.courseId],
  );
});
