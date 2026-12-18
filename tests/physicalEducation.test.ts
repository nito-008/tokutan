import assert from "node:assert/strict";
import { test } from "node:test";
import { completePhysicalEducation } from "../src/lib/calculator/physicalEducation";
import { getCourseIdsFromCategory } from "../src/lib/db/courseTypeMaster";
import type { Course } from "../src/types";

/**
 * @param id 科目番号
 * @param semester 実施学期
 * @param schedule 曜時限
 * @returns 体育の区分判定に使う科目
 */
function course(id: string, semester: string, schedule: string): Course {
  return {
    id,
    semester,
    schedule,
    name: "",
    method: "3",
    credits: 0.5,
    gradeYear: 3,
    instructor: "",
    description: "",
    notes: "",
    updatedAt: "",
  };
}

const master = [
  {
    name: "体育",
    children: [
      { name: "春", children: ["231328"] },
      { name: "秋", children: ["231329"] },
      { name: "別学類", children: ["231330"] },
    ],
  },
];

test("掲載漏れの発展体育を学期・曜時限が一致する区分に補い、元の区分は変更しない", () => {
  const result = completePhysicalEducation(master, [
    course("2334303", "春AB", "月4"),
    course("2334313", "秋AB", "月4"),
    course("2313283", "春AB", "月4"),
    course("2313293", "秋AB", "月4"),
    course("2313303", "春AB", "月3"),
    course("2234203", "春AB", "月4"),
    course("W940835", "春AB", "月4"),
  ]);
  assert.deepEqual(getCourseIdsFromCategory(result, "体育", "春"), ["231328", "2334303"]);
  assert.deepEqual(getCourseIdsFromCategory(result, "体育", "秋"), ["231329", "2334313"]);
  assert.deepEqual(getCourseIdsFromCategory(result, "体育", "別学類"), ["231330"]);
  assert.deepEqual(getCourseIdsFromCategory(master, "体育"), ["231328", "231329", "231330"]);
});

test("同じ時間に複数学類の授業があれば大分類だけを補う", () => {
  const result = completePhysicalEducation(master, [
    course("2313283", "春AB", "月4"),
    course("2313303", "春AB", "月4"),
    course("2399993", "春AB", "月4"),
  ]);
  assert.deepEqual(getCourseIdsFromCategory(result, "体育", "春"), ["231328"]);
  assert.deepEqual(getCourseIdsFromCategory(result, "体育", "別学類"), ["231330"]);
  assert.ok(getCourseIdsFromCategory(result, "体育").includes("2399993"));
});
