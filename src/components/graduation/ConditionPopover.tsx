import * as Popover from "@kobalte/core/popover";
import Info from "lucide-solid/icons/info";
import { type Component, createSignal, For, onCleanup } from "solid-js";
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
export const ConditionPopover: Component<ConditionPopoverProps> = (props) => {
  const [open, setOpen] = createSignal(false);
  let trigger: HTMLButtonElement | undefined;
  let content: HTMLDivElement | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let returningFocus = false;
  const label = () => `${props.label}の算入条件`;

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
        aria-label={label()}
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
        <Info class="size-4" aria-hidden="true" />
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
          <Popover.Title class="sr-only">{label()}</Popover.Title>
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
