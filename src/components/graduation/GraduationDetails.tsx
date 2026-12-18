import { type Component, createMemo, For, Show } from "solid-js";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Switch, SwitchControl, SwitchLabel } from "~/components/ui/switch";
import { creditTotals } from "~/lib/requirements/credits";
import type { RecommendationInput } from "~/lib/requirements/recommendations.worker";
import type { RequirementStatus } from "~/types";
import { CourseRecommendations } from "./CourseRecommendations";
import { CreditLine } from "./CreditLine";
import { DonutChart, getCategoryColor, remainingColor } from "./DonutChart";
import { RequirementTree } from "./RequirementTree";

interface GraduationDetailsProps {
  input: RecommendationInput;
  status: RequirementStatus;
  showGrades: boolean;
  onShowGradesChange: (showGrades: boolean) => void;
}

const GraduationDetails: Component<GraduationDetailsProps> = (props) => {
  const status = () => props.status;
  const remainingCredits = () => status().totalRequiredCredits - status().totalEarnedCredits;
  const totals = createMemo(() => creditTotals(status()));

  return (
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <Card class="lg:col-span-1">
        <CardHeader>
          <CardTitle class="text-xl sm:text-2xl flex items-center gap-2">
            <Show
              when={status().isGraduationEligible}
              fallback={
                <Show
                  when={remainingCredits() > 0}
                  fallback={<span class="credit-missing">単位の内訳が未達です</span>}
                >
                  <span>
                    合計{status().totalRequiredCredits}単位まであと{remainingCredits()}単位
                  </span>
                </Show>
              }
            >
              <span class="font-keifont">そつぎょう！</span>
            </Show>
          </CardTitle>
          <Show when={status().totalInProgressCredits > 0}>
            <p class="text-sm text-muted-foreground">
              履修中の
              <span class="credit-pending font-semibold">
                {status().totalInProgressCredits}単位
              </span>
              を含めると
              {status().totalEarnedCredits + status().totalInProgressCredits}単位
            </p>
          </Show>
          <Show
            when={
              remainingCredits() > 0 &&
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
            categoryStatuses={status().categoryStatuses}
            totalEarned={status().totalEarnedCredits}
            totalRequired={status().totalRequiredCredits}
          />

          {/* 凡例 */}
          <div class="mt-4 space-y-2">
            <For each={status().categoryStatuses}>
              {(cat) => (
                <div class="flex items-center gap-2 text-sm">
                  <div
                    class="w-3 h-3 rounded"
                    style={{ "background-color": getCategoryColor(cat.categoryName) }}
                  />
                  <span>{cat.categoryName}</span>
                  <span class="ml-auto text-muted-foreground">
                    {cat.earnedCredits}/{cat.requiredCredits}
                  </span>
                </div>
              )}
            </For>
            {/* 未取得の凡例アイテム */}
            <Show when={remainingCredits() > 0}>
              <div class="flex items-center gap-2 text-sm">
                <div class="w-3 h-3 rounded" style={{ "background-color": remainingColor }} />
                <span>未取得</span>
                <span class="ml-auto text-muted-foreground">{remainingCredits()}</span>
              </div>
            </Show>
          </div>
        </CardContent>
      </Card>

      <Card class="lg:col-span-2">
        <CardHeader class="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <Switch
            checked={!props.showGrades}
            onChange={(checked) => props.onShowGradesChange(!checked)}
            class="flex items-center gap-2"
          >
            <SwitchLabel>とくたん！/らくたん！</SwitchLabel>
            <SwitchControl />
          </Switch>
        </CardHeader>
        <CardContent class="space-y-4">
          <div class="space-y-2 text-sm font-medium sm:space-y-0 sm:grid sm:grid-cols-3 sm:divide-x">
            <For each={totals()}>
              {(total) => (
                <div class="sm:px-4 sm:first:pl-0 sm:last:pr-0">
                  <CreditLine
                    label={total.label === "合計" ? total.label : total.label + "計"}
                    credits={total}
                  />
                </div>
              )}
            </For>
          </div>
          <Show when={!status().isGraduationEligible}>
            <CourseRecommendations input={props.input} />
          </Show>
          <RequirementTree
            categoryStatuses={status().categoryStatuses}
            unmatchedCourses={status().unmatchedCourses ?? []}
            requirements={props.input.requirements}
            showGrades={props.showGrades}
          />
        </CardContent>
      </Card>
    </div>
  );
};

export default GraduationDetails;
