import { type Accessor, batch, createMemo, createSignal } from "solid-js";
import type { GraduationRequirements } from "~/types";
import {
  type YearOption,
  type DepartmentOption,
  type MajorOption,
  findRequirement,
  getAvailableYears,
  getAvailableDepartments,
  getAvailableMajors,
} from "./selector-utils";

interface Selection {
  id?: string;
  year?: number;
  department?: string;
  major?: string | null;
}

/**
 * @param requirements 利用可能な卒業要件
 * @param onChange 利用者の操作時に、確定した要件または未確定を通知する関数
 * @returns 年度・学類・専攻の選択肢、選択値と変更操作
 */
export function createRequirementSelection(
  requirements: Accessor<GraduationRequirements[]>,
  onChange?: (requirement: GraduationRequirements | undefined) => void,
) {
  const [selection, setSelection] = createSignal<Selection>({});
  const selectedYear = createMemo(() => selection().year);
  const selectedDepartment = createMemo(() => selection().department);
  const yearOptions = createMemo(() => getAvailableYears(requirements()));
  const departmentOptions = createMemo(() => {
    const year = selectedYear();
    return year ? getAvailableDepartments(requirements(), year) : [];
  });
  const majorOptions = createMemo(() => {
    const year = selectedYear();
    const department = selectedDepartment();
    return year && department ? getAvailableMajors(requirements(), year, department) : [];
  });
  const showMajorSelect = createMemo(() => majorOptions().length > 0);
  const selectedRequirement = createMemo(() => {
    const { id, year, department, major } = selection();
    if (id) {
      const restored = requirements().find((r) => r.id === id);
      if (restored) return restored;
    }
    if (!year || !department || (showMajorSelect() && major === undefined)) return undefined;
    return findRequirement(requirements(), year, department, major ?? null);
  });

  /** @param requirement 保存済みの要件。省略時は未選択に戻す */
  function restore(requirement?: GraduationRequirements | null): void {
    setSelection(
      requirement
        ? {
            id: requirement.id,
            year: requirement.year,
            department: requirement.department,
            major: requirement.major ?? null,
          }
        : {},
    );
  }

  /** @param option 新しい入学年度 */
  function handleYearChange(option: YearOption | null): void {
    setSelection({ year: option?.value });
    onChange?.(undefined);
  }

  /** @param option 新しい学類 */
  function handleDepartmentChange(option: DepartmentOption | null): void {
    batch(() => {
      setSelection({ year: selectedYear(), department: option?.value });
      const majors = majorOptions();
      if (majors.length === 1) setSelection((prev) => ({ ...prev, major: majors[0].value }));
    });
    onChange?.(selectedRequirement());
  }

  /** @param option 新しい専攻 */
  function handleMajorChange(option: MajorOption | null): void {
    setSelection({ year: selectedYear(), department: selectedDepartment(), major: option?.value });
    onChange?.(selectedRequirement());
  }

  return {
    selectedYear,
    selectedDepartment,
    yearOptions,
    departmentOptions,
    majorOptions,
    showMajorSelect,
    selectedRequirement,
    selectedYearOption: createMemo(() => yearOptions().find((o) => o.value === selectedYear())),
    selectedDepartmentOption: createMemo(() =>
      departmentOptions().find((o) => o.value === selectedDepartment()),
    ),
    selectedMajorOption: createMemo(() =>
      majorOptions().find((o) => o.value === selection().major),
    ),
    restore,
    handleYearChange,
    handleDepartmentChange,
    handleMajorChange,
  };
}
