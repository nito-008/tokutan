import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import { parseTwinsCsv } from "../src/lib/parsers/twins-csv";
import { initialRequirement } from "../src/lib/requirements/selector-utils";
import { convertKdbCourse, type GraduationRequirements, type UserCourseRecord } from "../src/types";

const directory = "public/data/requirements";
const definitions: GraduationRequirements[] = readdirSync(directory)
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(`${directory}/${f}`, "utf8")));
const catalog = JSON.parse(readFileSync("public/data/kdb.json", "utf8")).map(convertKdbCourse);
const master = JSON.parse(readFileSync("public/data/course-types.json", "utf8"));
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
