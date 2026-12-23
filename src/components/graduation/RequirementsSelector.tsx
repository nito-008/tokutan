import { type Component, createEffect, createMemo, createSignal, onMount, Show } from "solid-js";
import { OptionSelect } from "~/components/graduation/OptionSelect";
import { updateSelectedRequirements } from "~/lib/db/profiles";
import { getAllRequirements } from "~/lib/db/requirements";
import { createRequirementSelection } from "~/lib/requirements/use-requirement-selection";
import { useAppStateActions } from "~/stores/appState";
import type { GraduationRequirements } from "~/types";

/** @returns 保存済みの卒業要件を切り替える選択欄 */
export const RequirementsSelector: Component = () => {
  const { appState, selectRequirements } = useAppStateActions();
  const [fallback, setFallback] = createSignal<GraduationRequirements[]>([]);
  const [isLoading, setIsLoading] = createSignal(!appState()?.availableRequirements);
  // 復元前に空の選択欄を作ると、後続のダイアログとARIA参照用IDの発行順が入れ替わる。
  const [restored, setRestored] = createSignal(false);
  const current = createMemo(() => appState()?.requirements);
  const available = createMemo(() => appState()?.availableRequirements ?? fallback());
  const requirements = createMemo(() => {
    const list = available();
    const selected = current();
    return selected && !list.some((req) => req.id === selected.id) ? [...list, selected] : list;
  });

  let saves = Promise.resolve();
  let revision = 0;
  let isCommitting = false;
  const {
    selectedYear,
    selectedDepartment,
    yearOptions,
    departmentOptions,
    majorOptions,
    showMajorSelect,
    selectedYearOption,
    selectedDepartmentOption,
    selectedMajorOption,
    restore,
    handleYearChange,
    handleDepartmentChange,
    handleMajorChange,
  } = createRequirementSelection(requirements, saveSelection);

  if (isLoading())
    onMount(async () => {
      try {
        if (!appState()?.availableRequirements) setFallback(await getAllRequirements());
      } catch (error) {
        console.error("Failed to load requirements:", error);
      } finally {
        setIsLoading(false);
      }
    });

  createEffect(() => {
    const selected = current();
    if (!isCommitting) restore(selected);
    setRestored(true);
  });

  /** @param requirement 選択が完了した要件。未確定の操作でも以前の復元を無効にする */
  function saveSelection(requirement?: GraduationRequirements): void {
    const request = ++revision;
    const profile = appState()?.profile;
    if (!requirement || !profile) return;
    saves = saves.then(async () => {
      if (request !== revision || appState()?.profile.id !== profile.id) return;
      try {
        const updatedAt = await updateSelectedRequirements(profile.id, requirement.id);
        if (appState()?.profile.id !== profile.id) return;
        // 保存中に次の選択が始まっていても、失敗時の復元先は直近の保存内容にする。
        isCommitting = true;
        try {
          selectRequirements(requirement, updatedAt);
        } finally {
          isCommitting = false;
        }
      } catch (error) {
        if (request === revision) restore(current());
        console.error("Failed to update selected requirements:", error);
      }
    });
  }

  return (
    <Show
      when={!isLoading()}
      fallback={<div class="h-control w-full animate-pulse bg-muted rounded-lg lg:flex-1" />}
    >
      <Show when={restored()}>
        <div class="flex w-full min-w-0 flex-col gap-4 lg:flex-1 lg:flex-row">
          <div class="flex min-w-0 flex-1 flex-col gap-4 sm:flex-row">
            <OptionSelect
              class="w-full sm:w-40 sm:shrink-0"
              value={selectedYearOption()}
              onChange={handleYearChange}
              options={yearOptions()}
              placeholder="入学年度を選択"
              ariaLabel="入学年度"
              title={selectedYearOption()?.label}
            />

            <Show when={selectedYear()}>
              <OptionSelect
                class="w-full min-w-0 sm:flex-2"
                value={selectedDepartmentOption()}
                onChange={handleDepartmentChange}
                options={departmentOptions()}
                placeholder="学類を選択"
                ariaLabel="学類"
                title={selectedDepartmentOption()?.label}
              />
            </Show>

            <Show when={selectedDepartment() && showMajorSelect()}>
              <OptionSelect
                class="w-full min-w-0 sm:flex-3"
                value={selectedMajorOption()}
                onChange={handleMajorChange}
                options={majorOptions()}
                placeholder="専攻を選択"
                ariaLabel="専攻"
                title={selectedMajorOption()?.label}
              />
            </Show>
          </div>
        </div>
      </Show>
    </Show>
  );
};
