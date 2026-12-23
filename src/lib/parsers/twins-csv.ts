import type { TwinsCourse } from "~/types";
import {
  isGrade,
  isPassed,
  isFailed,
  isInProgress,
  type CourseCategory,
} from "~/types/enrollment/grade";
const yearPattern = /^[0-9]+$/;
const creditsPattern = /^[+-]?(?:[0-9]+(?:[.][0-9]*)?|[.][0-9]+)$/;

/**
 * @param csvContent TWINSの成績CSV
 * @returns 全行が正常な場合の科目一覧
 * @throws 不正な行があれば部分的な取り込みを防ぐために例外を投げる
 */
export function parseTwinsCsv(csvContent: string): TwinsCourse[] {
  const { courses, rowErrors } = parseTwinsCsvDetailed(csvContent);
  if (rowErrors.length) throw new Error(rowErrors.join("\n"));
  return courses;
}

/**
 * @param text CSV全文
 * @returns 空行を除いたレコードと開始行番号、引用符のエラー
 */
function* csvRecords(text: string) {
  let start = 1,
    line = 1;
  let fields: string[] = [];
  let field = "";
  let quoted = false,
    closed = false;
  let error = "";
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    const newline = c === "\r" || c === "\n";
    const crlf = c === "\r" && text[i + 1] === "\n";
    if (quoted && c !== undefined) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else {
        field += c;
        if (crlf) {
          field += "\n";
          i++;
        }
        if (newline) line++;
      }
      continue;
    }
    if (c === undefined || newline || c === ",") {
      if (quoted) error = "引用符が閉じられていません";
      if (fields.length || field.trim() || closed || error || c === ",") {
        fields.push(field.trim());
        if (c !== ",") yield { fields, start, error };
      }
      field = "";
      closed = false;
      if (c !== ",") {
        fields = [];
        error = "";
        if (crlf) i++;
        start = ++line;
      }
    } else if (c === '"' && !closed && !field.trim()) {
      quoted = true;
      field = "";
    } else {
      if (c === '"' || (closed && c.trim())) error = "引用符の位置が不正です";
      field += c;
    }
  }
}

/**
 * @param course 検査対象の科目
 * @returns 科目の不正な項目を示すメッセージ
 */
function courseErrors(course: TwinsCourse): string[] {
  const errors: string[] = [];
  if (!course.courseName.trim()) errors.push("科目名がありません");
  if (!course.courseId.trim() && course.finalGrade !== "認") errors.push("科目番号がありません");
  if (!Number.isFinite(course.credits) || course.credits < 0) errors.push("単位数が不正です");
  if (!Number.isInteger(course.year) || course.year < 1900 || course.year > 2100)
    errors.push("年度が不正です");
  return errors;
}

/**
 * @param csvContent TWINSの成績CSV
 * @returns 正常な科目と、不正なレコードの開始行ごとのエラー
 */
export function parseTwinsCsvDetailed(csvContent: string): {
  courses: TwinsCourse[];
  rowErrors: string[];
} {
  const records = csvRecords(csvContent);
  const header = records.next().value;
  if (!header) throw new Error("CSVファイルにデータがありません");
  if (
    header.error ||
    !header.fields.some((f) => f.includes("学籍番号")) ||
    !header.fields.some((f) => f.includes("科目番号"))
  )
    throw new Error("TWINSの成績CSVファイルではないようです");
  const courses: TwinsCourse[] = [];
  const rowErrors: string[] = [];
  for (const { fields, start, error } of records) {
    const prefix = "行 " + start + ": ";
    if (error || fields.length !== 11) {
      rowErrors.push(
        prefix + (error || (fields.length < 11 ? "列数が不足しています" : "列数が多すぎます")),
      );
      continue;
    }
    const [
      studentId,
      studentName,
      courseId,
      courseName,
      credits,
      springGrade,
      fallGrade,
      rawGrade,
      category,
      year,
      type,
    ] = fields;
    const finalGrade = rawGrade || "-";
    if (!isGrade(finalGrade)) {
      rowErrors.push(prefix + "総合評価が不正です");
      continue;
    }
    const course: TwinsCourse = {
      studentId,
      studentName,
      courseId,
      courseName,
      credits: creditsPattern.test(credits) ? Number(credits) : NaN,
      springGrade,
      fallGrade,
      finalGrade,
      category: parseCategory(category),
      year: yearPattern.test(year) ? Number(year) : NaN,
      type,
    };
    const errors = courseErrors(course);
    if (errors.length) rowErrors.push(prefix + errors.join("、"));
    else courses.push(course);
  }
  if (!courses.length && !rowErrors.length) throw new Error("CSVファイルにデータがありません");
  return { courses, rowErrors };
}

// 科目区分をパース
function parseCategory(category: string): CourseCategory {
  const normalized = category.trim().toUpperCase();
  if (normalized === "A" || normalized === "B" || normalized === "C") {
    return normalized;
  }
  return "C"; // デフォルト
}

// バリデーション結果
export interface ValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  summary: {
    totalCourses: number;
    passedCourses: number;
    inProgressCourses: number;
    failedCourses: number;
    totalCredits: number;
    earnedCredits: number;
  };
}

/**
 * @param courses 検査対象の科目一覧
 * @param rowErrors CSV解析時の行エラー
 * @returns 検査結果と正常な科目の集計
 */
export function validateTwinsCourses(
  courses: TwinsCourse[],
  rowErrors: string[] = [],
): ValidationResult {
  const errors = [...rowErrors];
  const warnings: string[] = [];

  let passedCourses = 0;
  let inProgressCourses = 0;
  let failedCourses = 0;
  let earnedCredits = 0;
  let totalCredits = 0;

  for (const [index, course] of courses.entries()) {
    const problems = courseErrors(course);
    if (problems.length) {
      errors.push("科目 " + (index + 1) + ": " + problems.join("、"));
      continue;
    }
    totalCredits += course.credits;

    if (isPassed(course.finalGrade)) {
      passedCourses++;
      earnedCredits += course.credits;
    } else if (isInProgress(course.finalGrade)) {
      inProgressCourses++;
    } else if (isFailed(course.finalGrade)) {
      failedCourses++;
    }

    // 警告チェック
    if (course.credits === 0) {
      warnings.push(`${course.courseName}: 単位数が0以下です`);
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    summary: {
      totalCourses: courses.length,
      passedCourses,
      inProgressCourses,
      failedCourses,
      totalCredits,
      earnedCredits,
    },
  };
}
