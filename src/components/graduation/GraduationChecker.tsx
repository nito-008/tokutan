import { type Component, createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Switch, SwitchControl, SwitchLabel } from "~/components/ui/switch";
import { calculateRequirementStatus } from "~/lib/calculator/requirements";
import { getCourseTypeMaster } from "~/lib/db/courseTypeMaster";
import { fetchKdb } from "~/lib/db/kdb";
import { useAppState } from "~/stores/appState";
import type { RequirementStatus } from "~/types";
import { DonutChart, getCategoryColor } from "./DonutChart";
import { RequirementTree } from "./RequirementTree";

export const GraduationChecker: Component = () => {
  const appState = useAppState();
  const [status, setStatus] = createSignal<RequirementStatus>();
  const [failed, setFailed] = createSignal(false);
  const [showGrades, setShowGrades] = createSignal(false);

  // 要件充足状況を計算
  createEffect(() => {
    const state = appState();
    const requirements = state?.requirements;
    const enrollment = state?.enrollment;

    setStatus(undefined);
    setFailed(false);
    if (!requirements || !enrollment) {
      return;
    }

    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
    });

    void Promise.all([fetchKdb(), getCourseTypeMaster()])
      .then(([courses, master]) => {
        if (!cancelled)
          setStatus(calculateRequirementStatus(requirements, enrollment.courses, courses, master));
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("Failed to check graduation requirements:", error);
        setFailed(true);
      });
  });

  return (
    <div class="space-y-6">
      <Show when={appState()?.enrollment && appState()?.requirements}>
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
            <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <Card class="lg:col-span-1">
                <CardHeader>
                  <CardTitle class="text-2xl flex items-center gap-2">
                    <Show
                      when={result().isGraduationEligible}
                      fallback={
                        <Show
                          when={result().totalEarnedCredits < result().totalRequiredCredits}
                          fallback={<span>未達成の卒業要件があります</span>}
                        >
                          <span>
                            必要単位数まであと
                            {result().totalRequiredCredits - result().totalEarnedCredits}単位
                          </span>
                        </Show>
                      }
                    >
                      <span class="font-keifont">単位要件を達成！</span>
                    </Show>
                  </CardTitle>
                  <Show when={result().categoryStatuses.some((c) => !c.isSatisfied)}>
                    <p class="text-sm text-muted-foreground">
                      未達成の区分　
                      {result()
                        .categoryStatuses.filter((c) => !c.isSatisfied)
                        .map((c) => c.categoryName)
                        .join("、")}
                    </p>
                  </Show>
                  <Show
                    when={result().unmatchedCourses?.some((c) => !c.courseId && c.grade === "認")}
                  >
                    <div class="text-sm">
                      <p class="font-medium">要確認の認定科目（単位数に未算入）</p>
                      <For
                        each={result().unmatchedCourses?.filter(
                          (c) => !c.courseId && c.grade === "認",
                        )}
                      >
                        {(course) => (
                          <p>
                            {course.courseName}　{course.credits}単位
                          </p>
                        )}
                      </For>
                      <p class="text-muted-foreground">
                        認定内容と算入先を支援室に確認してください。
                      </p>
                    </div>
                  </Show>
                </CardHeader>
                <CardContent>
                  <DonutChart
                    categoryStatuses={result().categoryStatuses ?? []}
                    totalEarned={result().totalEarnedCredits ?? 0}
                    totalRequired={result().totalRequiredCredits ?? 0}
                  />

                  {/* 凡例 */}
                  <div class="mt-4 space-y-2">
                    <For each={result().categoryStatuses}>
                      {(cat) => (
                        <div class="flex items-center gap-2 text-sm">
                          <div
                            class="w-3 h-3 rounded"
                            style={{
                              "background-color": getCategoryColor(cat.categoryName),
                            }}
                          />
                          <span>{cat.categoryName}</span>
                          <span class="ml-auto text-muted-foreground">
                            {cat.earnedCredits}/{cat.requiredCredits}
                          </span>
                        </div>
                      )}
                    </For>
                    {/* 未取得の凡例アイテム */}
                    <Show
                      when={
                        (result().totalRequiredCredits ?? 0) > (result().totalEarnedCredits ?? 0)
                      }
                    >
                      <div class="flex items-center gap-2 text-sm">
                        <div class="w-3 h-3 rounded" style={{ "background-color": "#e5e7eb" }} />
                        <span>未取得</span>
                        <span class="ml-auto text-muted-foreground">
                          {(result().totalRequiredCredits ?? 0) -
                            (result().totalEarnedCredits ?? 0)}
                        </span>
                      </div>
                    </Show>
                  </div>
                </CardContent>
              </Card>

              <Card class="lg:col-span-2">
                <CardHeader class="flex flex-row items-center justify-between">
                  <Switch
                    checked={!showGrades()}
                    onChange={(v) => setShowGrades(!v)}
                    class="flex items-center gap-2"
                  >
                    <SwitchLabel>とくたん！/らくたん！</SwitchLabel>
                    <SwitchControl />
                  </Switch>
                </CardHeader>
                <CardContent>
                  <RequirementTree
                    categoryStatuses={result().categoryStatuses ?? []}
                    unmatchedCourses={result().unmatchedCourses ?? []}
                    requirements={appState()?.requirements ?? undefined}
                    showGrades={showGrades()}
                  />
                </CardContent>
              </Card>
            </div>
          )}
        </Show>
      </Show>
    </div>
  );
};
