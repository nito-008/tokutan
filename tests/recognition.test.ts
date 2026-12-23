import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import { candidatesFor } from "../src/lib/calculator/rules";
import { parseTwinsCsv } from "../src/lib/parsers/twins-csv";
import { initialRequirement } from "../src/lib/requirements/selector-utils";
import { catalog, master } from "./catalog";
import type {
  GraduationRequirements,
  RequirementSubcategory,
  UserCourseRecord,
} from "../src/types";

const directory = "public/data/requirements";
const definitions: GraduationRequirements[] = readdirSync(directory)
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(`${directory}/${f}`, "utf8")));
const example = '"","","","English Presentation Skills II"," 1.0","-","-","認","C","2024",""';

/** @returns 学籍番号と氏名を空にしたTWINSデータから生成した履修記録 */
function read(...rows: string[]): UserCourseRecord[] {
  return parseTwinsCsv(
    ["学籍番号,氏名,科目番号,科目名,単位数,春,秋,総合評価,区分,年度,種別", ...rows].join("\r\n"),
  ).map((row, i) => ({
    id: String(i),
    courseId: row.courseId,
    courseName: row.courseName,
    grade: row.finalGrade,
    credits: row.credits,
    year: row.year,
    semester: "full",
    category: row.category,
    isPassed: row.finalGrade === "認",
    isInProgress: false,
  }));
}

/**
 * @param courseName 認定時の科目名
 * @param credits 認定単位数
 * @param year 開講年度
 * @returns 架空の科目番号なしの認定記録
 */
function recognized(courseName: string, credits = 1, year = 2024): UserCourseRecord {
  return {
    id: `${year}-${courseName}-${credits}`,
    courseId: "",
    courseName,
    credits,
    year,
    grade: "認",
    semester: "full",
    category: "C",
    isPassed: true,
    isInProgress: false,
  };
}

/** @returns 合成した履修要件 */
function definition(
  totalCredits: number,
  subcategory: RequirementSubcategory,
): GraduationRequirements {
  return {
    id: "requ_example",
    year: 2024,
    department: "学類",
    totalCredits,
    categories: [{ id: "ctgy_example", name: "専門科目", subcategories: [subcategory] }],
    version: "1.0.0",
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
  };
}

test("初回と選択先の廃止時は工シスの知的・機能、保存済みならその専攻を選ぶ", () => {
  const selected = initialRequirement(definitions);
  assert.equal(definitions.filter((r) => r.isDefault).length, 1);
  assert.equal(selected?.department, "工学システム学類");
  assert.equal(selected?.major, "知的・機能工学システム主専攻");
  assert.equal(initialRequirement(definitions, "missing"), selected);
  const other = definitions.find((r) => !r.isDefault);
  assert.ok(other);
  assert.equal(initialRequirement(definitions, other.id), other);
});

test("科目番号なしの認定を別々に読み、複数クラスがあっても同じ英語必修なら各1単位にする", () => {
  const records = read(example, example.replace("II", "I"));
  assert.equal(records.length, 2);
  for (const r of definitions) {
    const result = calculateRequirementStatus(r, records, catalog, master);
    const required = result.categoryStatuses
      .find((c) => c.categoryName === "基礎科目共通科目")
      ?.subcategoryStatuses.find((s) => s.subcategoryType === "required");
    assert.equal(required?.earnedCredits, 2);
    assert.deepEqual(
      required?.matchedCourses.filter((c) => c.isPassed).map((c) => c.courseId),
      ["", ""],
    );
    assert.ok(required?.matchedCourses.every((c) => !c.needsReview));
    assert.equal(result.totalEarnedCredits, 2);
  }
});

test("同名で開設学類が異なる専門英語Bは仮算入し、重複行と特定できない認定は残す", () => {
  const records = read(
    example,
    example,
    example.replace("1.0", "2.0"),
    example.replace("English Presentation Skills II", "専門科目"),
    example.replace("English Presentation Skills II", "専門英語B"),
  );
  const r = initialRequirement(definitions);
  assert.ok(r);
  const result = calculateRequirementStatus(r, records, catalog, master);
  const matched = result.categoryStatuses.flatMap((category) =>
    category.subcategoryStatuses.flatMap((sub) =>
      sub.matchedCourses.filter((course) => course.isPassed),
    ),
  );
  assert.deepEqual(
    matched.map((c) => [c.courseName, c.courseId, c.credits, !!c.needsReview]).sort(),
    [
      ["English Presentation Skills II", "", 1, false],
      ["専門英語B", "", 1, true],
    ],
  );
  assert.equal(result.totalEarnedCredits, 2);
  assert.equal(result.unmatchedCourses?.length, 3);
  assert.ok(result.unmatchedCourses?.every((c) => !c.needsReview));
});

