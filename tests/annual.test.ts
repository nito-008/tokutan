import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import { candidatesFor, compileRule } from "../src/lib/calculator/rules";
import { getCourseTypeMaster } from "../src/lib/db/courseTypeMaster";
import { fetchKdb } from "../src/lib/db/kdb";
import type { GraduationRequirements, UserCourseRecord } from "../src/types";
import { catalog, master } from "./catalog";

/**
 * @param courseId 科目番号。認定の場合は空文字
 * @param courseName TWINSの科目名
 * @param year 開講年度
 * @returns 修得済みの1単位の履修記録
 */
function passed(courseId: string, courseName: string, year: number): UserCourseRecord {
  return {
    id: [year, courseId, courseName].join("-"),
    courseId,
    courseName,
    year,
    credits: 1,
    grade: courseId ? "A" : "認",
    semester: "full",
    category: "C",
    isPassed: true,
    isInProgress: false,
  };
}

test("工シス知的・機能で2024年度の基礎中国語4科目を第2外国語の4単位に算入する", () => {
  const definition: GraduationRequirements = JSON.parse(
    readFileSync("public/data/requirements/2024-esys-ies.json", "utf8"),
  );
  const records = [
    passed("34H1022", "基礎中国語AI", 2024),
    passed("34J1022", "基礎中国語BI", 2024),
    passed("34K1022", "基礎中国語AII", 2024),
    passed("34L1022", "基礎中国語BII", 2024),
  ];
  for (const record of records) {
    assert.ok(catalog[2024].some((c) => c.id === record.courseId && c.name === record.courseName));
  }
  const common = definition.categories.find((c) => c.name === "基礎科目共通科目");
  const secondLanguage = common?.subcategories
    .find((s) => s.type === "elective")
    ?.groups.find((g) => g.includeRules?.categories?.some((c) => c.middleCategory === "中国語"));
  assert.ok(secondLanguage);
  const result = calculateRequirementStatus(definition, records, catalog, master);
  const group = result.categoryStatuses
    .flatMap((c) => c.subcategoryStatuses)
    .flatMap((s) => s.groupStatuses)
    .find((g) => g.groupId === secondLanguage.id);
  assert.equal(group?.earnedCredits, 4);
  assert.equal(result.totalEarnedCredits, 4);
  assert.deepEqual(result.unmatchedCourses, []);
});

test("同じ番号でも開講年度の区分だけを採用し、未収録年度に他年度の区分を流用しない", () => {
  const byYear = {
    2024: [{ name: "外国語", children: ["XX00001"] }],
    2025: [{ name: "外国語", children: ["YY00001"] }],
  };
  for (const mode of ["include", "exclude"] as const) {
    const rule = compileRule({ categories: [{ majorCategory: "外国語" }] }, byYear, mode);
    assert.ok(rule.matches(passed("XX00001", "例", 2024)));
    assert.ok(!rule.matches(passed("XX00001", "例", 2025)));
    assert.ok(rule.matches(passed("YY00001", "例", 2025)));
    assert.ok(!rule.matches(passed("YY00001", "例", 2026)));
  }
});

test("科目番号なしの認定候補は開講年度の同名・同単位科目に限る", () => {
  const byYear = {
    2024: [{ id: "XX00001", name: "例", credits: 1 }],
    2025: [{ id: "YY00001", name: "例", credits: 1 }],
  };
  assert.deepEqual(candidatesFor([passed("", "例", 2024)], byYear)[0]?.possibleIds, ["XX00001"]);
  assert.deepEqual(candidatesFor([passed("", "例", 2026)], byYear), []);
});

test("科目と区分の取得は判定ごとの中断シグナルを使い、ブラウザキャッシュを使わない", async (t) => {
  const urls: string[] = [];
  let signal: AbortSignal;
  t.mock.method(globalThis, "fetch", async (url: string, options?: RequestInit) => {
    assert.equal(options?.cache, "no-store");
    urls.push(url);
    assert.equal(options?.signal, signal);
    return Response.json({ 2024: [] });
  });
  for (let i = 0; i < 2; i++) {
    signal = new AbortController().signal;
    await Promise.all([fetchKdb(signal), getCourseTypeMaster(signal)]);
  }
  assert.deepEqual(urls, [
    "/data/kdb.json",
    "/data/course-types.json",
    "/data/kdb.json",
    "/data/course-types.json",
  ]);
});
