import assert from "node:assert/strict";
import { test } from "node:test";
import * as v from "valibot";
import type { CourseTypeMasterNode } from "../src/lib/db/courseTypeMaster";
import { CourseSchema } from "../src/types/course";
import { catalog, master } from "./catalog";

const year = v.pipe(v.string(), v.regex(/^\d{4}$/));
const KdbDataSchema = v.record(year, v.pipe(v.array(CourseSchema), v.nonEmpty()));
const text = v.pipe(v.string(), v.nonEmpty());
const node: v.GenericSchema<CourseTypeMasterNode> = v.object({
  name: text,
  children: v.array(v.union([text, v.lazy(() => node)])),
});

test("配布KdBは年度ごとに科目を収録し、科目区分も同じ年度の階層構造を持つ", () => {
  assert.ok(Object.keys(catalog).length > 0);
  assert.deepEqual(Object.keys(master), Object.keys(catalog));
  v.parse(KdbDataSchema, catalog);
  v.parse(v.record(year, v.pipe(v.array(node), v.nonEmpty())), master);
});
