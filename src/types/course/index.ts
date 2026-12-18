import * as v from "valibot";

export const CourseSchema = v.object({
  id: v.pipe(v.string(), v.nonEmpty()),
  name: v.pipe(v.string(), v.nonEmpty()),
  credits: v.pipe(v.number(), v.minValue(0)),
});

export type Course = v.InferOutput<typeof CourseSchema>;
export type CourseCatalog = Record<number, Course[]>;
