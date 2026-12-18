import { readFileSync } from "node:fs";
import * as v from "valibot";
import type { CourseTypeMaster } from "../src/lib/db/courseTypeMaster";
import { CourseSchema, type CourseCatalog } from "../src/types/course";

export const master: CourseTypeMaster = JSON.parse(
  readFileSync("public/data/course-types.json", "utf8"),
);
export const catalog: CourseCatalog = v.parse(
  v.record(v.string(), v.array(CourseSchema)),
  JSON.parse(readFileSync("public/data/kdb.json", "utf8")),
);
