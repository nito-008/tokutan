import { type Component, createMemo, type JSX, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import {
  creditShortage,
  type Credits,
  hasUnmetBreakdown,
  reviewCourses,
} from "~/lib/requirements/credits";
import { cn } from "~/lib/utils";
import { ReviewPopover } from "./ConditionPopover";

interface CreditLineProps {
  label: string;
  credits: Credits;
  labelIcon?: JSX.Element;
  labelSuffix?: JSX.Element;
  triggerId?: string;
}

export const CreditLine: Component<CreditLineProps> = (props) => {
  const icon = createMemo(() => props.labelIcon);
  const courses = createMemo(() => reviewCourses(props.credits));
  const warning = () => {
    const remaining = creditShortage(props.credits);
    if (remaining > 0) return `あと${remaining}単位`;
    return hasUnmetBreakdown(props.credits) ? "内訳未達" : undefined;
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
            <Show when={props.credits.inProgressCredits > 0}>
              <span class="credit-pending font-semibold" title="履修中">
                <span class="sr-only">履修中</span>+{props.credits.inProgressCredits}
              </span>
            </Show>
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
                title={
                  creditShortage(props.credits) > 0
                    ? "履修中の単位を差し引いた不足分"
                    : "合計は足りていますが、満たしていない条件があります"
                }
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
