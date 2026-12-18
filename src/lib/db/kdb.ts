import type { Course, KdbCourse } from "~/types";
import { convertKdbCourse } from "~/types";

const KDB_URL = "https://raw.githubusercontent.com/s7tya/kdb-crawler/master/dist/kdb.json";

/**
 * @returns 最新のKDBをアプリの科目形式に変換した一覧
 */
export async function fetchKdb(): Promise<Course[]> {
  const response = await fetch(KDB_URL, { cache: "no-store" });
  if (!response.ok) throw new Error(`Failed to fetch kdb: ${response.status}`);
  const data: KdbCourse[] = await response.json();
  return data.map(convertKdbCourse);
}

// 科目を検索
export async function searchKdb(query: string): Promise<Course[]> {
  return searchKdbWithRelatedName(query);
}

export async function searchKdbWithRelatedName(
  query: string,
  relatedCourseId?: string,
): Promise<Course[]> {
  const normalizedQuery = query.toLowerCase().trim();

  if (!normalizedQuery && !relatedCourseId) return [];

  const allCourses = await fetchKdb();
  const relatedCourse = relatedCourseId
    ? allCourses.find((course) => course.id === relatedCourseId.toUpperCase())
    : undefined;
  const relatedCourses = relatedCourse
    ? allCourses.filter((course) => course.name === relatedCourse.name)
    : [];

  let results: Course[] = [];
  if (normalizedQuery) {
    const exactMatch = allCourses.find((course) => course.id === normalizedQuery.toUpperCase());
    if (exactMatch) {
      results = [exactMatch];
    } else {
      results = allCourses.filter(
        (course) =>
          course.id.toLowerCase().includes(normalizedQuery) ||
          course.name.toLowerCase().includes(normalizedQuery),
      );
      results = results.slice(0, 50);
    }
  }

  const seen = new Set<string>();
  const merged: Course[] = [];
  const pushUnique = (course: Course) => {
    if (seen.has(course.id)) return;
    seen.add(course.id);
    merged.push(course);
  };

  for (const course of relatedCourses) {
    pushUnique(course);
  }
  for (const course of results) {
    pushUnique(course);
  }

  return merged;
}
