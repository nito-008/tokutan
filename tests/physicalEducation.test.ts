import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import * as v from "valibot";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import {
  type CourseTypeMasterNode,
  getCourseIdsFromCategory,
} from "../src/lib/db/courseTypeMaster";
import type { GraduationRequirements, UserCourseRecord } from "../src/types";
import { convertKdbCourse, KdbCourseSchema } from "../src/types/course";

const master: CourseTypeMasterNode[] = JSON.parse(
  readFileSync("public/data/course-types.json", "utf8"),
);
const courses = v
  .parse(v.array(KdbCourseSchema), JSON.parse(readFileSync("public/data/kdb.json", "utf8")))
  .map(convertKdbCourse);
const directory = "public/data/requirements";

test("工シス・応理の発展体育は春秋それぞれの科目番号を収録する", () => {
  const spring = getCourseIdsFromCategory(master, "体育", "工シス、応理（春学期3年次）");
  const fall = getCourseIdsFromCategory(master, "体育", "工シス、応理（秋学期3年次）");
  assert.ok(spring.includes("2334303"));
  assert.ok(fall.includes("2334313"));
  assert.ok(!spring.includes("2334313"));
  assert.ok(!fall.includes("2334303"));
});

for (const file of readdirSync(directory).filter((name) => name.endsWith(".json"))) {
  const requirements: GraduationRequirements = JSON.parse(
    readFileSync(`${directory}/${file}`, "utf8"),
  );
  const groups = requirements.categories.flatMap((category) =>
    category.subcategories.flatMap((sub) => sub.groups ?? []),
  );

  test(`${file} の要件が参照する科目区分はすべて公式データに存在する`, () => {
    for (const group of groups) {
      for (const rules of [
        group.includeRules,
        group.excludeRules,
        ...(group.alternativeRules ?? []),
      ]) {
        for (const entry of rules?.categories ?? []) {
          if (!entry.majorCategory) continue;
          const ids = getCourseIdsFromCategory(
            master,
            entry.majorCategory,
            entry.middleCategory,
            entry.minorCategory,
          );
          assert.ok(ids.length > 0, JSON.stringify(entry));
        }
      }
    }
  });

  test(`${file} で発展体育バスケットボールの春・秋を体育に各0.5単位だけ計上する`, () => {
    const records: UserCourseRecord[] = ["2334303", "2334313"].map((courseId, index) => ({
      id: courseId,
      courseId,
      courseName: `発展体育バスケットボール(${index ? "秋" : "春"})`,
      credits: 0.5,
      semester: index ? "fall" : "spring",
      year: 2026,
      grade: "A",
      category: "A",
      isPassed: true,
      isInProgress: false,
    }));
    const result = calculateRequirementStatus(requirements, records, courses, master);
    const common = result.categoryStatuses.find((c) => c.categoryName === "基礎科目共通科目");
    const type = requirements.department === "工学システム学類" ? "required" : "elective";
    const sports = common?.subcategoryStatuses.find((s) => s.subcategoryType === type);
    const statuses = result.categoryStatuses.flatMap((category) =>
      category.subcategoryStatuses.flatMap((sub) => sub.groupStatuses),
    );
    assert.equal(sports?.earnedCredits, 1);
    assert.deepEqual(
      statuses
        .flatMap((entry) => entry.matchedCourses)
        .filter((course) => course.isPassed)
        .map((course) => course.courseId)
        .sort(),
      ["2334303", "2334313"],
    );
  });
}