test("一つの候補番号で包含と除外を満たす場合だけ、認定を仮算入できる", () => {
  const courses = {
    2024: [
      { id: "X1", name: "演習", credits: 1 },
      { id: "Y1", name: "演習", credits: 1 },
    ],
  };
  for (const type of ["required", "elective"] as const) {
    for (const [included, excluded, expected] of [
      [["X", "Y"], [], "confirmed"],
      [["X", "Y"], ["Y"], "provisional"],
      [["X"], ["Y"], "provisional"],
      [["X"], ["X"], "unmatched"],
      [["Z"], [], "unmatched"],
    ] as const) {
      const rules = { prefixes: [...included] };
      const group = {
        id: "grup_example",
        includeRules: rules,
        excludeRules: { prefixes: [...excluded] },
      };
      const subcategory: RequirementSubcategory =
        type === "required"
          ? { id: "sbct_required", type, groups: [{ ...group, requiredCredits: 1 }] }
          : { id: "sbct_elective", type, minCredits: 1, groups: [group] };
      const status = calculateRequirementStatus(
        definition(1, subcategory),
        [recognized("演習")],
        courses,
        {},
      );
      assert.equal(status.totalEarnedCredits, expected === "unmatched" ? 0 : 1);
      const [matched] = status.categoryStatuses[0].subcategoryStatuses[0].matchedCourses;
      assert.equal(!!matched?.needsReview, expected === "provisional");
      assert.equal(status.isGraduationEligible, expected === "confirmed");
      assert.equal(!!status.isProvisionallyEligible, expected === "provisional");
    }
  }
});

test("科目名が要件に書かれていても同年度の同名・同単位候補がなければ認定を算入しない", () => {
  const requirements = definition(1, {
    id: "sbct_core",
    type: "required",
    groups: [
      {
        id: "grup_core",
        requiredCredits: 1,
        courseCredits: [1],
        includeRules: { courseNames: ["演習"] },
      },
    ],
  });
  const courses = {
    2024: [{ id: "X1", name: "演習", credits: 2 }],
    2025: [{ id: "X1", name: "演習", credits: 1 }],
  };
  const record = recognized("演習");
  const failed = { ...record, id: "failed", year: 2025, grade: "D" as const, isPassed: false };
  const status = calculateRequirementStatus(requirements, [record, failed], courses, {});
  assert.equal(status.totalEarnedCredits, 0);
  assert.equal(status.unmatchedCourses?.length, 2);
  assert.equal(status.isGraduationEligible, false);
  assert.equal(!!status.isProvisionallyEligible, false);
});

test("選択の上限では仮算入で確定済みの科目を押し出さず、番号付きの同名科目と重複算入しない", () => {
  const requirements = definition(2, {
    id: "sbct_elective",
    type: "elective",
    minCredits: 2,
    groups: [{ id: "grup_elective", maxCredits: 2, includeRules: { prefixes: ["X"] } }],
  });
  const confirmed = { ...recognized("確定"), courseId: "X1", grade: "A" as const };
  const uncertain = recognized("演習", 2);
  const courses = {
    2024: [
      { id: "X1", name: "確定", credits: 1 },
      { id: "X2", name: "演習", credits: 2 },
      { id: "Y2", name: "演習", credits: 2 },
    ],
  };
  const status = calculateRequirementStatus(
    requirements,
    [uncertain, { ...confirmed, id: "duplicate", courseId: "", grade: "認" }, confirmed],
    courses,
    {},
  );
  assert.equal(status.totalEarnedCredits, 1);
  assert.deepEqual(status.categoryStatuses[0].subcategoryStatuses[0].matchedCourses, [confirmed]);
  assert.equal(status.unmatchedCourses?.length, 2);
  assert.equal(!!status.isProvisionallyEligible, false);
});

