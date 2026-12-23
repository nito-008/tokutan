import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import { creditShortage, creditTotals, hasUnmetBreakdown } from "../src/lib/requirements/credits";
import { recommendCourses } from "../src/lib/requirements/recommendations";
import type { GraduationRequirements, UserCourseRecord } from "../src/types";
import { catalog, master } from "./catalog";

// この履修例の科目番号は2026年度版で固定し、年度更新で別の授業に置き換えない。
const byId = new Map(catalog[2026].map((course) => [course.id, course]));

// 判定対象のJSONから履修例を自動生成すると、必修の記載漏れまで正解としてしまう。
const related = "BB11011 BB11021 BB11161 BB11211 BB11251";
const coins = [
  "GB19948 GB19958 GB19091 GB19101",
  "GB20201 GB20301 GB20401 GB20601 GB30101 GB30201 GB30311 GB30411 GB30504 GB30601",
  "GB31201 GB31401 GB31701 GB41104 GB41711 GB13312 GB13322",
  "GA15211 GB10234 GA15311 GB10444 GA15111 GB19061 GA18212 GA18312 GB11964 GB11931 GB11956 GB10804 GB12017",
  "GB11601 GB11621 GB12301 GB12601 GB12801 GB12812 GB13614",
  "GB12201 GB13024 GB13704 GA10101 GA10201 GA12111 GA12201 GA12301 GA12401",
  "1118102 1227571 2107163 2107173 2207243 2207253",
  "31HG012 31KG012 31JG012 31LG012 6124101 6424102 6524102 1207011",
  related,
];
const esys = [
  "FG19103 FG19113 FG19208 FG19218 FG18101 FG18102",
  "FG11011 FG12011 FG12021 FG13403 FG17011 FG17031 FG17061",
  "FA01131 FA01231 FA01631 FA01731 FA01831 FA01331 FA01431 FA01531",
  "FCB1201 FCB1241 FCB1291 FCB1321 FCB1361 FCB1381",
  "FG10651 FG10704 FG10724 FG10744 FG10764 FG10814 FG10834 FG10864 FG10911 FG10851 FG10784 FG10874 FG10904",
  "1116102 1227471 2103143 2103153 2211263 2211273 2334303 2334313",
  "31HA012 31KA012 31JA012 31LA012 6116101 6416102 6516102 1207011 1210221",
  related,
];
const examples = {
  "coins-software": [...coins, "GB26403 GB26503"],
  "coins-isys": [...coins, "GB36403 GB36503"],
  "coins-iim": [...coins, "GB46403 GB46503"],
  "esys-ies": [
    ...esys,
    "FG20204 FG20214 FG29213 FG20222 FG20232 FG21261 FG21311",
    "FG24221 FG24241 FG24284 FG24301 FG24331 FG24341 FG24361 FG24371 FG24381 FG24391 FG24421 FG24434 FG24481 FG24491",
  ],
  "esys-eme": [
    ...esys,
    "FG49873 FG49883 FG40354 FG40222 FG40232 FG41251 FG41581",
    "FG44361 FG44391 FG44411 FG44421 FG44691 FG44701 FG44731 FG45434 FG45441 FG45451 FG45581 FG45604 FG45721 FG45751 FG45774 FG45781",
  ],
};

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
      assert.deepEqual(totals.map(creditShortage), [0, 0, 0]);
      assert.ok(totals.every((total) => total.isSatisfied && !hasUnmetBreakdown(total)));
      assert.deepEqual(recommendCourses(requirements, records, catalog, master), []);
    });
  }
}
