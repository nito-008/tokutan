import ArrowUpRight from "lucide-solid/icons/arrow-up-right";
import Check from "lucide-solid/icons/check";
import Clock from "lucide-solid/icons/clock";
import { type Component, createMemo, For, Show } from "solid-js";
import { Card } from "~/components/ui/card";
import {
  buildHandbook,
  creditGauge,
  type Credits,
  type HandbookBlock,
} from "~/lib/requirements/handbook";
import type { GraduationRequirements, RequirementStatus } from "~/types";
import "./handbook.css";

/** @param credits 算入結果と必要単位数 @returns 履修要覧の単位数欄の表記 */
function range(credits: Credits) {
  const { requiredCredits: min, maxCredits: max } = credits;
  return max === undefined ? min : `${min}〜${max}`;
}

const Fill: Component<{ credits: Credits }> = (props) => (
  <Show when={creditGauge(props.credits)}>
    {(gauge) => (
      <span class="hb-fill" aria-hidden="true">
        <span class="hb-missing" style={{ height: `${gauge().missingPercent}%` }} />
        <span class="hb-pending" style={{ height: `${gauge().pendingPercent}%` }} />
        <span class="hb-earned" style={{ height: `${gauge().percent}%` }} />
      </span>
    )}
  </Show>
);

const Count: Component<{ credits: Credits; colorEarned?: boolean }> = (props) => (
  <span class="hb-count">
    <span class="sr-only">履修済み</span>
    <strong classList={{ "hb-count-earned": props.colorEarned && props.credits.earnedCredits > 0 }}>
      {props.credits.earnedCredits}
    </strong>
    <Show when={props.credits.inProgressCredits > 0}>
      <span class="hb-plus">
        <span class="sr-only">履修中</span>+{props.credits.inProgressCredits}
      </span>
    </Show>
  </span>
);

const Shortage: Component<{ credits: Credits }> = (props) => (
  <Show when={creditGauge(props.credits)?.missingCredits}>
    {(missing) => <span class="hb-shortage">不足 {missing()}</span>}
  </Show>
);

const Rate: Component<{ credits: Credits; class?: string }> = (props) => (
  <Show when={creditGauge(props.credits)}>
    {(gauge) => (
      <span class={props.class}>
        {gauge().kind === "capacity" ? "枠 " : ""}
        {Math.floor(gauge().achievementPercent * 10) / 10}%
      </span>
    )}
  </Show>
);

const Block: Component<{ block: HandbookBlock; elective: boolean }> = (props) => {
  const b = props.block;
  const gauge = creditGauge(b);
  return (
    <div class="hb-block" classList={{ "hb-course": b.singleCourse }}>
      <Fill credits={b} />
      <span class="whitespace-pre-line">{b.label}</span>
      <Show
        when={b.singleCourse}
        fallback={
          <div class="hb-figures">
            <span>
              <Count credits={b} colorEarned={!gauge} />
              <Show when={gauge} fallback=" 単位">
                <span class="hb-limit">
                  {" "}
                  / {range(b)}
                  {props.elective && b.requiredCredits && b.maxCredits === undefined ? "〜" : ""}
                </span>
              </Show>
            </span>
            <Rate credits={b} class="hb-rate" />
            <Shortage credits={b} />
          </div>
        }
      >
        <span class="hb-units">
          <Show when={b.isSatisfied}>
            <Check class="size-3.5" aria-label="履修済み" />
          </Show>
          <Show when={b.inProgressCredits > 0}>
            <Clock class="size-3.5" aria-label="履修中" />
          </Show>
          <Show when={gauge?.missingCredits}>
            {(missing) => (
              <span class="hb-shortage" role="img" aria-label={`不足 ${missing()} 単位`}>
                !
              </span>
            )}
          </Show>
          {b.requiredCredits}
        </span>
      </Show>
    </div>
  );
};

interface HandbookTableProps {
  requirements: GraduationRequirements;
  status: RequirementStatus;
}

