import Loader from "lucide-solid/icons/loader";
import { type Component, createSignal, onMount, Show } from "solid-js";
import { CsvUploadDialog } from "~/components/dialogs/CsvUploadDialog";
import { SettingsDialog } from "~/components/dialogs/SettingsDialog";
import { GraduationChecker } from "~/components/graduation/GraduationChecker";
import { RequirementsSelector } from "~/components/graduation/RequirementsSelector";
import { Footer } from "~/components/layout/Footer";
import { Header } from "~/components/layout/Header";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { initializeApp } from "~/lib/init";
import { type AppState, AppStateProvider, refreshAvailableRequirements } from "~/stores/appState";

/** @returns アプリの初期状態を共有するホーム画面 */
const Home: Component = () => {
  const [isLoading, setIsLoading] = createSignal(true);
  const [appState, setAppState] = createSignal<AppState | null>(null);
  const [showSettingsDialog, setShowSettingsDialog] = createSignal(false);

  onMount(async () => {
    try {
      const state = await initializeApp();
      setAppState(state);
    } catch (error) {
      console.error("Failed to initialize app:", error);
    } finally {
      setIsLoading(false);
    }
  });

  /** @returns インポートした要件が選択肢に反映されるまでの処理 */
  const handleImportComplete = () => refreshAvailableRequirements(setAppState);

  return (
    <AppStateProvider state={appState} setState={setAppState}>
      <div class="flex min-h-dvh flex-col bg-background">
        <Header onSettings={() => setShowSettingsDialog(true)} />

        <main class="page-container flex grow flex-col gap-6 pt-6 pb-10 sm:pt-10">
          <Alert variant="warning" class="px-4 py-3">
            <AlertDescription class="text-balance">
              <ul class="list-middle-dot">
                <li>
                  判定結果が正しいかどうかは必ず最新の履修要覧や支援室などで確認するようにしましょう
                </li>
                <li>
                  このツールを利用したことにより卒業に失敗したとしても、開発者は責任を負いません
                </li>
              </ul>
            </AlertDescription>
          </Alert>
          <Show
            when={!isLoading()}
            fallback={
              <div class="flex items-center justify-center py-12">
                <div class="text-center">
                  <div class="mb-4">
                    <Loader class="size-12 mx-auto text-muted-foreground animate-spin" />
                  </div>
                  <p class="text-muted-foreground">読み込み中...</p>
                </div>
              </div>
            }
          >
            <Show when={appState()}>
              <div data-layout="controls" class="flex w-full flex-col gap-4 lg:flex-row">
                <RequirementsSelector />
                <CsvUploadDialog />
              </div>
              <GraduationChecker />
            </Show>
          </Show>
        </main>

        <Footer />

        <SettingsDialog
          open={showSettingsDialog()}
          onClose={() => setShowSettingsDialog(false)}
          onImportComplete={handleImportComplete}
        />
      </div>
    </AppStateProvider>
  );
};

export default Home;
