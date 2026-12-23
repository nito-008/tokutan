import * as v from "valibot";
import { NonNegativeNumberSchema } from "../common";

/** KdBの開講科目。年度は科目一覧のキーで表す。 */
export const CourseSchema = v.object({
  id: v.pipe(v.string(), v.nonEmpty()),
  name: v.pipe(v.string(), v.nonEmpty()),
  credits: NonNegativeNumberSchema,
});

export type Course = v.InferOutput<typeof CourseSchema>;
export type CourseCatalog = Record<number, Course[]>;
