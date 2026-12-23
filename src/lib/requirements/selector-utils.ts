import type { GraduationRequirements } from "~/types";

export interface YearOption {
  value: number;
  label: string;
}

export interface DepartmentOption {
  value: string;
  label: string;
}

export interface MajorOption {
  value: string | null;
  label: string;
}

/**
 * 全要件から利用可能な年度一覧を抽出（重複なし、降順）
 */
export function getAvailableYears(requirements: GraduationRequirements[]): YearOption[] {
  const years = [...new Set(requirements.map((r) => r.year))].sort((a, b) => b - a);
  return years.map((year) => ({
    value: year,
    label: `${year}年度入学`,
  }));
}

/**
 * 指定年度で利用可能な学類一覧を抽出（重複なし）
 */
export function getAvailableDepartments(
  requirements: GraduationRequirements[],
  year: number,
): DepartmentOption[] {
  const departments = [
    ...new Set(requirements.filter((r) => r.year === year).map((r) => r.department)),
  ];
  return departments.map((dept) => ({
    value: dept,
    label: dept,
  }));
}

/**
 * @param requirements 利用可能な卒業要件
 * @param year 入学年度
 * @param department 学類
 * @returns 指定年度・学類の専攻を初出順に並べた選択肢
 */
export function getAvailableMajors(
  requirements: GraduationRequirements[],
  year: number,
  department: string,
): MajorOption[] {
  const filtered = requirements.filter((r) => r.year === year && r.department === department);

  const majors = filtered
    .map((r) => r.major)
    .filter((major): major is string => typeof major === "string" && major.trim().length > 0);

  return [...new Set(majors)].map((major) => ({
    value: major,
    label: major,
  }));
}

/**
 * @param requirements 同梱要件の後にインポート要件を追加した一覧
 * @param year 入学年度
 * @param department 学類
 * @param major 専攻。専攻なしの場合は null
 * @returns 条件に一致する最後の要件。同じ条件では後から追加したインポート要件を優先する
 */
export function findRequirement(
  requirements: GraduationRequirements[],
  year: number,
  department: string,
  major: string | null,
): GraduationRequirements | undefined {
  return requirements.findLast((r) => {
    if (r.year !== year || r.department !== department) return false;
    if (major === null) {
      return r.major === undefined || r.major === null;
    }
    return r.major === major;
  });
}

/**
 * @param requirements 利用可能な卒業要件
 * @param selectedId 前回選択した要件ID
 * @returns 保存済みの選択がない場合は配布データの既定の要件
 */
export function initialRequirement(
  requirements: GraduationRequirements[],
  selectedId?: string | null,
) {
  return (
    requirements.find((r) => r.id === selectedId) ?? requirements.find((r) => r.isDefault) ?? null
  );
}
