import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import { candidatesFor } from "../src/lib/calculator/rules";
import { parseTwinsCsv } from "../src/lib/parsers/twins-csv";
import { initialRequirement } from "../src/lib/requirements/selector-utils";
import { catalog, master } from "./catalog";
import type { GraduationRequirements, UserCourseRecord } from "../src/types";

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
    assert.equal(result.totalEarnedCredits, 2);
  }
});

test("重複行、単位不一致、未特定、同名で開設学類が異なる認定は重複算入せず残す", () => {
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
  assert.equal(result.totalEarnedCredits, 1);
  assert.equal(result.unmatchedCourses?.length, 4);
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
