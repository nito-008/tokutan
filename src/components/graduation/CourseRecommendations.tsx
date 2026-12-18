import ArrowUpRight from "lucide-solid/icons/arrow-up-right";
import BookOpen from "lucide-solid/icons/book-open";
import ChevronDown from "lucide-solid/icons/chevron-down";
import { type Component, createSignal, For, onCleanup, Show } from "solid-js";
import type {
  RecommendationInput,
  Recommendations,
} from "~/lib/requirements/recommendations.worker";

export const CourseRecommendations: Component<{ input: RecommendationInput }> = (props) => {
  const [results, setResults] = createSignal<Recommendations>();
  const [failed, setFailed] = createSignal(false);
  const year = () => Math.max(...Object.keys(props.input.catalog).map(Number));
  let worker: Worker | undefined;

  const stop = () => {
    worker?.terminate();
    worker = undefined;
  };
  onCleanup(stop);

  const fail = () => {
    stop();
    setFailed(true);
  };

  const search = () => {
    if (worker || results()) return;
    setFailed(false);
    try {
      worker = new Worker(
        new URL("../../lib/requirements/recommendations.worker.ts", import.meta.url),
        {
          type: "module",
        },
      );
      worker.onmessage = ({ data }: MessageEvent<Recommendations>) => {
        stop();
        setResults(data);
      };
      worker.onerror = fail;
      worker.onmessageerror = fail;
      worker.postMessage(props.input);
    } catch {
      fail();
    }
  };

  return (
    <details
      class="group rounded-lg border bg-muted/30 text-sm"
      onToggle={(event) => {
        if (event.currentTarget.open) search();
      }}
    >
      <summary class="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-medium [&::-webkit-details-marker]:hidden">
        <BookOpen class="size-4 shrink-0" aria-hidden="true" />
        不足を補う履修候補
        <ChevronDown class="ml-auto size-4 shrink-0 group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div class="space-y-3 px-4 pb-4" aria-live="polite">
        <Show
          when={results()}
          fallback={
            <Show when={failed()} fallback={<p>算入できる科目を確認中…</p>}>
              <p class="credit-missing">
                候補を取得できませんでした。閉じてもう一度開いてください。
              </p>
            </Show>
          }
        >
          {(rows) => (
            <Show
              when={rows().length}
              fallback={
                <p class="credit-earned">
                  履修中の科目をすべて修得すると、卒業要件を満たす見込みです。
                </p>
              }
            >
              <p class="text-xs leading-relaxed text-muted-foreground">
                履修中の科目をすべて修得した場合に残る不足です。各候補は1科目ずつ加えて判定しています。
                開講時期や履修条件は
                <a
                  href="https://kdb.tsukuba.ac.jp/"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-0.5 underline underline-offset-2"
                >
                  {year()}年度のKdB
                  <ArrowUpRight class="size-3" aria-hidden="true" />
                </a>
                で確認してください。
              </p>
              <For each={rows()}>
                {(row) => (
                  <section class="border-t pt-3">
                    <h4 class="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 font-medium">
                      <span class="min-w-0 [overflow-wrap:anywhere]">{row.label}</span>
                      <span class="credit-missing whitespace-nowrap text-xs font-semibold">
                        あと{row.missingCredits}単位
                      </span>
                    </h4>
                    <ul class="space-y-1">
                      <For
                        each={row.courses}
                        fallback={
                          <li class="text-xs text-muted-foreground">
                            自動で候補を絞り込めませんでした。
                          </li>
                        }
                      >
                        {(course) => (
                          <li class="flex flex-wrap items-baseline gap-x-3">
                            <span>{course.name}</span>
                            <span class="text-xs text-muted-foreground">{course.id}</span>
                            <span class="ml-auto whitespace-nowrap text-xs tabular-nums">
                              {course.credits}単位
                            </span>
                          </li>
                        )}
                      </For>
                    </ul>
                  </section>
                )}
              </For>
            </Show>
          )}
        </Show>
      </div>
    </details>
  );
};
