import { nanoid } from "nanoid";
import type { EnrollmentData, TwinsCourse, UserCourseRecord } from "~/types";
import { isFailed, isInProgress, isPassed } from "~/types/enrollment/grade";
import { db } from "./index";

// プロファイルの履修データを取得
export async function getEnrollment(profileId: string): Promise<EnrollmentData | undefined> {
  return db.enrollment.where("profileId").equals(profileId).first();
}

/**
 * @param data 保存する履修データ
 * @param now 保存時の更新日時
 * @returns 履修データのID
 */
export async function saveEnrollment(
  data: EnrollmentData,
  now = new Date().toISOString(),
): Promise<string> {
  const enrollment: EnrollmentData = {
    ...data,
    updatedAt: now,
    importedAt: data.importedAt || now,
  };
  await db.enrollment.put(enrollment);
  return enrollment.id;
}

/**
 * @param profileId 取り込み先のプロファイルID
 * @param twinsCourses 解析済みの科目一覧
 * @returns 保存した履修データ
 */
export async function importTwinsData(
  profileId: string,
  twinsCourses: TwinsCourse[],
): Promise<EnrollmentData> {
  const now = new Date().toISOString();

  // TWINSデータをUserCourseRecordに変換
  const courses: UserCourseRecord[] = twinsCourses.map((tc) => ({
    id: `course-${profileId}-${nanoid()}`,
    courseId: tc.courseId,
    courseName: tc.courseName,
    credits: tc.credits,
    grade: tc.finalGrade,
    year: tc.year,
    semester: determineSemester(tc),
    category: tc.category,
    isPassed: isPassed(tc.finalGrade),
    isInProgress: isInProgress(tc.finalGrade),
  }));

  // 既存データを取得（IDの引き継ぎのみ）
  const existing = await getEnrollment(profileId);

  const enrollment: EnrollmentData = {
    id: existing?.id || `enrollment-${profileId}`,
    profileId,
    courses,
    importedAt: now,
    updatedAt: now,
  };

  await saveEnrollment(enrollment, now);
  return enrollment;
}

// 学期を判定
function determineSemester(tc: TwinsCourse): "spring" | "fall" | "full" {
  const hasSpring = tc.springGrade && tc.springGrade !== "-";
  const hasFall = tc.fallGrade && tc.fallGrade !== "-";

  if (hasSpring && hasFall) return "full";
  if (hasSpring) return "spring";
  if (hasFall) return "fall";
  return "spring"; // デフォルト
}

// 履修データを削除
export async function deleteEnrollment(profileId: string): Promise<void> {
  await db.enrollment.where("profileId").equals(profileId).delete();
}

/**
 * @param profileId プロファイルID
 * @param course 追加する履修記録
 * @returns 保存完了時に解決するPromise
 */
export async function addCourse(
  profileId: string,
  course: Omit<UserCourseRecord, "id">,
): Promise<void> {
  const enrollment = await getEnrollment(profileId);
  if (!enrollment) {
    throw new Error("Enrollment not found");
  }

  const newCourse: UserCourseRecord = {
    ...course,
    id: `course-${profileId}-${nanoid()}`,
  };

  enrollment.courses.push(newCourse);
  await saveEnrollment(enrollment);
}

// 科目を削除
export async function removeCourse(profileId: string, courseRecordId: string): Promise<void> {
  const enrollment = await getEnrollment(profileId);
  if (!enrollment) return;

  enrollment.courses = enrollment.courses.filter((c) => c.id !== courseRecordId);
  await saveEnrollment(enrollment);
}

/**
 * @param profileId プロファイルID
 * @param courseRecordId 履修記録ID
 * @param updates 変更項目
 * @returns 更新完了時に解決するPromise
 */
export async function updateCourse(
  profileId: string,
  courseRecordId: string,
  updates: Partial<UserCourseRecord>,
): Promise<void> {
  const enrollment = await getEnrollment(profileId);
  if (!enrollment) return;

  const index = enrollment.courses.findIndex((c) => c.id === courseRecordId);
  if (index >= 0) {
    const course = { ...enrollment.courses[index], ...updates };
    if (updates.grade !== undefined) {
      course.isPassed = updates.isPassed ?? isPassed(updates.grade);
      course.isInProgress = updates.isInProgress ?? isInProgress(updates.grade);
    }
    enrollment.courses[index] = course;
    await saveEnrollment(enrollment);
  }
}

/**
 * @param profileId 集計対象のプロファイルID
 * @returns 単位数と成績別の科目数
 */
export async function getEnrollmentStats(profileId: string): Promise<{
  totalCredits: number;
  earnedCredits: number;
  inProgressCredits: number;
  passedCount: number;
  failedCount: number;
  inProgressCount: number;
}> {
  const enrollment = await getEnrollment(profileId);
  const stats = {
    totalCredits: 0,
    earnedCredits: 0,
    inProgressCredits: 0,
    passedCount: 0,
    failedCount: 0,
    inProgressCount: 0,
  };
  for (const { grade, credits } of enrollment?.courses ?? []) {
    stats.totalCredits += credits;
    if (isPassed(grade)) {
      stats.earnedCredits += credits;
      stats.passedCount++;
    } else if (isInProgress(grade)) {
      stats.inProgressCredits += credits;
      stats.inProgressCount++;
    } else if (isFailed(grade)) stats.failedCount++;
  }
  return stats;
}
