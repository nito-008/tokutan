import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { getGroupCondition } from "../src/lib/requirements/condition";
import type { GraduationRequirements, RequirementGroup } from "../src/types";

/** @param major 主専攻の識別子 @returns 科目群の定義と表示用の見出し・条件 */
function loadGroups(major: string) {
  const requirements: GraduationRequirements = JSON.parse(
    readFileSync(`public/data/requirements/2024-${major}.json`, "utf8"),
  );
  return requirements.categories.flatMap((category) =>
    category.subcategories.flatMap((sub) =>
      sub.groups.map((group, index) => ({
        group,
        result: getGroupCondition(sub, index),
      })),
    ),
  );
}

test("他学類の科目は履修要覧の名称を使い、対象と除外条件は別々に示す", () => {
  const { result } = loadGroups("esys-ies").find(
    ({ group }) => group.handbookLabel === "他学群又は他学類の授業科目",
  )!;
  assert.equal(result.label, "他学群又は他学類の授業科目");
  assert.deepEqual(result.rows, [
    { label: "対象", value: "専門基礎科目・専門科目" },
    {
      label: "除外する科目番号",
      value: "FA、FG、FF2〜FF5、GB2〜GB4、FBA146〜FBA149、FBA15、FBA16、GA15 で始まる科目",
    },
    {
      label: "除外する区分",
      value: "総合科目、体育、外国語、情報、国語、芸術、博物館、教職、自由科目（特設）",
    },
  ]);
});

test("共通の要覧見出しを持つ必修の科目群を個別の名称で識別する", () => {
  const groups = loadGroups("coins-isys");
  const general = groups.filter(({ group }) =>
    group.handbookLabel?.startsWith("総合科目（ファーストイヤー"),
  );
  assert.deepEqual(
    general.map(({ result }) => result.label),
    ["ファーストイヤーセミナー", "学問への誘い"],
  );
  assert.deepEqual(
    groups.filter(({ group }) => group.handbookLabel === "情報").map(({ result }) => result.label),
    ["情報リテラシー（講義）", "情報リテラシー（演習）", "データサイエンス"],
  );
});

test("体育の年次・学期は短い見出しにし、代替の履修方法ごとの条件を表示する", () => {
  const groups = loadGroups("esys-eme");
  const { result } = groups.find(({ group }) => group.alternativeRules?.length)!;
  assert.equal(result.label, "3年次体育（春・秋または集中）");
  assert.deepEqual(result.rows, [
    { label: "履修方法", value: "次のいずれかの方法で履修" },
    {
      label: "対象（方法1）",
      value: "体育 › 工シス、応理（春学期3年次）、体育 › 工シス、応理（秋学期3年次）",
    },
    { label: "算入科目数（方法1）", value: "各区分 1 科目まで" },
    { label: "対象（方法2）", value: "体育 › 工シス、応理3年次（必修・集中）" },
  ]);
});

test("指定必修科目の代替名と単位、科目番号の制限を表示する", () => {
  const group: RequirementGroup = {
    id: "grup_example",
    includeRules: {
      courseNames: ["卒業研究A,卒業研究a", "卒業研究B"],
      allowedPrefixes: ["FG"],
    },
    courseCredits: [3, 2],
    excludeRules: { courseNames: ["対象外科目"] },
  };
  assert.deepEqual(getGroupCondition({ type: "required", groups: [group] }, 0).rows, [
    { label: "指定必修科目", value: "卒業研究A または 卒業研究a（3単位）、卒業研究B（2単位）" },
    { label: "指定必修科目の番号制限", value: "FG で始まる科目に限る" },
    { label: "除外する科目名", value: "対象外科目" },
  ]);
});

test("連続していない番号や桁数が異なる番号を範囲に含めない", () => {
  const group: RequirementGroup = {
    id: "grup_example",
    includeRules: {
      prefixes: ["AB1", "AB3", "AB4", "AB5", "AB20", "AB30", "AB40", "AB49", "AB50"],
    },
    excludeRules: { categories: [{ majorCategory: "A", middleCategory: "B", minorCategory: "C" }] },
  };
  assert.deepEqual(getGroupCondition({ type: "elective", groups: [group] }, 0).rows, [
    { label: "対象の科目番号", value: "AB1、AB3〜AB5、AB20、AB30、AB40、AB49、AB50 で始まる科目" },
    { label: "除外する区分", value: "A › B › C" },
  ]);
});

test("選択科目で番号と科目名のどちらからも算入できる場合に共通の制限と除外を区別する", () => {
  const { result } = loadGroups("coins-software").find(
    ({ group }) => group.includeRules?.courseNames?.length && group.includeRules.prefixes?.length,
  )!;
  assert.deepEqual(result.rows, [
    { label: "対象", value: "次のいずれかに該当する科目" },
    { label: "対象の科目番号", value: "GB2〜GB4、GA4 で始まる科目" },
    { label: "指定科目", value: "情報科学特別演習、情報特別演習I、情報特別演習II" },
    { label: "科目番号の制限", value: "GA、GB で始まる科目に限る" },
    { label: "除外する科目番号", value: "GB20、GB30、GB40 で始まる科目" },
  ]);
});

test("取り込んだ要件に要覧名がなくても長い科目一覧や除外条件を見出しに出さない", () => {
  const group: RequirementGroup = {
    id: "grup_example",
    includeRules: { courseNames: ["基礎", "応用", "演習"] },
    excludeRules: { prefixes: ["AB"] },
  };
  const selection = getGroupCondition({ type: "free", groups: [group] }, 0);
  assert.equal(selection.label, "基礎など");
  assert.deepEqual(selection.rows, [
    { label: "指定科目", value: "基礎、応用、演習" },
    { label: "除外する科目番号", value: "AB で始まる科目" },
  ]);
  const required = getGroupCondition({ type: "required", groups: [group] }, 0);
  assert.equal(required.label, undefined);
  assert.equal(required.rows[0].label, "指定必修科目");
});

test("対象指定のない選択科目はすべての科目から除外条件を引く", () => {
  const group: RequirementGroup = {
    id: "grup_example",
    excludeRules: { prefixes: ["AB"] },
  };
  assert.deepEqual(getGroupCondition({ type: "elective", groups: [group] }, 0).rows, [
    { label: "対象", value: "すべての科目" },
    { label: "除外する科目番号", value: "AB で始まる科目" },
  ]);
});
