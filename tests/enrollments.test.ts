import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import { creditShortage, creditTotals, hasUnmetBreakdown } from "../src/lib/requirements/credits";
import {
  majorLabels,
  scenarioRecords,
  type Major,
  type Scenario,
} from "../src/stories/enrollments";
import type { GraduationRequirements } from "../src/types";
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

    const surplus = evaluate("surplus");
    assert.ok(surplus.status.totalEarnedCredits > 125);
    assert.ok(surplus.status.isGraduationEligible);
  });
}
