import {
  type Component,
  createEffect,
  createSignal,
  lazy,
  onCleanup,
  Show,
  Suspense,
} from "solid-js";
import { calculateRequirementStatus } from "~/lib/calculator/requirements";
import { getCourseTypeMaster } from "~/lib/db/courseTypeMaster";
import { fetchKdb } from "~/lib/db/kdb";
import { useAppState } from "~/stores/appState";
import type { RequirementStatus } from "~/types";
import { HandbookTable } from "./HandbookTable";

const GraduationDetails = lazy(() => import("./GraduationDetails"));

export const GraduationChecker: Component = () => {
  const appState = useAppState();
  const [status, setStatus] = createSignal<RequirementStatus>();
  const [failed, setFailed] = createSignal(false);
  const [showGrades, setShowGrades] = createSignal(false);

  const activeRequirements = () => {
    const state = appState();
    return state?.enrollment || state?.requirements?.handbookPage ? state?.requirements : null;
  };

  // 要件充足状況を計算
  createEffect(() => {
    const requirements = activeRequirements();
    const enrollment = appState()?.enrollment;

    setStatus(undefined);
    setFailed(false);
    if (!requirements) {
      return;
    }

    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
    });

    void Promise.all([fetchKdb(), getCourseTypeMaster()])
      .then(([courses, master]) => {
        if (!cancelled)
          setStatus(
            calculateRequirementStatus(requirements, enrollment?.courses ?? [], courses, master),
          );
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("Failed to check graduation requirements:", error);
        setFailed(true);
      });
  });

  return (
    <div class="space-y-6">
      <Show when={activeRequirements()}>
        {(definition) => (
          <Show
            when={status()}
            fallback={
              <Show when={failed()} fallback={<output>卒業要件を判定中...</output>}>
                <p role="alert">
                  卒業要件を判定できませんでした。通信環境を確認してページを再読み込みしてください。
                </p>
              </Show>
            }
          >
            {(result) => (
              <>
                <Show when={definition().handbookPage}>
                  <HandbookTable requirements={definition()} status={result()} />
                </Show>
                <Show when={appState()?.enrollment}>
                  <Suspense>
                    <GraduationDetails
                      requirements={definition()}
                      status={result()}
                      showGrades={showGrades()}
                      onShowGradesChange={setShowGrades}
                    />
                  </Suspense>
                </Show>
              </>
            )}
          </Show>
        )}
      </Show>
    </div>
  );
};
