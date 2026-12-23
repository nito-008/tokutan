import { type Component, type JSX, Show } from "solid-js";
import { cn } from "~/lib/utils";

interface CourseRowProps {
  name: string;
  id: string;
  credits: number;
  muted?: boolean;
}

type CourseRowContent = { icon: JSX.Element; grade: JSX.Element } | { icon?: never; grade?: never };

export const CourseRow: Component<CourseRowProps & CourseRowContent> = (props) => {
  const graded = "grade" in props;
  return (
    <div data-layout={graded ? "course" : "candidate"} class="@container min-w-0 py-1 text-sm">
      <div
        class={cn(
          "grid items-baseline gap-x-2 gap-y-1",
          graded
            ? "grid-cols-status @lg:grid-cols-course"
            : "grid-cols-1 @lg:grid-cols-label-value",
        )}
      >
        <Show when={graded}>
          <span class="line-icon">{props.icon}</span>
        </Show>
        <span
          data-field="name"
          class={cn("min-w-0 wrap-anywhere", props.muted && "text-muted-foreground")}
        >
          {props.name}
        </span>
        <span
          class={cn(
            "flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 @lg:grid @lg:grid-cols-course-meta @lg:text-right",
            graded &&
              "col-span-2 col-start-2 row-start-2 @lg:col-span-1 @lg:col-start-3 @lg:row-start-1",
          )}
        >
          <Show when={props.id}>
            <span data-field="id" class="min-w-0 wrap-anywhere text-xs text-muted-foreground">
              {props.id}
            </span>
          </Show>
          <span
            data-field="credits"
            class={cn(
              "whitespace-nowrap tabular-nums @lg:col-start-2",
              graded ? "text-muted-foreground" : "text-xs",
            )}
          >
            {graded ? `(${props.credits}単位)` : `${props.credits}単位`}
          </span>
        </span>
        <Show when={graded}>
          <span class="col-start-3 row-start-1 justify-self-end @lg:col-start-4">
            {props.grade}
          </span>
        </Show>
      </div>
    </div>
  );
};
