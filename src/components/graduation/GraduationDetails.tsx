import {
  type Component,
  createMemo,
  createSignal,
  For,
  Match,
  Show,
  Switch as StatusSwitch,
} from "solid-js";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Switch, SwitchControl, SwitchLabel } from "~/components/ui/switch";
import { reviewCourses } from "~/lib/requirements/credits";
import { displayAssessment, graduationSummary } from "~/lib/requirements/display";
import type { RecommendationInput } from "~/lib/requirements/recommendations.worker";
import type { RequirementStatus } from "~/types";
import { ReviewPopover } from "./ConditionPopover";
import { CourseRecommendations } from "./CourseRecommendations";
import {
  chartSegmentCredits,
  chartSegmentStyle,
  DonutChart,
  graduationChartSegments,
} from "./DonutChart";
import { RequirementTree } from "./RequirementTree";

interface GraduationDetailsProps {
  input: RecommendationInput;
  status: RequirementStatus;
  showGrades: boolean;
  onShowGradesChange: (showGrades: boolean) => void;
}

const GraduationDetails: Component<GraduationDetailsProps> = (props) => {
  const [showInProgress, setShowInProgress] = createSignal(true);
  const assessment = createMemo(() => displayAssessment(props, showInProgress()));
  const status = () => assessment().status;
  const summary = createMemo(() => graduationSummary(status()));
  const segments = createMemo(() => graduationChartSegments(status()));

  return (
    <div class="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
      <Card class="lg:col-span-1">
        <CardHeader>
          <CardTitle class={status().isProvisionallyEligible ? "flex items-center" : undefined}>
            <StatusSwitch fallback={<span class="credit-missing">単位の内訳が未達です</span>}>
              <Match when={summary().eligible}>
                <span class="font-keifont">そつぎょう！</span>
                <Show when={status().isProvisionallyEligible}>
                  <ReviewPopover
                    label="そつぎょう！"
                    courses={status().categoryStatuses.flatMap(reviewCourses)}
                  />
                </Show>
              </Match>
              <Match when={summary().projected}>
                <span>卒業見込み</span>
              </Match>
              <Match when={summary().remainingCredits > 0}>
                <span>卒業まであと&nbsp;{summary().remainingCredits}単位!</span>
              </Match>
            </StatusSwitch>
          </CardTitle>
          <Show
            when={
              summary().remainingCredits > 0 &&
              status().categoryStatuses.every((category) => category.isSatisfied)
            }
          >
            <p class="text-sm text-muted-foreground">
              各区分の下限は満たしています。合計に必要な単位が残っています。
            </p>
          </Show>
        </CardHeader>
        <CardContent>
          <DonutChart
            segments={segments()}
            totalEarned={status().totalEarnedCredits}
            totalRequired={status().totalRequiredCredits}
            totalInProgress={status().totalInProgressCredits}
          />

          {/* 凡例 */}
          <div class="flex flex-col gap-2">
            <For each={segments()}>
              {(segment) => (
                <div class="flex items-start gap-2 text-sm">
                  <span class="line-icon">
                    <span class="size-3 rounded" style={chartSegmentStyle(segment)} />
                  </span>
                  <span class="min-w-0 grow wrap-anywhere">{segment.label}</span>
                  <span class="shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">
                    {chartSegmentCredits(segment)}
                  </span>
                </div>
              )}
            </For>
          </div>
        </CardContent>
      </Card>

      <Card class="lg:col-span-2">
        <CardHeader class="flex-row flex-wrap items-center justify-between">
          <Switch
            checked={!props.showGrades}
            onChange={(checked) => props.onShowGradesChange(!checked)}
            class="flex items-center gap-2"
          >
            <SwitchLabel>とくたん！/らくたん！</SwitchLabel>
            <SwitchControl />
          </Switch>
          <Switch
            checked={showInProgress()}
            onChange={setShowInProgress}
            class="flex items-center gap-2"
          >
            <SwitchLabel>履修中を表示</SwitchLabel>
            <SwitchControl />
          </Switch>
          <Show when={showInProgress() && !summary().eligible}>
            <p class="basis-full text-xs text-muted-foreground">
              ※ 各見出しの<span class="whitespace-nowrap">「あと○単位」</span>
              は、履修中の科目をすべて修得した場合の残りです
            </p>
          </Show>
        </CardHeader>
        <CardContent class="@container">
          <Show when={!summary().eligible}>
            <CourseRecommendations input={assessment().input} showInProgress={showInProgress()} />
          </Show>
          <RequirementTree
            categoryStatuses={status().categoryStatuses}
            unmatchedCourses={status().unmatchedCourses ?? []}
            requirements={assessment().input.requirements}
            showGrades={props.showGrades}
          />
        </CardContent>
      </Card>
    </div>
  );
};

export default GraduationDetails;
