import type { CourseCatalog, GraduationRequirements, UserCourseRecord } from "~/types";
import type { CourseTypeMaster } from "../db/courseTypeMaster";
import { recommendCourses } from "./recommendations";

export interface RecommendationInput {
  requirements: GraduationRequirements;
  records: UserCourseRecord[];
  catalog: CourseCatalog;
  master: CourseTypeMaster;
}
export type Recommendations = ReturnType<typeof recommendCourses>;

// 科目ごとの再判定で、一覧の開閉やスクロールを止めない。
self.onmessage = ({ data }: MessageEvent<RecommendationInput>) => {
  const { requirements, records, catalog, master } = data;
  self.postMessage(recommendCourses(requirements, records, catalog, master));
};
