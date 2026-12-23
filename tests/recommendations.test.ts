import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestRequirement, createTestRecord } from "./helpers";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import { recommendCourses } from "../src/lib/requirements/recommendations";
import type { Course, UserCourseRecord } from "../src/types";

/**
 * @param course 判定対象の科目
 * @param grade 総合評価
 * @returns 2025年度の履修記録
 */
function record(course: Course, grade: UserCourseRecord["grade"] = "A"): UserCourseRecord {
  return createTestRecord({
    id: course.id || "record",
    courseId: course.id,
    courseName: course.name,
    credits: course.credits,
    year: 2025,
    category: "A",
    grade,
  });
}

test("履修中を修得と仮定し、残った必修の候補だけを開講年度の最新データから出す", () => {
  const core = { id: "X1", name: "基礎", credits: 2 };
  const latest = { id: "X2", name: "演習", credits: 1 };
  const wrong = { ...latest, id: "Y2" };
  const older = { ...latest, id: "X3" };
  const requirements = createTestRequirement(3, {
    id: "sbct_core",
    type: "required",
    groups: [
      {
        id: "grup_core",
        requiredCredits: 3,
        courseCredits: [2, 1],
        includeRules: { courseNames: [core.name, latest.name], allowedPrefixes: ["X"] },
      },
    ],
  });
  const catalog = { 2025: [core, older], 2026: [core, wrong, latest] };
  const ongoing = record(core, "履修中");
  assert.deepEqual(recommendCourses(requirements, [ongoing], catalog, {}), [
    { label: latest.name, missingCredits: 1, courses: [latest] },
  ]);
  assert.deepEqual(
    recommendCourses(requirements, [ongoing, record(latest, "履修中")], catalog, {}),
    [],
  );
  assert.equal(ongoing.isInProgress, true);
});

test("科目群の不足を選択欄と合計で二重に数えず、残る選択欄の不足には別の候補を出す", () => {
  const groupCourse = { id: "X1", name: "指定科目", credits: 2 };
  const extra = { id: "Y1", name: "その他", credits: 1 };
  const requirements = createTestRequirement(4, {
    id: "sbct_selection",
    type: "elective",
    minCredits: 3,
    groups: [
      { id: "grup_selection", minCredits: 2, includeRules: { prefixes: ["X"] } },
      { id: "grup_other", includeRules: { prefixes: ["Y"] } },
    ],
  });
  const recommendations = recommendCourses(requirements, [], { 2026: [groupCourse, extra] }, {});
  assert.deepEqual(
    recommendations.map((row) => [row.missingCredits, row.courses]),
    [
      [2, [groupCourse]],
      [1, [extra]],
    ],
  );
});

test("合計だけが不足するときは算入できる科目を3件に絞り、認定や履修中と同名の科目を除く", () => {
  const credited = { id: "", name: "認定Ａ", credits: 1 };
  const ongoing = { id: "Z", name: "履修中Ａ", credits: 1 };
  const sameNames = [
    { id: "X0", name: "認定A", credits: 1 },
    { id: "X1", name: "履修中A", credits: 1 },
  ];
  const eligible = ["甲", "乙", "丙", "丁"].map((name, i) => ({
    id: `E${i}`,
    name,
    credits: 1,
  }));
  const requirements = createTestRequirement(3, {
    id: "sbct_selection",
    type: "elective",
    minCredits: 2,
    groups: [{ id: "grup_selection" }],
  });
  const recommendations = recommendCourses(
    requirements,
    [record(credited, "認"), record(ongoing, "履修中")],
    { 2025: [sameNames[0], ongoing], 2026: [...sameNames, ...eligible] },
    {},
  );
  assert.deepEqual(recommendations, [
    { label: "卒業に必要な合計単位", missingCredits: 1, courses: eligible.slice(0, 3) },
  ]);
});

test("算入上限のため候補がない科目群も不足を表示する", () => {
  const earned = { id: "Y1", name: "別の指定科目", credits: 1 };
  const tooLarge = { id: "X1", name: "上限を超える科目", credits: 2 };
  const requirements = createTestRequirement(1, {
    id: "sbct_selection",
    type: "elective",
    minCredits: 1,
    maxCredits: 2,
    groups: [
      { id: "grup_missing", minCredits: 1, maxCredits: 1, includeRules: { prefixes: ["X"] } },
      { id: "grup_satisfied", minCredits: 1, includeRules: { prefixes: ["Y"] } },
    ],
  });
  const recommendations = recommendCourses(
    requirements,
    [record(earned)],
    { 2026: [tooLarge] },
    {},
  );
  assert.deepEqual(
    recommendations.map((row) => [row.missingCredits, row.courses]),
    [[1, []]],
  );
});