test("選択で候補番号が複数区分に分かれる認定も、算入先の科目数上限を消費する", () => {
  const requirements = definition(3, {
    id: "sbct_elective",
    type: "elective",
    minCredits: 3,
    groups: [
      {
        id: "grup_elective",
        includeRules: {
          categories: [{ majorCategory: "A" }, { majorCategory: "B" }],
          maxCoursesPerCategory: 1,
        },
      },
    ],
  });
  const categories = {
    2024: [
      { name: "A", children: ["A1", "A2", "A3"] },
      { name: "B", children: ["B1", "B3", "B4"] },
    ],
  };
  const courses = {
    2024: [
      { id: "A1", name: "演習", credits: 1 },
      { id: "B1", name: "演習", credits: 1 },
      { id: "A2", name: "実習", credits: 1 },
      { id: "X2", name: "実習", credits: 1 },
      { id: "B3", name: "実験", credits: 1 },
      { id: "X3", name: "実験", credits: 1 },
    ],
  };
  const evaluate = (records: UserCourseRecord[]) =>
    calculateRequirementStatus(requirements, records, courses, categories);
  const recognition = [recognized("演習"), recognized("実習"), recognized("実験")];
  const status = evaluate(recognition);
  assert.equal(status.totalEarnedCredits, 2);
  assert.equal(status.unmatchedCourses?.length, 1);
  assert.equal(status.isGraduationEligible, false);
  assert.equal(!!status.isProvisionallyEligible, false);
  assert.ok(
    status.categoryStatuses[0].subcategoryStatuses[0].matchedCourses.every((c) => c.needsReview),
  );

  const confirmed = { ...recognized("確定"), courseId: "A3", grade: "A" as const };
  const sameCategory = { ...recognized("実習"), courseId: "A2", grade: "A" as const };
  assert.equal(evaluate([confirmed, sameCategory]).totalEarnedCredits, 1);
  const pending: UserCourseRecord = {
    ...recognized("履修中"),
    courseId: "B4",
    grade: "履修中",
    isPassed: false,
    isInProgress: true,
  };
  const full = evaluate([confirmed, ...recognition, pending]);
  assert.equal(full.totalEarnedCredits, 2);
  assert.equal(full.totalInProgressCredits, 0);
  assert.equal(full.categoryStatuses[0].subcategoryStatuses[0].matchedCourses[0], confirmed);
  assert.ok(full.unmatchedCourses?.includes(pending));

  const available = evaluate([confirmed, recognized("実習"), pending]);
  assert.equal(available.totalEarnedCredits, 1);
  assert.equal(available.totalInProgressCredits, 1);
  assert.deepEqual(available.unmatchedCourses, [recognized("実習")]);
});

test("仮算入のために必修の別の履修方法を混ぜない", () => {
  const requirements = definition(2, {
    id: "sbct_core",
    type: "required",
    groups: [
      {
        id: "grup_core",
        requiredCredits: 2,
        includeRules: { prefixes: ["X"] },
        alternativeRules: [{ prefixes: ["Y"] }],
      },
    ],
  });
  const confirmed = { ...recognized("確定"), courseId: "X1", grade: "A" as const };
  const uncertain = recognized("演習");
  const courses = {
    2024: [
      { id: "X1", name: "確定", credits: 1 },
      { id: "Y2", name: "演習", credits: 1 },
      { id: "Z2", name: "演習", credits: 1 },
    ],
  };
  const status = calculateRequirementStatus(requirements, [uncertain, confirmed], courses, {});
  assert.equal(status.totalEarnedCredits, 1);
  assert.deepEqual(status.categoryStatuses[0].subcategoryStatuses[0].matchedCourses, [confirmed]);
  assert.equal(!!status.isProvisionallyEligible, false);
});

