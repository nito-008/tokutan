import { createProfile } from "../src/lib/db/profiles";
import { registerHooks } from "node:module";
import assert from "node:assert/strict";
import {
  getCourseIdsFromCategory,
  getCourseIdSetFromCategory,
} from "../src/lib/db/courseTypeMaster";
import { loadBundledRequirement } from "./helpers";
import { test } from "node:test";
import { importRequirements } from "../src/lib/db/import";
import { db } from "../src/lib/db/index";
import type { GraduationRequirements } from "../src/types";

const bundled = loadBundledRequirement("2024-esys-ies.json");
// Node単体ではViteのimport.meta.globを展開できない。
const hooks = registerHooks({
  load(url, context, next) {
    if (!url.endsWith("/db/requirements-loader.ts")) return next(url, context);
    return {
      format: "module",
      shortCircuit: true,
      source: "export async function loadAllRequirements(){return []}",
    };
  },
});
const { exportRequirementsObjectToJson, downloadRequirementsObject } =
  await import("../src/lib/db/export").finally(() => hooks.deregister());

test("利用中のDBにKdB・区分キャッシュを作らず、要件テーブルの書き換えも公開しない", () => {
  const tables = db.settings.db.tables.map((table) => table.name).sort();
  assert.deepEqual(tables, ["coursePlans", "enrollment", "profiles", "requirements", "settings"]);
  assert.ok(!("requirements" in db));
  assert.ok(!("table" in db));
});

test("旧配布キャッシュを無視し、取り込み済みの新旧の要件は残す", async (t) => {
  type Row = GraduationRequirements & { imported?: boolean };
  const rows: Row[] = [
    bundled,
    { ...bundled, id: "req-imported-123", isDefault: false },
    { ...bundled, id: "requ_existing", isDefault: false, imported: true },
  ];
  const table = db.settings.db.table<Row, string>("requirements");
  t.mock.method(table, "filter", (matches: (row: Row) => boolean) => ({
    toArray: async () => structuredClone(rows.filter(matches)),
  }));
  t.mock.method(table, "add", async (row: Row) => rows.push(row));
  const file = new File([JSON.stringify(bundled)], "requirements.json");
  const first = await importRequirements(file);
  const second = await importRequirements(file);
  assert.match(first.id, /^requ_[\w-]{21}$/);
  assert.notEqual(first.id, second.id);
  assert.notEqual(first.id, bundled.id);
  assert.equal(first.isDefault, false);
  const saved = await db.getImportedRequirements();
  assert.deepEqual(
    saved.map((r) => r.id),
    ["req-imported-123", "requ_existing", first.id, second.id],
  );
  assert.ok(saved.every((r) => !("imported" in r)));
});

test("空の卒業要件は取り込めない", async () => {
  const file = new File([JSON.stringify({ ...bundled, categories: [] })], "empty.json");
  await assert.rejects(importRequirements(file), /無効な要件ファイル/);
});

test("JSONの解析時に無限大になる必修単位数は保存しない", async (t) => {
  const save = t.mock.method(db, "addImportedRequirement", async () => bundled);
  const json = JSON.stringify(bundled).replace(
    /"requiredCredits":[0-9.]+/,
    '"requiredCredits":1e999',
  );
  assert.ok(json.includes("1e999"));
  await assert.rejects(importRequirements(json), /無効な要件ファイル/);
  assert.equal(save.mock.callCount(), 0);
});

test("旧形式のJSONは省略項目を補い、書き出し時に内部フラグを除く", async (t) => {
  const table = db.settings.db.table("requirements");
  t.mock.method(table, "add", async () => {});
  const { id, year, department, categories } = bundled;
  const req = await importRequirements(
    JSON.stringify({ id, year, department, categories, major: "  ", $schema: "requirements.json" }),
  );
  assert.ok(!("$schema" in req));
  assert.equal(req.major, undefined);
  assert.equal(req.totalCredits, 0);
  assert.ok(req.version);
  assert.ok(req.createdAt);
  const row = { ...req, imported: true };
  assert.deepEqual(JSON.parse(exportRequirementsObjectToJson(row)), req);
  assert.ok(row.imported);
});

