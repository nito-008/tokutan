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

type Data = { kdb: CourseCatalog; master: CourseTypeMaster };
export type RecommendationRequest =
  | RecommendationInput
  | ({ type: "init" } & Data)
  | ({ type: "compute"; requestId: number } & Pick<
      RecommendationInput,
      "requirements" | "records"
    > &
      Partial<Data>);
let retained: Data | undefined;

/**
 * @param event 初期化、再利用時の判定依頼、または従来の単発依頼
 * @returns 初期化時は応答せず、判定時は依頼形式に対応した結果を送る
 */
self.onmessage = ({ data }: MessageEvent<RecommendationRequest>) => {
  if (!("type" in data)) {
    self.postMessage(recommendCourses(data.requirements, data.records, data.catalog, data.master));
    return;
  }
  if (data.type === "init") {
    retained = data;
    return;
  }
  const { requestId, requirements, records } = data;
  try {
    const catalog = data.kdb ?? retained?.kdb;
    const master = data.master ?? retained?.master;
    if (!catalog || !master) throw new Error("開講科目または科目区分が未指定です");
    const sections = recommendCourses(requirements, records, catalog, master);
    self.postMessage({ type: "result", requestId, sections });
  } catch (error) {
    self.postMessage({
      type: "error",
      requestId,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