test("所属学類の選択枠が上限に達していれば、空きのある選択枠から候補を出す", () => {
  const taken = { id: "A1", name: "取得済みの専門", credits: 1 };
  const capped = { id: "A2", name: "専門の追加候補", credits: 1 };
  const available = { id: "B1", name: "空きのある選択科目", credits: 1 };
  const requirements = {
    ...createTestRequirement(
      2,
      {
        id: "sbct_capped",
        type: "elective",
        minCredits: 1,
        maxCredits: 1,
        groups: [{ id: "grup_capped", includeRules: { prefixes: ["A"] } }],
      },
      {
        id: "sbct_open",
        type: "elective",
        minCredits: 0,
        maxCredits: 2,
        groups: [{ id: "grup_open", includeRules: { prefixes: ["B"] } }],
      },
    ),
    prefixes: ["A"],
  };
  assert.deepEqual(
    recommendCourses(requirements, [record(taken)], { 2026: [capped, available] }, {}),
    [{ label: "卒業に必要な合計単位", missingCredits: 1, courses: [available] }],
  );
});

test("同名のクラスが判定枠を占めても異なる科目を候補にできる", () => {
  const taken = { id: "A1", name: "取得済みの専門", credits: 1 };
  const repeated = Array.from({ length: 20 }, (_, i) => ({
    id: `C${i}`,
    name: "同じ科目の別クラス",
    credits: 1,
  }));
  const available = { id: "B1", name: "別の選択科目", credits: 1 };
  const requirements = createTestRequirement(2, {
    id: "sbct_open",
    type: "elective",
    minCredits: 1,
    groups: [{ id: "grup_open" }],
  });
  assert.deepEqual(
    recommendCourses(requirements, [record(taken)], { 2026: [...repeated, available] }, {}),
    [{ label: "卒業に必要な合計単位", missingCredits: 1, courses: [repeated[0], available] }],
  );
});

test("合計が増えても別の未達科目群の不足が増える科目は勧めない", () => {
  const taken = { id: "X3", name: "共有科目", credits: 2 };
  const candidate = { id: "X5", name: "追加候補", credits: 1 };
  const requirements = createTestRequirement(8, {
    id: "sbct_selection",
    type: "elective",
    minCredits: 0,
    groups: [
      {
        id: "grup_first",
        minCredits: 4,
        maxCredits: 5,
        includeRules: { courseNames: [taken.name, candidate.name] },
      },
      {
        id: "grup_second",
        minCredits: 2,
        maxCredits: 5,
        includeRules: { courseNames: [taken.name] },
      },
      {
        id: "grup_third",
        minCredits: 2,
        maxCredits: 4,
        includeRules: { courseNames: [candidate.name] },
      },
    ],
  });
  const available = { 2026: [taken, candidate] };
  const assess = (records: UserCourseRecord[]) =>
    calculateRequirementStatus(requirements, records, available, {});
  const before = assess([record(taken)]);
  const after = assess([record(taken), record(candidate)]);
  assert.ok(after.totalEarnedCredits > before.totalEarnedCredits);
  assert.deepEqual(
    [before, after].map((status) =>
      status.categoryStatuses[0].subcategoryStatuses[0].groupStatuses.map(
        (group) => group.earnedCredits,
      ),
    ),
    [
      [2, 0, 0],
      [0, 2, 1],
    ],
  );
  assert.ok(
    recommendCourses(requirements, [record(taken)], available, {}).every(
      (row) => row.courses.length === 0,
    ),
  );
});

test("別主専攻の同名科目を修得済みでも番号制限付きの指定必修を推薦する", () => {
  const course = { id: "FG20222", name: "専門英語B", credits: 1 };
  const req = createTestRequirement(1, {
    id: "s",
    type: "required",
    groups: [{ id: "g", includeRules: { courseNames: [course.name], allowedPrefixes: ["FG20"] } }],
  });
  const taken = record({ ...course, id: "FG40222" });
  assert.deepEqual(recommendCourses(req, [taken], { 2025: [course] }, {}), [
    { label: course.name, missingCredits: 1, courses: [course] },
  ]);
});
test("上限1単位に0.9単位算入した枠では残り0.1単位に収まる科目を優先する", () => {
  const req = createTestRequirement(1, {
    id: "s",
    type: "free",
    minCredits: 0,
    maxCredits: 1,
    groups: [{ id: "g", maxCredits: 1 }],
  });
  const taken = record({ id: "A", name: "既修", credits: 0.9 });
  req.prefixes = [" Y "];
  const extra = { id: "X", name: "追加", credits: 0.1 };
  const others = Array.from({ length: 17 }, (_, i) => ({
    id: "Y" + i,
    name: String(i),
    credits: 0.2,
  }));
  assert.deepEqual(recommendCourses(req, [taken], { 2025: [...others, extra] }, {})[0].courses, [
    extra,
  ]);
});
