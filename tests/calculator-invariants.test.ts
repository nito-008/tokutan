import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateRequirementStatus,
  createRequirementCalculator,
} from "../src/lib/calculator/requirements";
import { latestYear } from "../src/lib/calculator/rules";
import { creditShortage, creditTotals } from "../src/lib/requirements/credits";
import { graduationSummary } from "../src/lib/requirements/display";
import { recommendCourses } from "../src/lib/requirements/recommendations";
import { getAvailableMajors } from "../src/lib/requirements/selector-utils";
import type { RequirementSubcategory, UserCourseRecord } from "../src/types";
import { createTestRequirement, createTestRecord } from "./helpers";
import { getGroupCondition } from "../src/lib/requirements/condition";

/**
 * @param id 架空の科目番号
 * @param credits 単位数
 * @param grade 成績
 * @returns その科目の履修記録
 */
function record(id: string, credits = 1, grade: UserCourseRecord["grade"] = "A"): UserCourseRecord {
  return createTestRecord({
    id,
    courseId: id,
    courseName: id,
    credits,
    grade,
    year: 2025,
    category: "A",
  });
}

test("不合格科目の有無で選択配分と卒業判定が変わらない", () => {
  const req = createTestRequirement(5, {
    id: "sbct_a",
    type: "elective",
    minCredits: 3,
    groups: [
      { id: "grup_a", minCredits: 2, maxCredits: 2, includeRules: { prefixes: ["X", "F"] } },
      { id: "grup_b", minCredits: 1, includeRules: { prefixes: ["X"] } },
    ],
  });
  const passed = [record("X1", 3), record("X2", 2)];
  const before = calculateRequirementStatus(req, passed, {}, {});
  const after = calculateRequirementStatus(req, [record("F", 1, "D"), ...passed], {}, {});
  assert.ok(before.isGraduationEligible);
  assert.equal(after.isGraduationEligible, before.isGraduationEligible);
  assert.deepEqual(after.categoryStatuses, before.categoryStatuses);
});

test("履修中は余剰枠より科目群の下限、次に区分の下限を埋める", () => {
  const req = createTestRequirement(
    2,
    { id: "sbct_free", type: "free", minCredits: 0, groups: [{ id: "grup_free" }] },
    { id: "sbct_column", type: "elective", minCredits: 1, groups: [{ id: "grup_column" }] },
    {
      id: "sbct_group",
      type: "elective",
      minCredits: 1,
      groups: [{ id: "grup_group", minCredits: 1 }],
    },
  );
  const records = [record("A", 1, "履修中"), record("B", 1, "履修中")];

  const status = calculateRequirementStatus(req, records, {}, {});
  assert.deepEqual(
    status.categoryStatuses[0].subcategoryStatuses.map((s) => s.inProgressCredits),
    [0, 1, 1],
  );
  assert.ok(graduationSummary(status).projected);
  assert.deepEqual(recommendCourses(req, records, {}, {}), []);
});

const master = {
  2025: [
    { name: "甲", children: ["A", "B", "C"] },
    { name: "乙", children: ["A"] },
  ],
};
const limited = { categories: [{ majorCategory: "甲" }], maxCoursesPerCategory: 1 };
test("上限を超えた必修候補は後続の区分枠を消費しない", () => {
  const req = createTestRequirement(1, {
    id: "sbct_a",
    type: "required",
    groups: [{ id: "grup_a", requiredCredits: 1, includeRules: limited }],
  });
  const result = calculateRequirementStatus(req, [record("A", 2), record("B")], {}, master);
  assert.ok(result.isGraduationEligible);
  assert.deepEqual(
    result.unmatchedCourses?.map((c) => c.courseId),
    ["A"],
  );
});

test("複数区分に入る必修科目は他の科目と両立する区分を使える", () => {
  const req = createTestRequirement(2, {
    id: "sbct_a",
    type: "required",
    groups: [
      {
        id: "grup_a",
        requiredCredits: 2,
        includeRules: { ...limited, categories: [...limited.categories, { majorCategory: "乙" }] },
      },
    ],
  });
  assert.ok(
    calculateRequirementStatus(req, [record("A"), record("B")], {}, master).isGraduationEligible,
  );
});

test("修得済みの必修科目を残し、履修中や仮算入の科目に合わせて区分を割り当て直す", () => {
  const req = createTestRequirement(2, {
    id: "sbct_a",
    type: "required",
    groups: [
      {
        id: "grup_a",
        requiredCredits: 2,
        includeRules: {
          ...limited,
          categories: [{ majorCategory: "甲" }, { majorCategory: "乙" }],
        },
      },
    ],
  });
  const passed = record("A");
  const pending = calculateRequirementStatus(req, [passed, record("B", 1, "履修中")], {}, master);
  assert.equal(pending.totalEarnedCredits, 1);
  assert.equal(pending.totalInProgressCredits, 1);
  assert.ok(graduationSummary(pending).projected);
  const recognized = { ...record("認定", 1, "認"), courseId: "" };
  const catalog = {
    2025: ["B", "Z"].map((id) => ({ id, name: recognized.courseName, credits: 1 })),
  };
  const review = calculateRequirementStatus(req, [passed, recognized], catalog, master);
  assert.equal(review.totalEarnedCredits, 2);
  assert.ok(review.isProvisionallyEligible);
  assert.equal(review.isGraduationEligible, false);
  for (const status of [pending, review]) {
    assert.deepEqual(status.unmatchedCourses, []);
    assert.equal(status.categoryStatuses[0].subcategoryStatuses[0].matchedCourses[0].courseId, "A");
  }
});

