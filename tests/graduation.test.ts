import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import { creditShortage, creditTotals, hasUnmetBreakdown } from "../src/lib/requirements/credits";
import { recommendCourses } from "../src/lib/requirements/recommendations";
import { examples } from "../src/stories/enrollments";
import type { GraduationRequirements, UserCourseRecord } from "../src/types";
import { catalog, master } from "./catalog";

const byId = new Map(catalog[2026].map((course) => [course.id, course]));

/**
 * @param courseId 公式KdBの科目番号
 * @returns 当該科目を修得したときの履修記録
 */
function passed(courseId: string): UserCourseRecord {
  const course = byId.get(courseId);
  assert.ok(course, `KdBで履修例の科目を確認してください: ${courseId}`);
  return {
    id: courseId,
    courseId,
    courseName: course.name,
    credits: course.credits,
    year: 2026,
    semester: "full",
    grade: "A",
    category: "A",
    isPassed: true,
    isInProgress: false,
  };
}

for (const [major, blocks] of Object.entries(examples)) {
  const requirements: GraduationRequirements = JSON.parse(
    readFileSync(`public/data/requirements/2024-${major}.json`, "utf8"),
  );
  const ids = blocks.join(" ").split(" ");
  const isCoins = major.startsWith("coins");
  const evaluate = (input: string[]) =>
    calculateRequirementStatus(requirements, input.map(passed), catalog, master);
  const expectedRanges = isCoins
    ? [
        [50, undefined],
        [52, undefined],
        [13, 17],
        [6, 10],
      ]
    : [
        [65, 74],
        [31, undefined],
        [14, 23],
        [6, 15],
      ];

  test(`${major} の区分ごとの必要単位数と上限は履修状況によらない`, () => {
    const pending = ids.map((id): UserCourseRecord => ({
      ...passed(id),
      grade: "履修中",
      isPassed: false,
      isInProgress: true,
    }));
    for (const result of [
      evaluate([]),
      evaluate(ids),
      calculateRequirementStatus(requirements, pending, catalog, master),
    ]) {
      assert.deepEqual(
        result.categoryStatuses.map((category) => [category.requiredCredits, category.maxCredits]),
        expectedRanges,
      );
    }
  });

  test(`${major} の卒業要件を満たす125単位を区分ごとに集計する`, () => {
    assert.equal(new Set(ids).size, ids.length);
    const result = evaluate(ids);
    assert.deepEqual(
      result.categoryStatuses.map((category) => category.earnedCredits),
      isCoins ? [50, 52, 13, 10] : [69, 31, 15, 10],
    );
    assert.equal(result.totalEarnedCredits, 125);
    assert.ok(result.categoryStatuses.every((category) => category.isSatisfied));
    assert.ok(result.isGraduationEligible);
  });

  const surplus = isCoins
    ? ["BB11211", "BB11251"]
    : ["BB11211", "BB11251", "1210221", "FG17031", "FG17061"];
  const minimumIds = ids.filter((id) => !surplus.includes(id));

  test(`${major} は各区分の下限を満たしても選択計と合計が不足する`, () => {
    const result = evaluate(minimumIds);
    const totals = creditTotals(result);
    assert.ok(result.categoryStatuses.every((category) => category.isSatisfied));
    assert.equal(result.isGraduationEligible, false);
    assert.deepEqual(
      totals.map((t) => [t.earnedCredits, t.requiredCredits, t.isSatisfied]),
      isCoins
        ? [
            [54, 54, true],
            [67, 71, false],
            [121, 125, false],
          ]
        : [
            [69, 69, true],
            [47, 56, false],
            [116, 125, false],
          ],
    );
    assert.deepEqual(totals.map(creditShortage), isCoins ? [0, 4, 4] : [0, 9, 9]);
  });

  test(`${major} は選択の余剰を選択計と合計に算入する`, () => {
    const result = evaluate([...ids, "1401011"]);
    const totals = creditTotals(result);
    assert.equal(result.totalEarnedCredits, 126);
    for (const total of totals.slice(1)) {
      assert.equal(total.earnedCredits, total.requiredCredits + 1);
    }
    assert.deepEqual(totals.map(creditShortage), [0, 0, 0]);
  });

  test(`${major} の必修1単位を学士基盤科目に替えた場合、125単位でも卒業できない`, () => {
    const missing = isCoins ? "GB19061" : "FG18101";
    const result = evaluate(ids.map((id) => (id === missing ? "1401011" : id)));
    assert.equal(result.totalEarnedCredits, 125);
    assert.equal(result.isGraduationEligible, false);
    const [required, , total] = creditTotals(result);
    assert.equal(creditShortage(required), 1);
    assert.equal(required.isSatisfied, false);
    assert.equal(creditShortage(total), 0);
    assert.equal(hasUnmetBreakdown(total), true);
    assert.equal(total.isSatisfied, false);
  });

  if (major === "esys-ies") {
    test("工シス知的で各欄の下限を満たした116単位から、専門選択に算入できる通常の授業を勧める", () => {
      const records = minimumIds.map(passed);
      const before = calculateRequirementStatus(requirements, records, catalog, master);
      assert.equal(before.totalEarnedCredits, 116);
      assert.ok(before.categoryStatuses.every((category) => category.isSatisfied));
      assert.equal(before.categoryStatuses[0].subcategoryStatuses[1].earnedCredits, 40);

      const recommendations = recommendCourses(requirements, records, catalog, master);
      assert.equal(recommendations.length, 1);
      const [{ label, missingCredits, courses }] = recommendations;
      assert.equal(label, "卒業に必要な合計単位");
      assert.equal(missingCredits, 9);
      assert.equal(courses.length, 3);
      for (const course of courses) {
        assert.ok(course.credits <= 2);
        assert.ok(requirements.prefixes?.some((prefix) => course.id.startsWith(prefix)));
        const status = calculateRequirementStatus(
          requirements,
          [...records, passed(course.id)],
          catalog,
          master,
        );
        const professionalElectives = status.categoryStatuses[0].subcategoryStatuses[1];
        assert.equal(professionalElectives.earnedCredits, 40 + course.credits);
        assert.ok(
          professionalElectives.matchedCourses.some((matched) => matched.courseId === course.id),
        );
        assert.equal(status.totalEarnedCredits, 116 + course.credits);
        assert.ok(status.categoryStatuses.every((category) => category.isSatisfied));
      }
    });
  }

  if (isCoins) {
    test(`${major} は専門基礎選択が26単位あっても指定科目群の8単位が必要`, () => {
      const result = evaluate(
        ids.map((id) => {
          if (id === "GB11601") return "GA13501";
          if (id === "GB11621") return "GB13624";
          return id;
        }),
      );
      const elective = result.categoryStatuses[1].subcategoryStatuses[1];
      assert.equal(elective.earnedCredits, 26);
      assert.equal(elective.groupStatuses[0].earnedCredits, 6);
      assert.equal(result.totalEarnedCredits, 125);
      assert.equal(result.isGraduationEligible, false);
    });

    test(`${major} の専門選択のうち上限18単位の科目群では超過分を算入しない`, () => {
      const result = evaluate([
        ...ids,
        "GB31111",
        "GB31121",
        "GB31611",
        "GB31901",
        "GB21201",
        "GB41511",
      ]);
      const elective = result.categoryStatuses[0].subcategoryStatuses[1];
      assert.equal(elective.groupStatuses[1].earnedCredits, 18);
      assert.equal(result.totalEarnedCredits, 129);
      assert.ok(result.isGraduationEligible);
    });
  } else {
    test(`${major} は他学類5単位と工学システム概論1単位では関連科目の下限を満たさない`, () => {
      const extra = major === "esys-ies" ? ["FG21321", "FG21331"] : ["FG41641", "FG42621"];
      const result = evaluate([
        ...ids.filter((id) => !["BB11161", "BB11211", "BB11251"].includes(id)),
        "FBA1451",
        "FG16051",
        ...extra,
      ]);
      const elective = result.categoryStatuses[3].subcategoryStatuses[0];
      assert.equal(elective.earnedCredits, 6);
      assert.equal(elective.groupStatuses[0].earnedCredits, 5);
      assert.equal(result.totalEarnedCredits, 125);
      assert.equal(result.isGraduationEligible, false);
    });

    test(`${major} の専門英語Bは別の主専攻の同名科目で代替できない`, () => {
      const [correct, wrong] =
        major === "esys-ies" ? ["FG20222", "FG40222"] : ["FG40222", "FG20222"];
      const result = evaluate(ids.map((id) => (id === correct ? wrong : id)));
      assert.equal(result.categoryStatuses[0].subcategoryStatuses[0].isSatisfied, false);
      assert.equal(result.isGraduationEligible, false);
    });

    test(`${major} の専門英語Bが科目番号なしの認定なら125単位で卒業要件を仮達成する`, () => {
      const correct = major === "esys-ies" ? "FG20222" : "FG40222";
      const records = ids.map((id) =>
        id === correct ? { ...passed(id), courseId: "", grade: "認" as const } : passed(id),
      );
      const result = calculateRequirementStatus(requirements, records, catalog, master);
      const totals = creditTotals(result);
      const [professionalRequired] = result.categoryStatuses[0].subcategoryStatuses;
      const provisional = professionalRequired.matchedCourses.filter(
        (course) => course.needsReview,
      );
      assert.deepEqual(
        provisional.map((course) => [course.courseName, course.courseId, course.credits]),
        [["専門英語B", "", 1]],
      );
      assert.equal(result.totalEarnedCredits, 125);
      assert.equal(result.isGraduationEligible, false);
      assert.equal(result.isProvisionallyEligible, true);
      assert.ok(result.categoryStatuses.every((category) => category.isSatisfied));
      assert.deepEqual(
        result.categoryStatuses.map((category) => [category.requiredCredits, category.maxCredits]),
        expectedRanges,
      );
      assert.deepEqual(totals.map(creditShortage), [0, 0, 0]);
      assert.ok(totals.every((total) => total.isSatisfied && !hasUnmetBreakdown(total)));
      assert.deepEqual(recommendCourses(requirements, records, catalog, master), []);
    });
  }
}