test("認定は正規化した科目名と単位で全候補を元の順序で保持し、照合成立後に同名を除く", () => {
  const byYear = {
    2024: [
      { id: "X3", name: "実習　Ａ", credits: 1 },
      { id: "X2", name: "実習 A", credits: 2 },
      { id: "X1", name: "実習 A", credits: 1 },
      { id: "Z1", name: "演習 B", credits: 1 },
    ],
    2025: [
      { id: "Y1", name: "実習 A", credits: 1 },
      { id: "Y2", name: "実習 a", credits: 1 },
    ],
  };
  const accepted = recognized("  実習  A  ");
  const lowercase = recognized("実習 a", 1, 2025);
  const passed = { ...recognized("演習 Ｂ"), courseId: "Z1", grade: "A" as const };
  assert.deepEqual(
    candidatesFor(
      [
        recognized("実習 A", 3),
        accepted,
        recognized("実習 A", 2),
        recognized("実習 A", 1, 2025),
        lowercase,
        recognized("演習 B"),
        passed,
      ],
      byYear,
    ),
    [{ ...accepted, possibleIds: ["X3", "X1"] }, { ...lowercase, possibleIds: ["Y2"] }, passed],
  );
});

test("認定行が増えても照合する年度の科目を繰り返し走査しない", () => {
  const reads = { 2024: 0, 2025: 0, 2026: 0 };
  const recognitionYears = [2024, 2025] as const;
  const years = [...recognitionYears, 2026] as const;
  const byYear = Object.fromEntries(
    years.map((year) => [
      year,
      Array.from({ length: 40 }, (_, i) => ({
        id: `X${year}-${i}`,
        get name() {
          reads[year]++;
          return `科目${year}-${i}`;
        },
        credits: 1,
      })),
    ]),
  );

  const passed = { ...recognized("通常科目"), courseId: "Z1", grade: "A" as const };
  assert.deepEqual(candidatesFor([passed], byYear), [passed]);
  assert.deepEqual(reads, { 2024: 0, 2025: 0, 2026: 0 });

  const cases = recognitionYears.flatMap((year) =>
    Array.from({ length: 20 }, (_, i) => ({
      record: recognized(`科目${year}-${i}`, 1, year),
      possibleIds: [`X${year}-${i}`],
    })),
  );
  assert.deepEqual(
    candidatesFor(
      cases.map(({ record }) => record),
      byYear,
    ),
    cases.map(({ record, possibleIds }) => ({ ...record, possibleIds })),
  );
  for (const year of recognitionYears) {
    assert.ok(
      reads[year] <= byYear[year].length,
      `${year}年度の科目名を${reads[year]}回読み取った`,
    );
  }
  assert.equal(reads[2026], 0);
});

test("区分ごとに1科目の必修は、確定分を維持し残り単位に収まる認定だけ履修中より優先する", () => {
  const requirements = definition(1, {
    id: "sbct_core",
    type: "required",
    groups: [
      {
        id: "grup_core",
        requiredCredits: 1,
        includeRules: {
          categories: [{ majorCategory: "A" }, { majorCategory: "B" }],
          maxCoursesPerCategory: 1,
        },
      },
    ],
  });
  const categories = {
    2024: [
      { name: "A", children: ["A1", "A2"] },
      { name: "B", children: ["B1"] },
    ],
  };
  const confirmed = { ...recognized("確定", 0.5), courseId: "B1", grade: "A" as const };
  const pending: UserCourseRecord = {
    ...recognized("履修中", 0.5),
    courseId: "A1",
    grade: "履修中",
    isPassed: false,
    isInProgress: true,
  };
  for (const [credits, fits] of [
    [1, false],
    [0.5, true],
  ] as const) {
    const uncertain = recognized("演習", credits);
    const courses = { 2024: ["A2", "X2"].map((id) => ({ id, name: "演習", credits })) };
    const status = calculateRequirementStatus(
      requirements,
      [uncertain, pending, confirmed],
      courses,
      categories,
    );
    assert.deepEqual(status.categoryStatuses[0].subcategoryStatuses[0].matchedCourses, [
      confirmed,
      fits ? { ...uncertain, possibleIds: ["A2", "X2"], needsReview: true } : pending,
    ]);
    assert.deepEqual(status.unmatchedCourses, [fits ? pending : uncertain]);
    assert.equal(status.totalEarnedCredits, fits ? 1 : 0.5);
    assert.equal(status.totalInProgressCredits, fits ? 0 : 0.5);
    assert.equal(status.isGraduationEligible, false);
    assert.equal(!!status.isProvisionallyEligible, fits);
  }
});
