import { type Component, createEffect, createMemo, createSignal, Show } from "solid-js";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { exportRequirementsAndDownload } from "~/lib/db/export";
import { importRequirements } from "~/lib/db/import";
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
import type { GraduationRequirements } from "~/types";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  onImportComplete: () => void;
}

export const SettingsDialog: Component<SettingsDialogProps> = (props) => {
  const [isImporting, setIsImporting] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [isExporting, setIsExporting] = createSignal(false);
  const [requirements, setRequirements] = createSignal<GraduationRequirements[]>([]);

  const [exportYear, setExportYear] = createSignal<number | undefined>();
  const [exportDepartment, setExportDepartment] = createSignal<string | undefined>();
  const [exportMajor, setExportMajor] = createSignal<string | null | undefined>();

  let fileInputRef: HTMLInputElement | undefined;

  const loadRequirements = async () => {
    const reqs = await getAllRequirements();
    setRequirements(reqs);
  };

  createEffect(() => {
    if (!props.open) return;
    setError(null);
    setExportYear(undefined);
    setExportDepartment(undefined);
    setExportMajor(undefined);
    void loadRequirements();
  });

  const exportYearOptions = createMemo(() => getAvailableYears(requirements()));

  const exportDepartmentOptions = createMemo(() => {
    const year = exportYear();
    if (!year) return [];
    return getAvailableDepartments(requirements(), year);
  });

  const exportMajorOptions = createMemo(() => {
    const year = exportYear();
    const dept = exportDepartment();
    if (!year || !dept) return [];
    return getAvailableMajors(requirements(), year, dept);
  });

  const showExportMajorSelect = createMemo(() => exportMajorOptions().length > 0);

  const selectedExportRequirement = createMemo(() => {
    const year = exportYear();
    const dept = exportDepartment();
    if (!year || !dept) return undefined;
    if (showExportMajorSelect() && exportMajor() === undefined) return undefined;
    return findRequirement(requirements(), year, dept, exportMajor() ?? null);
  });

  const selectedExportYearOption = createMemo(() =>
    exportYearOptions().find((o) => o.value === exportYear()),
  );

  const selectedExportDepartmentOption = createMemo(() =>
    exportDepartmentOptions().find((o) => o.value === exportDepartment()),
  );

  const selectedExportMajorOption = createMemo(() =>
    exportMajorOptions().find((o) => o.value === exportMajor()),
  );

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      props.onClose();
    }
  };

  const handleFileSelect = () => {
    fileInputRef?.click();
  };

  const handleFileChange = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    setIsImporting(true);
    setError(null);

    try {
      await importRequirements(file);
      await loadRequirements();
      props.onImportComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : "インポートに失敗しました");
    } finally {
      setIsImporting(false);
      if (fileInputRef) {
        fileInputRef.value = "";
      }
    }
  };

  const handleExportYearChange = (option: YearOption | null) => {
    setExportYear(option?.value);
    setExportDepartment(undefined);
    setExportMajor(undefined);
  };

  const handleExportDepartmentChange = (option: DepartmentOption | null) => {
    const dept = option?.value;
    setExportDepartment(dept);
    setExportMajor(undefined);

    const year = exportYear();
    if (dept && year) {
      const majors = getAvailableMajors(requirements(), year, dept);
      if (majors.length === 1) {
        setExportMajor(majors[0].value);
      }
    }
  };

  const handleExportMajorChange = (option: MajorOption | null) => {
    setExportMajor(option?.value ?? null);
  };

  const handleExportRequirements = async () => {
    const req = selectedExportRequirement();
    if (!req) return;

    setIsExporting(true);
    try {
      await exportRequirementsAndDownload(req.id);
    } catch (error) {
      console.error("Export requirements failed:", error);
    } finally {
      setIsExporting(false);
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
                  <Select
                    value={selectedExportYearOption()}
                    onChange={handleExportYearChange}
                    options={exportYearOptions()}
                    optionValue="value"
                    placeholder="入学年度"
                    itemComponent={(selectProps) => (
                      <SelectItem item={selectProps.item}>
                        {selectProps.item.rawValue.label}
                      </SelectItem>
                    )}
                  >
                    <SelectTrigger aria-label="入学年度" class="w-40 max-w-full">
                      <SelectValue<YearOption>>
                        {(state) => state.selectedOption()?.label || "入学年度"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent />
                  </Select>

                  <Show when={exportYear()}>
                    <Select
                      value={selectedExportDepartmentOption()}
                      onChange={handleExportDepartmentChange}
                      options={exportDepartmentOptions()}
                      optionValue="value"
                      placeholder="学類"
                      itemComponent={(selectProps) => (
                        <SelectItem item={selectProps.item}>
                          {selectProps.item.rawValue.label}
                        </SelectItem>
                      )}
                    >
                      <SelectTrigger aria-label="学類" class="w-40 max-w-full">
                        <SelectValue<DepartmentOption>>
                          {(state) => state.selectedOption()?.label || "学類"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent />
                    </Select>
                  </Show>

                  <Show when={exportDepartment() && showExportMajorSelect()}>
                    <Select
                      value={selectedExportMajorOption()}
                      onChange={handleExportMajorChange}
                      options={exportMajorOptions()}
                      optionValue="value"
                      placeholder="専攻"
                      itemComponent={(selectProps) => (
                        <SelectItem item={selectProps.item}>
                          {selectProps.item.rawValue.label}
                        </SelectItem>
                      )}
                    >
                      <SelectTrigger aria-label="専攻" class="w-64 max-w-full">
                        <SelectValue<MajorOption>>
                          {(state) => state.selectedOption()?.label || "専攻"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent />
                    </Select>
                  </Show>
                </div>

                <Button
                  variant="outline"
                  onClick={handleExportRequirements}
                  disabled={isExporting() || !selectedExportRequirement()}
                >
                  {isExporting() ? "エクスポート中..." : "エクスポート"}
                </Button>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
