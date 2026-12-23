import assert from "node:assert/strict";
import { test } from "node:test";
import { db } from "../src/lib/db/index";
import {
  addCourse,
  updateCourse,
  getEnrollmentStats,
  importTwinsData,
} from "../src/lib/db/enrollment";
import type { EnrollmentData } from "../src/types";
import {
  parseTwinsCsv,
  parseTwinsCsvDetailed,
  validateTwinsCourses,
} from "../src/lib/parsers/twins-csv";

const header = "学籍番号,氏名,科目番号,科目名,単位数,春,秋,総合評価,区分,年度,種別\r\n";
const row = ",,X,例,1.5,-,-,A,b,2024,";
test("認定の科目番号は空欄を許し、0単位は警告のみで未確定は不合格に含めない", () => {
  const courses = parseTwinsCsv(
    header +
      [
        row,
        ",,,認定,0,-,-,認,C,2024,",
        ...["D", "履修中", "-"].map((g) => row.replace(",A,", "," + g + ",")),
      ].join("\n"),
  );
  assert.deepEqual(courses[0], {
    studentId: "",
    studentName: "",
    courseId: "X",
    courseName: "例",
    credits: 1.5,
    springGrade: "-",
    fallGrade: "-",
    finalGrade: "A",
    category: "B",
    year: 2024,
    type: "",
  });
  assert.equal(courses[1].courseId, "");
  const result = validateTwinsCourses(courses);
  assert.ok(result.isValid);
  assert.equal(result.warnings.length, 1);
  assert.deepEqual(result.summary, {
    totalCourses: 5,
    passedCourses: 2,
    failedCourses: 1,
    inProgressCourses: 1,
    totalCredits: 6,
    earnedCredits: 1.5,
  });
});
test("P/F科目のFを取り込み、不合格として集計する", () => {
  const { courses, rowErrors } = parseTwinsCsvDetailed(header + row.replace(",A,", ",F,"));
  assert.deepEqual(rowErrors, []);
  assert.equal(courses[0].finalGrade, "F");
  const result = validateTwinsCourses(courses, rowErrors);
  assert.equal(result.isValid, true);
  assert.equal(result.summary.failedCourses, 1);
  assert.equal(result.summary.earnedCredits, 0);
});

test("引用符内のカンマ・引用符・改行を復元し、次の破損行は物理行番号で示す", () => {
  const { courses, rowErrors } = parseTwinsCsvDetailed(
    header + row.replace("例", '"a,""b""\r\nc"') + "\r\n破損\n\n" + row,
  );
  assert.deepEqual(
    courses.map((c) => c.courseName),
    ['a,"b"\r\nc', "例"],
  );
  assert.match(rowErrors[0], /行 4/);
});
test("単位・年度・科目名・列数・引用符の不正を検出して部分取り込みを防ぐ", () => {
  for (const invalid of [
    ...["-2", "1.5X", "", "Infinity"].map((v) => row.replace("1.5", v)),
    ...["", "1899", "2101", "2024.5", "2024年"].map((v) => row.replace("2024", v)),
    row.replace("例", ""),
    row + ",extra",
    row.replace(",A,", ",XYZ,"),
    "不足,行",
    row.replace("例", '"未閉じ'),
  ]) {
    const csv = header + row + "\n" + invalid;
    const { courses, rowErrors } = parseTwinsCsvDetailed(csv);
    assert.equal(courses.length, 1);
    assert.equal(rowErrors.length, 1);
    assert.equal(validateTwinsCourses(courses, rowErrors).isValid, false);
    assert.throws(() => parseTwinsCsv(csv), /行 3/);
  }
});
test("解析済みの科目でも不正な値を拒否する", () => {
  const [course] = parseTwinsCsv(header + row);
  for (const change of [
    { credits: -1 },
    { credits: NaN },
    { year: 2101 },
    { year: 1999.5 },
    { courseName: " " },
  ]) {
    assert.equal(validateTwinsCourses([{ ...course, ...change }]).isValid, false);
  }
});

test("履修の取り込みは保存した更新日時を返し、集計は未確定を不合格に含めない", async (t) => {
  let saved: EnrollmentData | undefined;
  t.mock.timers.enable({ apis: ["Date"] });
  t.mock.method(db.enrollment, "where", () => ({
    equals: () => ({
      first: async () => {
        t.mock.timers.tick(1000);
        return saved;
      },
    }),
  }));
  t.mock.method(db.enrollment, "put", async (data: EnrollmentData) => {
    saved = structuredClone(data);
    return data.id;
  });
  const courses = parseTwinsCsv(
    header +
      ["A", "D", "履修中", "-"].map((grade) => row.replace(",A,", "," + grade + ",")).join("\n"),
  );
  const result = await importTwinsData("profile", courses);
  assert.deepEqual(saved, result);
  assert.deepEqual(await getEnrollmentStats("profile"), {
    totalCredits: 6,
    earnedCredits: 1.5,
    inProgressCredits: 1.5,
    passedCount: 1,
    failedCount: 1,
    inProgressCount: 1,
  });
});

test("空欄と定義済みの総合評価を取り込める", () => {
  for (const grade of ["", "-", "認", "履修中", "A+", "A", "B", "C", "D", "F", "P"])
    assert.equal(
      parseTwinsCsv(header + row.replace(",A,", "," + grade + ","))[0].finalGrade,
      grade || "-",
    );
});
test("同時刻の追加でも別IDを発行し、成績の変更で未指定の状態を同期する", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  let saved: EnrollmentData | undefined;
  t.mock.method(db.enrollment, "where", () => ({ equals: () => ({ first: async () => saved }) }));
  t.mock.method(db.enrollment, "put", async (data: EnrollmentData) => {
    saved = data;
    return data.id;
  });
  const [course] = parseTwinsCsv(header + row);
  const first = await importTwinsData("p", [course]);
  const second = await importTwinsData("p", [course]);
  const { id, ...data } = second.courses[0];
  await addCourse("p", data);
  await addCourse("p", data);
  assert.equal(new Set([...first.courses, ...second.courses].map((c) => c.id)).size, 4);
  await updateCourse("p", id, { grade: "履修中" });
  assert.deepEqual([second.courses[0].isPassed, second.courses[0].isInProgress], [false, true]);
  await updateCourse("p", id, { grade: "A", isPassed: false });
  assert.deepEqual([second.courses[0].isPassed, second.courses[0].isInProgress], [false, false]);
});
