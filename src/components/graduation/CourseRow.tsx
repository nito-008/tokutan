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
    <div
      data-layout={graded ? "course" : "candidate"}
      class={cn("flex min-w-0 gap-2 text-sm", graded && "py-1")}
    >
      <Show when={graded}>
        <span class="line-icon">{props.icon}</span>
      </Show>
      <div
        class={cn(
          "flex min-w-0 flex-wrap gap-x-2 gap-y-1",
          graded ? "items-center" : "w-full items-baseline",
        )}
      >
        <span
          data-field="name"
          class={cn("min-w-0 wrap-anywhere", props.muted && "text-muted-foreground")}
        >
          {props.name}
        </span>
        <div class={graded ? "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" : "contents"}>
          <Show when={props.id}>
            <span data-field="id" class="min-w-0 wrap-anywhere text-xs text-muted-foreground">
              {props.id}
            </span>
          </Show>
          <span
            data-field="credits"
            class={cn(
              "shrink-0 whitespace-nowrap tabular-nums",
              graded ? "text-muted-foreground" : "ml-auto text-xs",
            )}
          >
            {graded ? `(${props.credits}単位)` : `${props.credits}単位`}
          </span>
          {props.grade}
        </div>
      </div>
    </div>
  );
};
