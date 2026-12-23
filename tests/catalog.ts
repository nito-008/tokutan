import { createTestRecord } from "./helpers";
import type { UserCourseRecord } from "../src/types";
import { readFileSync } from "node:fs";
import type { CourseTypeMaster } from "../src/lib/db/courseTypeMaster";
import type { Course, CourseCatalog } from "../src/types/course";

export const master: CourseTypeMaster = JSON.parse(
  readFileSync("public/data/course-types.json", "utf8"),
);
export const catalog: CourseCatalog = JSON.parse(readFileSync("public/data/kdb.json", "utf8"));

const indexes = new Map<number, Map<string, Course>>();

/**
 * @param year 開講年度
 * @param courseId 科目番号
 * @returns 指定年度の科目。該当しない場合は例外を投げる
 */
export function findCatalogCourse(year: number, courseId: string): Course {
  let index = indexes.get(year);
  if (!index) {
    index = new Map(catalog[year]?.map((course) => [course.id, course]));
    indexes.set(year, index);
  }
  const course = index.get(courseId);
  if (!course) throw new Error(`KdBに科目がありません: ${year}年度 ${courseId}`);
  return course;
}

/**
 * @param year 開講年度
 * @param courseId 科目番号
 * @param grade 成績
 * @param category 科目区分
 * @returns 公式の科目名と単位数を反映した履修記録
 */
export function createCatalogRecord(
  year: number,
  courseId: string,
  grade: UserCourseRecord["grade"] = "A",
  category: UserCourseRecord["category"] = "A",
) {
  const course = findCatalogCourse(year, courseId);
  return createTestRecord({
    id: courseId,
    courseId,
    courseName: course.name,
    credits: course.credits,
    year,
    grade,
    category,
  });
}