test("基本情報やカテゴリ・サブカテゴリ・グループが不正な要件は保存しない", async (t) => {
  const save = t.mock.method(db, "addImportedRequirement", async () => bundled);
  const category = bundled.categories[0];
  const sub = category.subcategories[0];
  for (const change of [
    { id: " " },
    { department: " " },
    { year: 1899 },
    { year: 2101 },
    { year: 2024.5 },
    { totalCredits: -1 },
    { categories: [{}] },
    { categories: [{ ...category, subcategories: {} }] },
    ...[
      {},
      { ...sub, type: "free", minCredits: 2, maxCredits: 1 },
      { ...sub, groups: [{ id: "g", minCredits: 2, maxCredits: 1 }] },
      { ...sub, groups: [{ id: "g", includeRules: { categories: [{ majorCategory: "" }] } }] },
      { ...sub, groups: null },
      { ...sub, groups: [{}] },
      { ...sub, groups: [{ id: "g", requiredCredits: -1 }] },
      { ...sub, groups: [{ id: "g", includeRules: { categories: [{}] } }] },
    ].map((value) => ({ categories: [{ ...category, subcategories: [value] }] })),
  ]) {
    await assert.rejects(
      importRequirements(JSON.stringify({ ...bundled, ...change })),
      /無効な要件ファイル/,
    );
  }
  assert.equal(save.mock.callCount(), 0);
});

test("科目区分の集合は年度と階層ごとに再利用し、配列の変更や別マスターの影響を受けない", () => {
  const master = {
    2024: [
      {
        name: "大",
        children: ["A", { name: "中", children: ["B", { name: "小", children: ["C"] }] }],
      },
    ],
    2025: [{ name: "大", children: ["D"] }],
  };
  const ids = getCourseIdSetFromCategory(master, "大", undefined, undefined, 2024);
  assert.equal(ids, getCourseIdSetFromCategory(master, "大", "", "小", 2024));
  assert.notEqual(
    ids,
    getCourseIdSetFromCategory(structuredClone(master), "大", undefined, undefined, 2024),
  );
  assert.deepEqual([...ids], ["A", "B", "C"]);
  assert.deepEqual(
    [...getCourseIdSetFromCategory(master, "大", "中", undefined, 2024)],
    ["B", "C"],
  );
  assert.deepEqual([...getCourseIdSetFromCategory(master, "大", "中", "小", 2024)], ["C"]);
  assert.deepEqual(
    [...getCourseIdSetFromCategory(master, "大", undefined, undefined, 2025)],
    ["D"],
  );
  assert.equal(getCourseIdSetFromCategory(master, "大", undefined, undefined, 2026).size, 0);
  const copy = getCourseIdsFromCategory(master[2024], "大");
  copy.pop();
  assert.deepEqual(getCourseIdsFromCategory(master[2024], "大"), ["A", "B", "C"]);
});

test("保存名の禁止文字を置換し、クリック失敗時もリンクとURLを解放する", (t) => {
  const a = {
    download: "",
    click() {
      throw new Error("失敗");
    },
    remove: t.mock.fn(),
  };
  const revoke = t.mock.method(URL, "revokeObjectURL");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { createElement: () => a, body: { appendChild() {} } },
  });
  try {
    assert.throws(
      () => downloadRequirementsObject({ ...bundled, department: 'A/:*?"<>|B' }),
      /失敗/,
    );
    assert.match(a.download, /A-B/);
    assert.equal(revoke.mock.callCount(), 1);
    assert.equal(a.remove.mock.callCount(), 1);
  } finally {
    Reflect.deleteProperty(globalThis, "document");
  }
});

test("同時刻に作成したプロファイルにも別々のIDを発行する", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  t.mock.method(db.profiles, "add", async () => {});
  const first = await createProfile("甲", 2024, "学類");
  const second = await createProfile("乙", 2024, "学類");
  assert.notEqual(first.id, second.id);
});
