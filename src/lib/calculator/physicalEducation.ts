import type { Course } from "~/types";
import { type CourseTypeMasterNode, getCourseIdsFromCategory } from "../db/courseTypeMaster";

/**
 * KDBの基礎・応用・発展体育を使って科目区分の掲載漏れを補う。
 * @param master 配布された科目区分
 * @param courses KDBの全科目
 * @returns 既存の割り当てを優先して補完した科目区分
 */
export function completePhysicalEducation(
  master: CourseTypeMasterNode[],
  courses: Course[],
): CourseTypeMasterNode[] {
  const sports = master.find((node) => node.name === "体育");
  if (!sports) return master;

  const completed = structuredClone(sports);
  const groups = completed.children.flatMap((child) =>
    typeof child === "string"
      ? []
      : [
          {
            node: child,
            prefixes: getCourseIdsFromCategory(master, sports.name, child.name),
          },
        ],
  );
  const known = getCourseIdsFromCategory(master, sports.name);
  const slots = new Map<string, Set<CourseTypeMasterNode>>();
  const missing = new Map<string, string>();

  for (const course of courses) {
    if (!/^2[123]/.test(course.id)) continue;
    const slot = JSON.stringify([course.id.slice(0, 2), course.semester, course.schedule]);
    if (!known.some((prefix) => course.id.startsWith(prefix))) {
      missing.set(course.id, slot);
      continue;
    }

    // 集中講義やオンラインのみの科目は曜時限から対象学類を区別できない。
    if (!course.semester || !/[月火水木金土日]\d/.test(course.schedule)) continue;
    const matches = slots.get(slot) ?? new Set<CourseTypeMasterNode>();
    for (const { node, prefixes } of groups) {
      if (prefixes.some((prefix) => course.id.startsWith(prefix))) matches.add(node);
    }
    slots.set(slot, matches);
  }

  for (const [id, slot] of missing) {
    const matches = slots.get(slot);
    // 学類別の区分が一意でない科目は、大分類の体育にだけ含める。
    const target = matches?.size === 1 ? [...matches][0] : completed;
    target.children.push(id);
  }
  return master.map((node) => (node === sports ? completed : node));
}
