import * as Popover from "@kobalte/core/popover";
import Info from "lucide-solid/icons/info";
import TriangleExclamationPoint from "lucide-solid/icons/triangle-exclamation-point";
import { type Component, createMemo, createSignal, For, type JSX, onCleanup } from "solid-js";
import type { MatchedCourse } from "~/types";
import { cn } from "~/lib/utils";

interface ConditionPopoverProps {
  label: string;
  sections: { label: string; value: string }[][];
  class?: string;
}

/**
 * @param props 科目群の見出しと算入条件
 * @returns ホバー、キーボード、タップで算入条件を確認するアイコン
 */
export const ConditionPopover: Component<ConditionPopoverProps> = (props) => (
  <DetailPopover
    label={`${props.label}の算入条件`}
    sections={props.sections}
    class={props.class}
    icon={<Info class="size-4" aria-hidden="true" />}
  />
);

interface ReviewPopoverProps {
  label: string;
  courses?: MatchedCourse[];
}

/**
 * @param props 見出しと、その範囲で仮算入した科目
 * @returns 仮算入の理由と対象を確認するアイコン
 */
export const ReviewPopover: Component<ReviewPopoverProps> = (props) => {
  const rows = createMemo(() => {
    const courses = props.courses;
    return [
      ...(courses
        ? [
            {
              label: "要確認の単位数",
              value: `${courses.reduce((sum, course) => sum + course.credits, 0)}単位`,
            },
            {
              label: "対象科目",
              value: courses
                .map((course) => `${course.courseName}（${course.credits}単位）`)
                .join("\n"),
            },
          ]
        : []),
      {
        label: "要確認の理由",
        value:
          "同年度のKdBに科目名と単位数が一致する候補が複数あり、科目番号によって算入条件が異なるため、仮算入しています。実際の認定内容を確認してください。",
      },
    ];
  });
  const sections = createMemo(() => [rows()]);

  return (
    <DetailPopover
      label={`${props.label}の要確認事項`}
      sections={sections()}
      class="text-warning-foreground hover:text-warning-foreground"
      icon={<TriangleExclamationPoint class="size-4" aria-hidden="true" />}
    />
  );
};

/**
 * @param props 見出し、表示内容、起点となるアイコン
 * @returns ホバー、キーボード、タップで詳細を開くポップアップ
 */
const DetailPopover: Component<ConditionPopoverProps & { icon: JSX.Element }> = (props) => {
  const [open, setOpen] = createSignal(false);
  let trigger: HTMLButtonElement | undefined;
  let content: HTMLDivElement | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let returningFocus = false;

  const cancelClose = () => clearTimeout(closeTimer);
  const changeOpen = (value: boolean) => {
    cancelClose();
    setOpen(value);
  };
  const onPointerEnter = (event: PointerEvent) => {
    if (event.pointerType !== "touch") changeOpen(true);
  };
  const onPointerLeave = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    cancelClose();
    closeTimer = setTimeout(() => {
      if (!trigger?.matches(":focus-visible") && !content?.contains(document.activeElement)) {
        changeOpen(false);
      }
    }, 200);
  };
  const returnFocus = () => {
    returningFocus = true;
    trigger?.focus({ preventScroll: true });
    returningFocus = false;
  };
  onCleanup(cancelClose);

  return (
    <Popover.Root open={open()} onOpenChange={changeOpen} placement="bottom-start" hideWhenDetached>
      <Popover.Trigger
        ref={(element) => (trigger = element)}
        aria-label={props.label}
        class={cn(
          "relative ml-1 inline-flex size-4 cursor-pointer items-center justify-center align-text-bottom rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none before:absolute before:-inset-1",
          props.class,
        )}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onFocus={() => {
          if (!returningFocus && trigger?.matches(":focus-visible")) changeOpen(true);
        }}
        onBlur={(event: FocusEvent) => {
          if (!content?.contains(event.relatedTarget as Node | null)) changeOpen(false);
        }}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === "Enter" || event.key === " " || event.key === "ArrowDown") {
            event.preventDefault();
            changeOpen(true);
            queueMicrotask(() => content?.focus({ preventScroll: true }));
          }
        }}
      >
        {props.icon}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={(element) => (content = element)}
          class="z-50 w-96 max-w-options max-h-options overflow-y-auto overscroll-contain rounded-md border bg-popover p-3 text-xs text-popover-foreground shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          onPointerEnter={onPointerEnter}
          onPointerLeave={onPointerLeave}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onEscapeKeyDown={() => {
            if (content?.contains(document.activeElement)) returnFocus();
          }}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === "Tab") {
              returnFocus();
              changeOpen(false);
            }
          }}
        >
          <Popover.Title class="sr-only">{props.label}</Popover.Title>
          <div class="space-y-2 divide-y divide-border">
            <For each={props.sections}>
              {(rows) => (
                <dl class="space-y-2 pb-2 last:pb-0">
                  <For each={rows}>
                    {(row) => (
                      <div class="min-w-0 space-y-1 sm:grid sm:grid-cols-condition sm:gap-2 sm:space-y-0">
                        <dt class="font-medium wrap-anywhere">{row.label}</dt>
                        <dd class="min-w-0 whitespace-pre-line wrap-anywhere">{row.value}</dd>
                      </div>
                    )}
                  </For>
                </dl>
              )}
            </For>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
