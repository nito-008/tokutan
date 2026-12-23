import ArrowUpRight from "lucide-solid/icons/arrow-up-right";
import BookOpen from "lucide-solid/icons/book-open";
import ChevronDown from "lucide-solid/icons/chevron-down";
import {
  type Component,
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  onCleanup,
  Show,
} from "solid-js";
import type {
  RecommendationInput,
  RecommendationRequest,
  Recommendations,
} from "~/lib/requirements/recommendations.worker";
import { CourseRow } from "./CourseRow";

interface CourseRecommendationsProps {
  input: RecommendationInput;
  showInProgress: boolean;
}

type WorkerResponse =
  | { type: "result"; requestId: number; sections: Recommendations }
  | { type: "error"; requestId: number; message: string };

/**
 * @param props 履修候補の計算入力と履修中科目の表示設定
 * @returns 開いたときに候補を計算する一覧
 */
export const CourseRecommendations: Component<CourseRecommendationsProps> = (props) => {
  const [results, setResults] = createSignal<Recommendations>();
  const [failed, setFailed] = createSignal(false);
  const cache = new WeakMap<RecommendationInput, Recommendations>();
  const year = createMemo(() => {
    const years = Object.keys(props.input.catalog).map(Number).filter(Number.isFinite);
    return years.length ? Math.max(...years) : undefined;
  });
  let details: HTMLDetailsElement | undefined;
  let worker: Worker | undefined;

  let catalog: RecommendationInput["catalog"] | undefined;
  let master: RecommendationInput["master"] | undefined;
  let sequence = 0;
  let pending: number | undefined;

  /** 計算を終了して配布データへの参照を解放する。 */
  const stop = () => {
    pending = undefined;
    catalog = undefined;
    master = undefined;
    if (!worker) return;
    worker.onmessage = worker.onerror = worker.onmessageerror = null;
    worker.terminate();
    worker = undefined;
  };

  const fail = () => {
    stop();
    setFailed(true);
  };

  /** @param event Workerから返された計算結果またはエラー */
  function receive(event: MessageEvent<WorkerResponse>): void {
    const { data } = event;
    if (data.requestId !== pending) return;
    pending = undefined;
    if (data.type === "error") fail();
    else {
      cache.set(props.input, data.sections);
      setResults(data.sections);
    }
  }

  /** 開いている一覧の未取得の候補を要求する。 */
  const search = () => {
    if (pending !== undefined || results()) return;
    setFailed(false);
    try {
      if (!worker) {
        worker = new Worker(
          new URL("../../lib/requirements/recommendations.worker.ts", import.meta.url),
          { type: "module" },
        );
        worker.onmessage = receive;
        worker.onerror = fail;
        worker.onmessageerror = fail;
      }
      const input = props.input;
      if (catalog !== input.catalog || master !== input.master) {
        catalog = input.catalog;
        master = input.master;
        worker.postMessage({ type: "init", kdb: catalog, master } satisfies RecommendationRequest);
      }
      pending = ++sequence;
      worker.postMessage({
        type: "compute",
        requestId: pending,
        requirements: input.requirements,
        records: input.records,
      } satisfies RecommendationRequest);
    } catch {
      fail();
    }
  };

  onCleanup(stop);
  createEffect(
    on(
      () => props.input,
      (input) => {
        pending = undefined;
        setResults(cache.get(input));
        setFailed(false);
        if (details?.open) search();
      },
      { defer: true },
    ),
  );

  return (
    <details
      ref={(element) => (details = element)}
      data-layout="recommendations"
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
      <div class="space-y-4 px-4 pb-4" aria-live="polite">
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
                <Show
                  when={props.showInProgress}
                  fallback={<p>自動で候補を絞り込めませんでした。</p>}
                >
                  <p class="credit-earned">
                    履修中の科目をすべて修得すると、卒業要件を満たす見込みです。
                  </p>
                </Show>
              }
            >
              <p class="text-xs text-muted-foreground">
                {props.showInProgress
                  ? "履修中の科目をすべて修得した場合に残る不足です。 開講時期や履修条件は"
                  : "開講時期や履修条件は"}
                <a
                  href="https://kdb.tsukuba.ac.jp/"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-1 underline underline-offset-2"
                >
                  {year()}年度のKdB
                  <ArrowUpRight class="size-3" aria-hidden="true" />
                </a>
                で確認してください。
              </p>
              <For each={rows()}>
                {(row) => (
                  <section class="space-y-1 border-t pt-3">
                    <h4 class="flex flex-wrap items-baseline justify-between gap-x-2 font-medium">
                      <span class="min-w-0 wrap-anywhere">{row.label}</span>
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
                          <li>
                            <CourseRow name={course.name} id={course.id} credits={course.credits} />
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
