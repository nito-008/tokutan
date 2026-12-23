import { type Component, createMemo, type JSX, Show } from "solid-js";
import type { MatchedCourse } from "~/types";
import { Dynamic } from "solid-js/web";
import {
  creditShortage,
  type Credits,
  hasUnmetBreakdown,
  requirementShortage,
  reviewCourses,
} from "~/lib/requirements/credits";
import { cn } from "~/lib/utils";
import { ReviewPopover } from "./ConditionPopover";
import { PendingCredits } from "./PendingCredits";

interface CreditLineProps {
  label: string;
  credits: Credits;
  reviewCourses?: MatchedCourse[];
  labelIcon?: JSX.Element;
  labelSuffix?: JSX.Element;
  triggerId?: string;
}

/** @param props 単位の集計と任意の要確認科目
 * @returns 必要単位と不足分の表示行 */
export const CreditLine: Component<CreditLineProps> = (props) => {
  const icon = createMemo(() => props.labelIcon);
  const courses = createMemo(() => props.reviewCourses ?? reviewCourses(props.credits));
  const remaining = createMemo(() => requirementShortage(props.credits));
  const warning = () => {
    if (remaining() > 0) return `あと${remaining()}単位`;
    return hasUnmetBreakdown(props.credits) ? "内訳未達" : undefined;
  };
  const warningTitle = () => {
    if (remaining() === 0) return "合計は足りていますが、満たしていない条件があります";
    if (remaining() > creditShortage(props.credits)) {
      return "指定科目や各区分・科目群の下限を考慮した不足分";
    }
    return props.credits.inProgressCredits > 0
      ? "履修中の単位を差し引いた不足分"
      : "必要単位までの不足分";
  };
  const target = () => {
    const { requiredCredits, maxCredits } = props.credits;
    if (maxCredits !== undefined) return `${requiredCredits}〜${maxCredits}`;
    return requiredCredits || undefined;
  };

  return (
    <span class={cn("@container block w-full min-w-0", icon() && "pl-6")}>
      <span
        data-layout="credit-line"
        class="grid grid-cols-label-value items-center gap-x-2 gap-y-1 text-left @sm:grid-cols-credit"
      >
        <span
          data-field="label"
          class={cn(
            "min-w-0 whitespace-pre-line text-balance wrap-anywhere [&>button+button]:ml-2",
            icon() && "relative",
          )}
        >
          <Show when={icon()}>
            {(value) => <span class="line-icon absolute right-full top-0 mr-2">{value()}</span>}
          </Show>
          <span id={props.triggerId && `${props.triggerId}-label`}>{props.label}</span>
          <Show when={props.labelSuffix}>
            {(suffix) => (
              <>
                {"\u2060"}
                {suffix()}
              </>
            )}
          </Show>
          <Show when={courses().length > 0}>
            {"\u2060"}
            <ReviewPopover label={props.label} courses={courses()} />
          </Show>
        </span>
        <Dynamic
          component={props.triggerId ? "label" : "span"}
          for={props.triggerId}
          id={props.triggerId && `${props.triggerId}-details`}
          class={cn("contents", props.triggerId && "pointer-events-auto")}
        >
          <span
            data-field="credits"
            class="whitespace-nowrap text-right text-sm tabular-nums @sm:col-start-3"
          >
            <span class="sr-only">修得済み</span>
            <span class="font-semibold">{props.credits.earnedCredits}</span>
            <PendingCredits credits={props.credits.inProgressCredits} />
            <Show when={target()}>
              {(value) => (
                <span>
                  /<span class="sr-only">必要</span>
                  {value()}
                </span>
              )}
            </Show>
            単位
          </span>
          <Show when={warning()}>
            {(text) => (
              <span
                data-field="warning"
                class="credit-missing col-span-full justify-self-end whitespace-nowrap rounded-md bg-destructive/10 px-2 py-1 text-xs font-bold tabular-nums @sm:col-span-1 @sm:col-start-2 @sm:row-start-1"
                title={warningTitle()}
              >
                {text()}
              </span>
            )}
          </Show>
        </Dynamic>
      </span>
    </span>
  );
};
