import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { importRequirements } from "../src/lib/db/import";
import { db } from "../src/lib/db/index";
import type { GraduationRequirements } from "../src/types";

const bundled: GraduationRequirements = JSON.parse(
  readFileSync("public/data/requirements/2024-esys-ies.json", "utf8"),
);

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
