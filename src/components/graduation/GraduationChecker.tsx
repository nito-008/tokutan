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
import type { RecommendationInput } from "~/lib/requirements/recommendations.worker";
import { useAppState } from "~/stores/appState";
import type { RequirementStatus } from "~/types";

const GraduationDetails = lazy(() => import("./GraduationDetails"));

export const GraduationChecker: Component = () => {
  const appState = useAppState();
  const [assessment, setAssessment] = createSignal<{
    status: RequirementStatus;
    input: RecommendationInput;
  }>();
  const [failed, setFailed] = createSignal(false);
  const [showGrades, setShowGrades] = createSignal(false);

  createEffect(() => {
    const state = appState();
    const requirements = state?.requirements;
    const enrollment = state?.enrollment;

    setAssessment(undefined);
    setFailed(false);
    if (!requirements || !enrollment) {
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    onCleanup(() => controller.abort());

    void Promise.all([fetchKdb(signal), getCourseTypeMaster(signal), GraduationDetails.preload()])
      .then(([catalog, master]) => {
        if (signal.aborted) return;
        const records = enrollment.courses;
        setAssessment({
          status: calculateRequirementStatus(requirements, records, catalog, master),
          input: { requirements, records, catalog, master },
        });
      })
      .catch((error) => {
        if (signal.aborted) return;
        controller.abort();
        console.error("Failed to check graduation requirements:", error);
        setFailed(true);
      });
  });

  return (
    <div class="space-y-6">
      <Show when={appState()?.enrollment && appState()?.requirements}>
        <Show
          when={assessment()}
          keyed
          fallback={
            <Show when={failed()} fallback={<output>卒業要件を判定中...</output>}>
              <p role="alert">
                卒業要件を判定できませんでした。通信環境を確認してページを再読み込みしてください。
              </p>
            </Show>
          }
        >
          {(result) => (
            <Suspense>
              <GraduationDetails
                input={result.input}
                status={result.status}
                showGrades={showGrades()}
                onShowGradesChange={setShowGrades}
              />
            </Suspense>
          )}
        </Show>
      </Show>
    </div>
  );
};
