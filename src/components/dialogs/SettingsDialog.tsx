import { type Component, createEffect, createMemo, createSignal, on, Show } from "solid-js";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { OptionSelect } from "~/components/graduation/OptionSelect";
import { downloadRequirementsObject } from "~/lib/db/export";
import { importRequirements } from "~/lib/db/import";
import { getAllRequirements } from "~/lib/db/requirements";
import { createRequirementSelection } from "~/lib/requirements/use-requirement-selection";
import {
  useOptionalAppState,
  useOptionalAppStateSetter,
  refreshAvailableRequirements,
} from "~/stores/appState";
import type { GraduationRequirements } from "~/types";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  onImportComplete: () => void | Promise<void>;
}

/**
 * @param props 開閉状態と閉じる操作、インポート後の処理
 * @returns 卒業要件の設定ダイアログ
 */
export const SettingsDialog: Component<SettingsDialogProps> = (props) => {
  const [isImporting, setIsImporting] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const setAppState = useOptionalAppStateSetter();
  const appState = useOptionalAppState();
  const [fallback, setFallback] = createSignal<GraduationRequirements[]>([]);
  const requirements = createMemo(() => appState?.()?.availableRequirements ?? fallback());
  const {
    selectedYear: exportYear,
    selectedDepartment: exportDepartment,
    yearOptions: exportYearOptions,
    departmentOptions: exportDepartmentOptions,
    majorOptions: exportMajorOptions,
    showMajorSelect: showExportMajorSelect,
    selectedRequirement: selectedExportRequirement,
    selectedYearOption: selectedExportYearOption,
    selectedDepartmentOption: selectedExportDepartmentOption,
    selectedMajorOption: selectedExportMajorOption,
    restore,
    handleYearChange: handleExportYearChange,
    handleDepartmentChange: handleExportDepartmentChange,
    handleMajorChange: handleExportMajorChange,
  } = createRequirementSelection(requirements);

  let fileInputRef: HTMLInputElement | undefined;
  let loadId = 0;

  /** @returns 一覧が共有されていない場合の読み込み完了 */
  async function loadFallback(): Promise<void> {
    if (appState?.()?.availableRequirements) return;
    const id = ++loadId;
    const list = await getAllRequirements();
    if (id === loadId) setFallback(list);
  }

  createEffect(
    on(
      () => props.open,
      (open) => {
        if (!open) return;
        setError(null);
        restore();
        void (setAppState ? refreshAvailableRequirements(setAppState) : loadFallback()).catch(
          (error) => console.error("Failed to load requirements:", error),
        );
      },
    ),
  );

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      props.onClose();
    }
  };

  const handleFileSelect = () => {
    fileInputRef?.click();
  };

  /**
   * @param e 要件ファイルの選択イベント
   * @returns インポートと選択肢の更新完了
   */
  const handleFileChange = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    setIsImporting(true);
    setError(null);

    try {
      await importRequirements(file);
      await props.onImportComplete();
      await loadFallback();
    } catch (err) {
      setError(err instanceof Error ? err.message : "インポートに失敗しました");
    } finally {
      setIsImporting(false);
      if (fileInputRef) {
        fileInputRef.value = "";
      }
    }
  };

  /** 選択済みの要件をファイルに書き出す。 */
  const handleExportRequirements = () => {
    const req = selectedExportRequirement();
    if (!req) return;

    try {
      downloadRequirementsObject(req);
    } catch (error) {
      console.error("Export requirements failed:", error);
    }
  };

  return (
    <Dialog open={props.open} onOpenChange={handleOpenChange}>
      <DialogContent class="max-w-2xl max-h-dialog">
        <DialogHeader>
          <DialogTitle>設定</DialogTitle>
        </DialogHeader>

        <input
          ref={(element) => {
            fileInputRef = element;
          }}
          type="file"
          accept=".json"
          class="hidden"
          onChange={handleFileChange}
        />

        <div class="grid grid-cols-1 gap-4">
          <Show when={error()}>
            <Alert variant="destructive">
              <AlertDescription>{error()}</AlertDescription>
            </Alert>
          </Show>

          <div class="grid grid-cols-1 justify-items-start gap-2 border rounded-lg p-4">
            <h4 class="font-medium">卒業要件をインポート</h4>
            <p class="text-sm text-muted-foreground">
              卒業要件ファイルをインポートします。他のデータには影響しません。
            </p>
            <Button variant="outline" onClick={handleFileSelect} disabled={isImporting()}>
              {isImporting() ? "インポート中..." : "要件ファイルを選択"}
            </Button>
          </div>

          <div class="grid grid-cols-1 justify-items-start gap-2 border rounded-lg p-4">
            <h4 class="font-medium">卒業要件をエクスポート</h4>
            <p class="text-sm text-muted-foreground">
              特定の卒業要件のみをエクスポートします。他の人と共有できます。
            </p>
            {requirements().length === 0 ? (
              <p class="text-sm text-muted-foreground">卒業要件がありません</p>
            ) : (
              <div class="min-w-0 space-y-4">
                <div class="flex flex-wrap items-center gap-2 [&>*]:min-w-0 [&>*]:max-w-full">
                  <OptionSelect
                    value={selectedExportYearOption()}
                    onChange={handleExportYearChange}
                    options={exportYearOptions()}
                    placeholder="入学年度"
                    ariaLabel="入学年度"
                    triggerClass="w-40 max-w-full"
                  />

                  <Show when={exportYear()}>
                    <OptionSelect
                      value={selectedExportDepartmentOption()}
                      onChange={handleExportDepartmentChange}
                      options={exportDepartmentOptions()}
                      placeholder="学類"
                      ariaLabel="学類"
                      triggerClass="w-40 max-w-full"
                    />
                  </Show>

                  <Show when={exportDepartment() && showExportMajorSelect()}>
                    <OptionSelect
                      value={selectedExportMajorOption()}
                      onChange={handleExportMajorChange}
                      options={exportMajorOptions()}
                      placeholder="専攻"
                      ariaLabel="専攻"
                      triggerClass="w-64 max-w-full"
                    />
                  </Show>
                </div>

                <Button
                  variant="outline"
                  onClick={handleExportRequirements}
                  disabled={!selectedExportRequirement()}
                >
                  エクスポート
                </Button>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
