import {
  type Component,
  createEffect,
  createMemo,
  createSignal,
  onMount,
  Show,
  untrack,
} from "solid-js";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { updateSelectedRequirements } from "~/lib/db/profiles";
import { getAllRequirements } from "~/lib/db/requirements";
import {
  type DepartmentOption,
  findRequirement,
  getAvailableDepartments,
  getAvailableMajors,
  getAvailableYears,
  type MajorOption,
  type YearOption,
} from "~/lib/requirements/selector-utils";
import { useAppState, useAppStateActions } from "~/stores/appState";
import type { GraduationRequirements } from "~/types";

export const RequirementsSelector: Component = () => {
  const appState = useAppState();
  const { updateRequirements, updateProfile } = useAppStateActions();
  const [requirements, setRequirements] = createSignal<GraduationRequirements[]>([]);
  const [isLoading, setIsLoading] = createSignal(true);

  const [selectedYear, setSelectedYear] = createSignal<number | undefined>();
  const [selectedDepartment, setSelectedDepartment] = createSignal<string | undefined>();
  const [selectedMajor, setSelectedMajor] = createSignal<string | null | undefined>();
  const [selectedRequirementId, setSelectedRequirementId] = createSignal<string | undefined>();

  let selectionChangeSeq = 0;

  onMount(async () => {
    try {
      const allReqs = await getAllRequirements();
      setRequirements(allReqs);

      // 初期値を設定（1回のみ）
      const currentReq = appState()?.requirements;
      if (currentReq) {
        setSelectedYear(currentReq.year);
        setSelectedDepartment(currentReq.department);
        setSelectedMajor(currentReq.major ?? null);
        setSelectedRequirementId(currentReq.id);
      }
    } catch (error) {
      console.error("Failed to load requirements:", error);
    } finally {
      setIsLoading(false);
    }
  });

  createEffect(() => {
    const currentReq = appState()?.requirements;
    if (!currentReq) return;

    setRequirements((prev) => {
      const exists = prev.some((req) => req.id === currentReq.id);
      if (exists) return prev;
      return [...prev, currentReq];
    });

    if (currentReq.id === untrack(selectedRequirementId)) return;

    setSelectedYear(currentReq.year);
    setSelectedDepartment(currentReq.department);
    setSelectedMajor(currentReq.major ?? null);
    setSelectedRequirementId(currentReq.id);
  });

  const yearOptions = createMemo(() => getAvailableYears(requirements()));

  const departmentOptions = createMemo(() => {
    const year = selectedYear();
    if (!year) return [];
    return getAvailableDepartments(requirements(), year);
  });

  const majorOptions = createMemo(() => {
    const year = selectedYear();
    const dept = selectedDepartment();
    if (!year || !dept) return [];
    return getAvailableMajors(requirements(), year, dept);
  });

  const showMajorSelect = createMemo(() => majorOptions().length > 0);

  const updateRequirementsSelection = async (
    year: number,
    department: string,
    major: string | null,
    seq: number,
  ) => {
    const req = findRequirement(requirements(), year, department, major);
    if (!req) return;

    const profile = appState()?.profile;
    if (!profile) return;

    try {
      await updateSelectedRequirements(profile.id, req.id);
      if (seq !== selectionChangeSeq) return;
      setSelectedRequirementId(req.id);
      updateRequirements(req);
      updateProfile((current) => ({ ...current, selectedRequirementsId: req.id }));
    } catch (error) {
      console.error("Failed to update selected requirements:", error);
    }
  };

  const handleYearChange = (option: YearOption | null) => {
    selectionChangeSeq += 1;
    const year = option?.value;
    setSelectedYear(year);
    setSelectedDepartment(undefined);
    setSelectedMajor(undefined);
    setSelectedRequirementId(undefined);
  };

  const handleDepartmentChange = async (option: DepartmentOption | null) => {
    selectionChangeSeq += 1;
    const seq = selectionChangeSeq;
    const dept = option?.value;
    const year = selectedYear();
    setSelectedDepartment(dept);
    setSelectedMajor(undefined);
    setSelectedRequirementId(undefined);

    if (!dept || year === undefined) return;

    const majors = getAvailableMajors(requirements(), year, dept);

    if (majors.length === 0) {
      await updateRequirementsSelection(year, dept, null, seq);
    } else if (majors.length === 1) {
      setSelectedMajor(majors[0].value);
      await updateRequirementsSelection(year, dept, majors[0].value, seq);
    }
  };

  const handleMajorChange = async (option: MajorOption | null) => {
    selectionChangeSeq += 1;
    const seq = selectionChangeSeq;
    const year = selectedYear();
    const department = selectedDepartment();
    const major = option?.value ?? null;
    setSelectedMajor(major);
    setSelectedRequirementId(undefined);

    if (year !== undefined && department) {
      await updateRequirementsSelection(year, department, major, seq);
    }
  };

  const selectedYearOption = createMemo(() =>
    yearOptions().find((o) => o.value === selectedYear()),
  );

  const selectedDepartmentOption = createMemo(() =>
    departmentOptions().find((o) => o.value === selectedDepartment()),
  );

  const selectedMajorOption = createMemo(() =>
    majorOptions().find((o) => o.value === selectedMajor()),
  );

  return (
    <Show
      when={!isLoading()}
      fallback={<div class="h-control w-full animate-pulse bg-muted rounded-lg lg:flex-1" />}
    >
      <div class="flex w-full min-w-0 flex-col gap-4 lg:flex-1 lg:flex-row">
        <span class="text-sm font-medium text-foreground whitespace-nowrap lg:self-center">
          卒業要件:
        </span>

        <div class="flex min-w-0 flex-1 flex-col gap-4 sm:flex-row">
          <Select
            class="w-full sm:w-40 sm:shrink-0"
            value={selectedYearOption()}
            onChange={handleYearChange}
            options={yearOptions()}
            optionValue="value"
            placeholder="入学年度を選択"
            itemComponent={(selectProps) => (
              <SelectItem item={selectProps.item}>{selectProps.item.rawValue.label}</SelectItem>
            )}
          >
            <SelectTrigger aria-label="入学年度" title={selectedYearOption()?.label}>
              <SelectValue<YearOption>>
                {(state) => state.selectedOption()?.label || "入学年度を選択"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent />
          </Select>

          <Show when={selectedYear()}>
            <Select
              class="w-full min-w-0 sm:flex-2"
              value={selectedDepartmentOption()}
              onChange={handleDepartmentChange}
              options={departmentOptions()}
              optionValue="value"
              placeholder="学類を選択"
              itemComponent={(selectProps) => (
                <SelectItem item={selectProps.item}>{selectProps.item.rawValue.label}</SelectItem>
              )}
            >
              <SelectTrigger aria-label="学類" title={selectedDepartmentOption()?.label}>
                <SelectValue<DepartmentOption>>
                  {(state) => state.selectedOption()?.label || "学類を選択"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent />
            </Select>
          </Show>

          <Show when={selectedDepartment() && showMajorSelect()}>
            <Select
              class="w-full min-w-0 sm:flex-3"
              value={selectedMajorOption()}
              onChange={handleMajorChange}
              options={majorOptions()}
              optionValue="value"
              placeholder="専攻を選択"
              itemComponent={(selectProps) => (
                <SelectItem item={selectProps.item}>{selectProps.item.rawValue.label}</SelectItem>
              )}
            >
              <SelectTrigger aria-label="専攻" title={selectedMajorOption()?.label}>
                <SelectValue<MajorOption>>
                  {(state) => state.selectedOption()?.label || "専攻を選択"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent />
            </Select>
          </Show>
        </div>
      </div>
    </Show>
  );
};
