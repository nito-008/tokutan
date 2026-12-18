import { type Component, For, Show } from "solid-js";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Switch, SwitchControl, SwitchLabel } from "~/components/ui/switch";
import type { GraduationRequirements, RequirementStatus } from "~/types";
import { DonutChart, getCategoryColor } from "./DonutChart";
import { RequirementTree } from "./RequirementTree";

interface GraduationDetailsProps {
  requirements: GraduationRequirements;
  status: RequirementStatus;
  showGrades: boolean;
  onShowGradesChange: (showGrades: boolean) => void;
}

const GraduationDetails: Component<GraduationDetailsProps> = (props) => {
  const status = () => props.status;
  const remainingCredits = () => status().totalRequiredCredits - status().totalEarnedCredits;

  return (
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <Card class="lg:col-span-1">
        <Show when={status().isGraduationEligible || remainingCredits() > 0}>
          <CardHeader>
            <CardTitle class="text-2xl flex items-center gap-2">
              <Show
                when={status().isGraduationEligible}
                fallback={<span>卒業まであと&nbsp;{remainingCredits()}単位!</span>}
              >
                <span class="font-keifont">そつぎょう！</span>
              </Show>
            </CardTitle>
          </CardHeader>
        </Show>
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
                <div class="w-3 h-3 rounded" style={{ "background-color": "#e5e7eb" }} />
                <span>未取得</span>
                <span class="ml-auto text-muted-foreground">{remainingCredits()}</span>
              </div>
            </Show>
          </div>
        </CardContent>
      </Card>

      <Card class="lg:col-span-2">
        <CardHeader class="flex flex-row items-center justify-between">
          <Switch
            checked={!props.showGrades}
            onChange={(checked) => props.onShowGradesChange(!checked)}
            class="flex items-center gap-2"
          >
            <SwitchLabel>とくたん！/らくたん！</SwitchLabel>
            <SwitchControl />
          </Switch>
        </CardHeader>
        <CardContent>
          <RequirementTree
            categoryStatuses={status().categoryStatuses}
            unmatchedCourses={status().unmatchedCourses ?? []}
            requirements={props.requirements}
            showGrades={props.showGrades}
          />
        </CardContent>
      </Card>
    </div>
  );
};

export default GraduationDetails;
