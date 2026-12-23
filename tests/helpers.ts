import { readdirSync, readFileSync } from "node:fs";
import {
  isPassed,
  isInProgress,
  type GraduationRequirements,
  type RequirementSubcategory,
  type UserCourseRecord,
} from "../src/types";

const directory = "public/data/requirements";

/**
 * @param file 拡張子を含む配布要件のファイル名
 * @returns 呼び出しごとに独立した卒業要件
 */
export function loadBundledRequirement(file: string): GraduationRequirements {
  return JSON.parse(readFileSync(`${directory}/${file}`, "utf8"));
}

/** @returns 配布ファイル名と新たに読み込んだ卒業要件の一覧 */
export function loadAllBundledRequirements() {
  return readdirSync(directory)
    .filter((file) => file.endsWith(".json"))
    .map((file) => ({ file, requirement: loadBundledRequirement(file) }));
}

/**
 * @param totalCredits 卒業に必要な単位数
 * @param subcategories 専門科目に含める小区分
 * @returns 判定用の卒業要件
 */
export function createTestRequirement(
  totalCredits: number,
  ...subcategories: RequirementSubcategory[]
): GraduationRequirements {
  return createCategorizedRequirement(totalCredits, [
    { id: "ctgy_example", name: "専門科目", subcategories },
  ]);
}

/**
 * @param totalCredits 必要単位数
 * @param categories 判定対象の区分一覧
 * @returns 複数区分を持つテスト要件
 */
export function createCategorizedRequirement(
  totalCredits: number,
  categories: GraduationRequirements["categories"],
): GraduationRequirements {
  const date = "2026-01-01T00:00:00.000Z";
  return {
    id: "requ_example",
    year: 2024,
    department: "学類",
    totalCredits,
    categories,
    version: "1.0.0",
    createdAt: date,
    updatedAt: date,
  };
}

/**
 * @param record 科目情報と成績。学期の省略時は通年
 * @returns 成績に対応する修得・履修中の状態を持つ履修記録
 */
export function createTestRecord(
  record: Omit<UserCourseRecord, "isPassed" | "isInProgress" | "semester"> & {
    semester?: UserCourseRecord["semester"];
  },
): UserCourseRecord {
  return {
    semester: "full",
    ...record,
    isPassed: isPassed(record.grade),
    isInProgress: isInProgress(record.grade),
  };
}
