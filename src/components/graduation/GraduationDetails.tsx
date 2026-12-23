import { type Component, createMemo, For, Match, Show, Switch as StatusSwitch } from "solid-js";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Switch, SwitchControl, SwitchLabel } from "~/components/ui/switch";
import { creditTotals } from "~/lib/requirements/credits";
import type { RecommendationInput } from "~/lib/requirements/recommendations.worker";
import type { RequirementStatus } from "~/types";
import { ReviewPopover } from "./ConditionPopover";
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
  const reviewCourses = createMemo(() =>
    status()
      .categoryStatuses.flatMap((category) => category.subcategoryStatuses)
      .flatMap((subcategory) => subcategory.matchedCourses)
      .filter((course) => course.needsReview),
  );

  return (
    <div class="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
      <Card class="lg:col-span-1">
        <CardHeader>
          <CardTitle>
            <StatusSwitch fallback={<span class="credit-missing">単位の内訳が未達です</span>}>
              <Match when={status().isGraduationEligible}>
                <span class="font-keifont">そつぎょう！</span>
              </Match>
              <Match when={status().isProvisionallyEligible}>
                <span>卒業要件達成（要確認）</span>
              </Match>
              <Match when={remainingCredits() > 0}>
                <span>卒業まであと&nbsp;{remainingCredits()}単位!</span>
              </Match>
            </StatusSwitch>
          </CardTitle>
          <Show when={status().totalInProgressCredits > 0}>
            <p class="text-sm text-muted-foreground">
              履修中の
              <span class="credit-pending font-semibold whitespace-nowrap">
                {status().totalInProgressCredits}単位
              </span>
              を含めると
              <span class="whitespace-nowrap">
                {status().totalEarnedCredits + status().totalInProgressCredits}単位
              </span>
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
          <div class="flex flex-col gap-2">
            <For each={status().categoryStatuses}>
              {(cat) => (
                <div class="flex items-start gap-2 text-sm">
                  <span class="line-icon">
                    <span
                      class="size-3 rounded"
                      style={{ "background-color": getCategoryColor(cat.categoryName) }}
                    />
                  </span>
                  <span class="min-w-0 grow wrap-anywhere">{cat.categoryName}</span>
                  <span class="shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">
                    {cat.earnedCredits}/{cat.requiredCredits}
                  </span>
                </div>
              )}
            </For>
            {/* 未取得の凡例アイテム */}
            <Show when={remainingCredits() > 0}>
              <div class="flex items-start gap-2 text-sm">
                <span class="line-icon">
                  <span class="size-3 rounded" style={{ "background-color": remainingColor }} />
                </span>
                <span class="min-w-0 grow wrap-anywhere">未取得</span>
                <span class="shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">
                  {remainingCredits()}
                </span>
              </div>
            </Show>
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
        </CardHeader>
        <CardContent class="@container">
          <div class="grid grid-cols-1 gap-y-2 text-sm font-medium @2xl:grid-cols-3 @2xl:divide-x">
            <For each={totals()}>
              {(total) => (
                <div class="min-w-0 @2xl:px-4 @2xl:first:pl-0 @2xl:last:pr-0">
                  <CreditLine
                    label={total.label === "合計" ? total.label : total.label + "計"}
                    credits={total}
                    labelSuffix={
                      total.label === "合計" && reviewCourses().length > 0 ? (
                        <ReviewPopover label="合計" courses={reviewCourses()} />
                      ) : undefined
                    }
                  />
                </div>
              )}
            </For>
          </div>
          <Show when={!status().isGraduationEligible && !status().isProvisionallyEligible}>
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