test("別々の科目群で0.9単位と0.1単位を共通の上限1単位まで算入できる", () => {
  const req = createTestRequirement(1, {
    id: "sbct_a",
    type: "elective",
    minCredits: 1,
    maxCredits: 1,
    groups: ["A", "B"].map((id) => ({ id: "grup_" + id, includeRules: { prefixes: [id] } })),
  });
  const result = calculateRequirementStatus(req, [record("A", 0.9), record("B", 0.1)], {}, {});
  assert.equal(result.totalEarnedCredits, 1);
  assert.ok(result.isGraduationEligible);
});

test("小数単位で不足が丸め誤差だけなら全階層で充足する", () => {
  for (const sub of [
    {
      id: "sbct_a",
      type: "elective",
      minCredits: 0.8,
      groups: [{ id: "grup_a", minCredits: 0.8 }],
    },
    {
      id: "sbct_b",
      type: "required",
      groups: [{ id: "grup_b", requiredCredits: 0.8, includeRules: { prefixes: ["X"] } }],
    },
  ] satisfies RequirementSubcategory[]) {
    const req = createTestRequirement(0.8, sub);
    const records = [record("X1", 0.7), record("X2", 0.1)];
    const result = calculateRequirementStatus(req, records, {}, {});
    assert.ok(result.isGraduationEligible);
    for (const total of creditTotals(result)) {
      assert.equal(creditShortage(total), 0);
      assert.ok(total.isSatisfied);
    }
    assert.deepEqual(recommendCourses(req, records, {}, {}), []);
  }
});

test("番号制限は前後の空白を除き、空の配列や空白だけなら制限しない", () => {
  for (const allowedPrefixes of [[" X "], [" "], [], ["Y"]]) {
    const req = createTestRequirement(1, {
      id: "sbct_a",
      type: "required",
      groups: [{ id: "grup_a", includeRules: { courseNames: ["X1"], allowedPrefixes } }],
    });
    const { rows } = getGroupCondition(req.categories[0].subcategories[0], 0);
    assert.equal(
      rows.some((row) => row.label.includes("番号制限")),
      Boolean(allowedPrefixes[0]?.trim()),
    );
    assert.equal(
      calculateRequirementStatus(req, [record("X1")], {}, {}).isGraduationEligible,
      allowedPrefixes[0] !== "Y",
    );
  }
});

test("専攻は同年度・同学類の初出順に一度だけ表示する", () => {
  const req = createTestRequirement(0);
  assert.deepEqual(
    getAvailableMajors(
      ["乙", " ", "甲", "", "乙"].map((major) => ({ ...req, major })),
      req.year,
      req.department,
    ).map((o) => o.value),
    ["乙", "甲"],
  );
});

test("同じ索引を再利用しても指定必修の掲載順や区分の残り枠が変わらない", () => {
  assert.equal(latestYear({}), undefined);
  const catalog = {
    2025: [
      { id: "Z", name: "演習Ａ", credits: 1 },
      { id: "X", name: "演習A", credits: 1 },
      { id: "Y", name: "別名", credits: 1 },
      { id: "B", name: "B", credits: 1 },
    ],
  };
  const req = createTestRequirement(2, {
    id: "sbct_a",
    type: "required",
    groups: [
      { id: "grup_a", requiredCredits: 2, includeRules: { ...limited, courseNames: ["Y,演習A"] } },
    ],
  });
  req.prefixes = ["X", "Y"];
  const { evaluate } = createRequirementCalculator(req, catalog, master);
  const baseline = evaluate([]);
  assert.equal(baseline.categoryStatuses[0].subcategoryStatuses[0].matchedCourses[0].courseId, "X");
  const recommendations = recommendCourses(req, [], catalog, master);
  assert.ok(recommendations.some((section) => section.courses.some((c) => c.id === "B")));
  for (let i = 0; i < 2; i++) {
    assert.ok(evaluate([record("Y"), record("B")]).isGraduationEligible);
    assert.deepEqual(evaluate([]).categoryStatuses, baseline.categoryStatuses);
    assert.deepEqual(recommendCourses(req, [], catalog, master), recommendations);
  }
});