export const HandbookTable: Component<HandbookTableProps> = (props) => {
  const sheet = createMemo(() => buildHandbook(props.requirements, props.status));
  const foundation = () => sheet().categories.slice(2);
  const subtotals = () => sheet().totals.slice(0, -1);
  const isEngineering = () => props.requirements.department === "工学システム学類";
  const handbookUrl = () =>
    `https://www.tsukuba.ac.jp/education/ug-courses-directory/${props.requirements.year}/pdf/5-2.pdf#page=${props.requirements.handbookPage}`;
  return (
    <Card class="handbook overflow-hidden">
      <header class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div>
          <h2 class="text-sm font-semibold tracking-wide">卒業に必要な履修科目及び修得単位数</h2>
          <a
            href={handbookUrl()}
            class="inline-flex items-center gap-1 text-xs text-muted-foreground hover:underline"
            target="_blank"
            rel="noopener noreferrer"
          >
            {props.requirements.year}年度 履修要覧 · {props.requirements.department}
            <ArrowUpRight class="size-3.5" aria-hidden="true" />
          </a>
        </div>
        <div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          <span class="flex items-center gap-1.5">
            <i class="hb-earned" />
            履修済み <b>{props.status.totalEarnedCredits}</b>
          </span>
          <span class="flex items-center gap-1.5">
            <i class="hb-pending" />
            履修中 <b>{props.status.totalInProgressCredits}</b>
          </span>
          <span class="flex items-center gap-1.5">
            <i class="hb-missing" />
            不足
          </span>
          <span class="flex items-center gap-1.5">
            <i class="hb-outside" />
            対象外
          </span>
          <span>
            必要 <b>{props.status.totalRequiredCredits}</b> 単位
          </span>
        </div>
      </header>
      <div
        class="overflow-x-auto focus-visible:outline-offset-[-2px]"
        role="region"
        aria-label="履修要覧の単位表"
        tabindex="0"
      >
        <table style={{ "--course-columns": `${sheet().columns.length}` }}>
          <caption class="sr-only">{props.requirements.major}の区分別の履修単位と必要単位</caption>
          <colgroup>
            <col class="hb-major-col" />
            <col span={sheet().columns.length} />
            <col span={sheet().totals.length} class="hb-total-col" />
          </colgroup>
          <thead>
            <tr>
              <th rowspan={3} scope="col">
                <span class="hb-vertical">{isEngineering() ? "コース" : "主専攻分野"}</span>
              </th>
              <For each={sheet().categories.slice(0, 2)}>
                {(cat) => (
                  <th rowspan={2} colspan={cat.columns.length}>
                    {cat.label}
                  </th>
                )}
              </For>
              <th colspan={foundation().flatMap((cat) => cat.columns).length}>基礎科目</th>
              <th rowspan={2} colspan={subtotals().length}>
                計
              </th>
              <th rowspan={3} scope="col">
                合計
              </th>
            </tr>
            <tr>
              <For each={foundation()}>
                {(cat) => <th colspan={cat.columns.length}>{cat.label}</th>}
              </For>
            </tr>
            <tr>
              <For each={sheet().columns}>{(column) => <th scope="col">{column.label}</th>}</For>
              <For each={subtotals()}>{(total) => <th scope="col">{total.label}</th>}</For>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">
                <span class="hb-vertical">{props.requirements.major}</span>
              </th>
              <For each={sheet().columns}>
                {(column) => (
                  <td class="hb-outside">
                    <For each={column.blocks}>
                      {(block) => <Block block={block} elective={column.type === "elective"} />}
                    </For>
                  </td>
                )}
              </For>
              <For each={sheet().totals}>
                {(total) => (
                  <td class="hb-total">
                    <Fill credits={total} />
                    <strong>
                      <Rate credits={total} />
                    </strong>
                    <div>
                      <Shortage credits={total} />
                    </div>
                    <Show when={!total.isSatisfied && total.earnedCredits >= total.requiredCredits}>
                      <span class="block hb-shortage">内訳未達</span>
                    </Show>
                  </td>
                )}
              </For>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">
                <span class="hb-vertical">単位計</span>
              </th>
              <For each={sheet().columns}>
                {(column) => (
                  <td>
                    <Fill credits={column.credits} />
                    <Count credits={column.credits} />
                    <span class="hb-limit"> / {range(column.credits)}</span>
                    <Rate credits={column.credits} class="block hb-rate" />
                    <div>
                      <Shortage credits={column.credits} />
                    </div>
                    <Show
                      when={
                        !column.credits.isSatisfied &&
                        column.credits.earnedCredits >= column.credits.requiredCredits
                      }
                    >
                      <span class="block hb-shortage">内訳未達</span>
                    </Show>
                  </td>
                )}
              </For>
              <For each={sheet().totals}>
                {(total) => (
                  <td class="hb-summary">
                    <Count credits={total} />
                    <div class="hb-limit">/ {total.requiredCredits}</div>
                    <Rate credits={total} class="block hb-rate" />
                  </td>
                )}
              </For>
            </tr>
          </tfoot>
        </table>
      </div>
      <div class="space-y-1 px-4 py-2 text-xs leading-relaxed text-muted-foreground">
        <p>
          <span class="xl:hidden">表は横にスクロールできます。 </span>
          達成率は履修済み単位を各欄の下限で割った値です。「枠」は上限の使用率です。水色の「＋」は履修中、赤は履修中を含めても残る不足分です。合計のほか、各欄の下限も満たす必要があります。
        </p>
        <Show when={isEngineering()}>
          <p>
            FJで始まる学類長指定科目は自動集計の対象外です。基礎科目関連科目の除外条件と専門英語B・専門英語演習の指定は
            <a href={handbookUrl()} class="underline" target="_blank" rel="noopener noreferrer">
              履修要覧の注9・10・12
            </a>
            を確認してください。
          </p>
        </Show>
      </div>
    </Card>
  );
};
