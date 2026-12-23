import FilePlusCorner from "lucide-solid/icons/file-plus-corner";
import FolderOpen from "lucide-solid/icons/folder-open";
import Loader from "lucide-solid/icons/loader";
import { type Component, createSignal, Show } from "solid-js";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { importTwinsData } from "~/lib/db/enrollment";
import { getActiveProfile } from "~/lib/db/profiles";
import {
  parseTwinsCsv,
  type ValidationResult,
  validateTwinsCourses,
} from "~/lib/parsers/twins-csv";
import { cn } from "~/lib/utils";
import { useAppStateActions } from "~/stores/appState";
import type { TwinsCourse } from "~/types";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";

export const CsvUploadDialog: Component = () => {
  const { updateEnrollment } = useAppStateActions();

  const [isDragging, setIsDragging] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [isLoading, setIsLoading] = createSignal(false);

  let fileInputRef: HTMLInputElement | undefined;

  const handleFile = async (file: File) => {
    if (!file.name.endsWith(".csv")) {
      setError("CSVファイルを選択してください");
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const content = await file.text();
      const courses = parseTwinsCsv(content);
      const validation = validateTwinsCourses(courses);

      if (courses.length === 0) {
        setError("有効なデータが見つかりませんでした");
        return;
      }

      onDataLoaded(courses, validation);
    } catch (e) {
      setError(e instanceof Error ? e.message : "ファイルの読み込みに失敗しました");
    } finally {
      setIsLoading(false);
    }
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setIsDragging(false);

    const file = e.dataTransfer?.files[0];
    if (file) handleFile(file);
  };

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleClick = () => {
    fileInputRef?.click();
  };

  const handleFileInput = (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) handleFile(file);
  };

  const [isUploaderOpen, setIsUploaderOpen] = createSignal(false);

  const onDataLoaded = async (courses: TwinsCourse[], _validation: ValidationResult) => {
    const profile = await getActiveProfile();
    if (!profile) return;

    const enrollment = await importTwinsData(profile.id, courses);
    updateEnrollment(enrollment);
    setIsUploaderOpen(false);
  };

  const handleReupload = () => {
    setIsUploaderOpen(true);
  };

  const handleUploaderOpenChange = (open: boolean) => {
    setIsUploaderOpen(open);
  };

  return (
    <>
      <Button
        variant="outline"
        size="lg"
        class="w-full lg:w-auto lg:shrink-0"
        onClick={handleReupload}
      >
        <FilePlusCorner />
        <span>成績データを選択</span>
      </Button>
      <Dialog open={isUploaderOpen()} onOpenChange={handleUploaderOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>成績データを選択</DialogTitle>
            <DialogDescription as="div">
              <p>TWINSからダウンロードしたCSVファイルをアップロードしてください</p>
              <p>※成績データはサーバーには送信されません。処理は全てローカルで行われます。</p>
            </DialogDescription>
          </DialogHeader>

          <input
            ref={(element) => {
              fileInputRef = element;
            }}
            type="file"
            class="hidden"
            onChange={handleFileInput}
          />

          <button
            type="button"
            aria-label={
              isLoading()
                ? "読み込み中..."
                : "CSVファイルをドラッグ＆ドロップ または クリックしてファイルを選択"
            }
            class={cn(
              "flex w-full min-w-0 cursor-pointer flex-col items-center gap-4 rounded-lg border-2 border-dashed p-4 text-center transition-colors sm:p-8",
              isDragging()
                ? "border-primary bg-primary/5"
                : "border-muted-foreground/25 hover:border-primary/50",
            )}
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onClick={handleClick}
          >
            <Show
              when={isLoading()}
              fallback={
                <>
                  <FolderOpen class="size-12 text-muted-foreground" aria-hidden="true" />
                  <span class="flex flex-col gap-2">
                    <span class="text-lg font-medium">CSVファイルをドラッグ＆ドロップ</span>
                    <span class="text-sm text-muted-foreground">
                      または クリックしてファイルを選択
                    </span>
                  </span>
                </>
              }
            >
              <Loader class="size-12 text-muted-foreground animate-spin" aria-hidden="true" />
              <span>読み込み中...</span>
            </Show>
          </button>

          <Show when={error()}>
            <Alert variant="destructive">
              <AlertDescription>{error()}</AlertDescription>
            </Alert>
          </Show>

          <div class="flex flex-col gap-2 text-sm text-muted-foreground">
            <p class="font-medium">CSVファイルの取得方法:</p>
            <ol class="list-decimal list-inside space-y-1">
              <li>TWINSにログイン</li>
              <li>「成績」→「成績照会」を選択</li>
              <li>一番下にある「ダウンロード」ボタンをクリック</li>
              <li>ファイル形式：CSV, 文字コード：Unicode（UTF-8）, BOM有無：BOMなし</li>
              <li>「出力」ボタンをクリック</li>
            </ol>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