test("Worker は単発応答と初期化後の結果・エラーを区別し、一時指定で保持値を上書きしない", async () => {
  const replies: unknown[] = [];
  const worker = {
    postMessage: (value: unknown) => replies.push(value),
    onmessage: (_event: { data: unknown }) => {},
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, "self");
  Object.defineProperty(globalThis, "self", { value: worker, configurable: true });
  try {
    await import("../src/lib/requirements/recommendations.worker");
    const requirements = createTestRequirement(1, {
      id: "sbct_a",
      type: "required",
      groups: [{ id: "grup_a", requiredCredits: 1, includeRules: limited }],
    });
    const kdb = { 2025: [{ id: "B", name: "B", credits: 1 }] };
    const input = { requirements, records: [] };
    const compute = { ...input, type: "compute", requestId: 1 };
    worker.onmessage({ data: compute });
    assert.equal((replies.shift() as { type: string }).type, "error");
    worker.onmessage({ data: { ...input, catalog: kdb, master } });
    worker.onmessage({ data: { type: "init", kdb, master } });
    worker.onmessage({ data: { ...compute, requestId: 2, kdb: {} } });
    worker.onmessage({ data: { ...compute, requestId: 3 } });
    const sections = recommendCourses(requirements, [], kdb, master);
    assert.deepEqual(replies, [
      sections,
      { type: "result", requestId: 2, sections: recommendCourses(requirements, [], {}, master) },
      { type: "result", requestId: 3, sections },
    ]);
  } finally {
    if (original) Object.defineProperty(globalThis, "self", original);
    else Reflect.deleteProperty(globalThis, "self");
  }
});

test("空白の接頭辞や空の大分類を必修の全科目指定として扱わない", () => {
  const req = createTestRequirement(1, {
    id: "s",
    type: "required",
    groups: [
      {
        id: "g",
        requiredCredits: 1,
        includeRules: { prefixes: [" "], categories: [{ majorCategory: "" }] },
      },
    ],
  });
  assert.equal(calculateRequirementStatus(req, [record("A")], {}, master).totalEarnedCredits, 0);
});
test("区分外の番号・名前の一致は区分枠を消費せず、区分内の一致には上限がある", () => {
  for (const categories of [[], limited.categories]) {
    const req = createTestRequirement(3, {
      id: "s",
      type: "free",
      minCredits: 1,
      groups: [
        {
          id: "g",
          includeRules: { ...limited, categories, prefixes: ["X", "B", "C"], courseNames: ["Y"] },
        },
      ],
    });
    const result = calculateRequirementStatus(
      req,
      ["X", "Y", "B", "C", "Z"].map((id) => record(id)),
      {},
      master,
    );
    assert.equal(result.totalEarnedCredits, categories.length ? 3 : 4);
  }
});
test("選択科目の下限充足後も残りの科目に合わせて確定分の区分を再配置する", () => {
  for (const grade of ["A", "履修中", "認"] as const) {
    const req = createTestRequirement(2, {
      id: "s",
      type: "elective",
      minCredits: 2,
      groups: [
        {
          id: "g",
          minCredits: 1,
          includeRules: {
            ...limited,
            categories: [...limited.categories, { majorCategory: "乙" }],
          },
        },
      ],
    });
    const b = record("B", 1, grade);
    if (grade === "認") b.courseId = "";
    const catalog = { 2025: ["B", "Z"].map((id) => ({ id, name: "B", credits: 1 })) };
    const result = calculateRequirementStatus(req, [record("A"), b], catalog, master);
    assert.equal(result.totalEarnedCredits + result.totalInProgressCredits, 2);
    assert.deepEqual(result.unmatchedCourses, []);
  }
});
test("0単位を除いて小数の合計を上限ちょうどまで算入する", () => {
  const req = createTestRequirement(1.4, {
    id: "s",
    type: "elective",
    minCredits: 1.4,
    maxCredits: 1.4,
    groups: [{ id: "g" }],
  });
  const result = calculateRequirementStatus(
    req,
    [1, 0.1, 0.1, 0.1, 0.1, 0].map((n, i) => record(String(i), n)),
    {},
    {},
  );
  assert.ok(result.isGraduationEligible);
  assert.deepEqual(
    result.unmatchedCourses?.map((c) => c.credits),
    [0],
  );
});
test("未履修表示は除外条件と単位数を満たす候補から優先番号を選ぶ", () => {
  const req = createTestRequirement(1, {
    id: "s",
    type: "required",
    groups: [
      {
        id: "g",
        courseCredits: [1],
        includeRules: { courseNames: ["演習"] },
        excludeRules: limited,
      },
    ],
  });
  req.prefixes = [" ", " X ", " B "];
  const catalog = {
    2025: ["B", "X1", "Z", "X2"].map((id) => ({ id, name: "演習", credits: id === "X1" ? 2 : 1 })),
  };
  const { evaluate } = createRequirementCalculator(req, catalog, master);
  const first = evaluate([]).categoryStatuses[0].subcategoryStatuses[0].matchedCourses[0];
  assert.equal(first.courseId, "X2");
  assert.equal(evaluate([]).categoryStatuses[0].subcategoryStatuses[0].matchedCourses[0], first);
});
