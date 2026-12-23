import {
  ArcElement,
  Chart,
  type ChartConfiguration,
  DoughnutController,
  Legend,
  Tooltip,
} from "chart.js";
import { type Component, createEffect, onCleanup, Show } from "solid-js";
import { formatCreditPercentage } from "~/lib/requirements/credits";
import { effectiveCredits } from "~/lib/requirements/display";
import { cn } from "~/lib/utils";
import type { RequirementStatus } from "~/types";
import { PendingCredits } from "./PendingCredits";

// Chart.jsのコンポーネントを登録
Chart.register(DoughnutController, ArcElement, Tooltip, Legend);

interface DonutChartProps {
  segments: ChartSegment[];
  totalEarned: number;
  totalRequired: number;
  totalInProgress: number;
  surplusCredits: number;
}

interface ChartSegment {
  label: string;
  credits: number;
  requiredCredits?: number;
  color: string;
  legendColor?: string;
  striped?: boolean;
}

const remainingColor = "#e5e7eb";
const pendingColor = "#e0f2fe";
const stripeColor = "#38bdf8";
const stripePeriod = 8;
const stripeWidth = 2;
const stripeStart = (stripePeriod - stripeWidth) / 2;
const stripeEnd = stripeStart + stripeWidth;
const stripeBackground = `repeating-linear-gradient(135deg,
  ${pendingColor} 0 ${stripeStart - 0.5}px,
  ${stripeColor} ${stripeStart + 0.5}px ${stripeEnd - 0.5}px,
  ${pendingColor} ${stripeEnd + 0.5}px ${stripePeriod}px)`;
const categoryColors: Record<string, string> = {
  専門科目: "#0284c7", // sky-600 (濃い水色)
  専門基礎科目: "#0ea5e9", // sky-500 (水色)
  基礎科目共通科目: "#38bdf8", // sky-400 (明るい水色)
  基礎科目関連科目: "#7dd3fc", // sky-300 (薄い水色)
};

/**
 * @param status 卒業判定結果
 * @returns 円グラフの中央と凡例に表示する有効単位とその内訳
 */
export function graduationChartData(status: RequirementStatus): DonutChartProps {
  const credits = effectiveCredits(status);
  const segments: ChartSegment[] = status.categoryStatuses.map((category, index) => ({
    label: category.categoryName,
    credits: credits.categoryCredits[index],
    requiredCredits: category.requiredCredits,
    color: categoryColors[category.categoryName] || "#94a3b8",
    legendColor: categoryColors[category.categoryName] || "#bae6fd",
  }));
  if (credits.inProgressCredits > 0) {
    segments.push({
      label: "履修中",
      credits: credits.inProgressCredits,
      color: pendingColor,
      striped: true,
    });
  }
  if (credits.remainingCredits > 0) {
    segments.push({ label: "未取得", credits: credits.remainingCredits, color: remainingColor });
  }
  return {
    segments,
    totalEarned: credits.earnedCredits,
    totalInProgress: credits.inProgressCredits,
    totalRequired: status.totalRequiredCredits,
    surplusCredits: credits.surplusCredits,
  };
}

/**
 * @param segment グラフの区分
 * @returns 凡例とツールチップの単位数
 */
export function chartSegmentCredits(segment: ChartSegment): string {
  return segment.requiredCredits === undefined
    ? String(segment.credits)
    : `${segment.credits}/${segment.requiredCredits}`;
}

/**
 * @param segment グラフの区分
 * @returns 凡例の色と斜線
 */
export function chartSegmentStyle(segment: ChartSegment) {
  return {
    "background-color": segment.legendColor ?? segment.color,
    "background-image": segment.striped ? stripeBackground : undefined,
  };
}

/**
 * @param canvas 円グラフのキャンバス
 * @param scale 斜線の描画倍率
 * @returns 履修中部分の斜線パターン
 */
function createStripePattern(canvas: HTMLCanvasElement, scale: number): CanvasPattern | string {
  const tile = canvas.ownerDocument.createElement("canvas");

  tile.width = stripePeriod * scale;
  tile.height = 1;
  const context = tile.getContext("2d");
  const target = canvas.getContext("2d");
  if (!context || !target) return pendingColor;

  context.fillStyle = pendingColor;
  context.fillRect(0, 0, tile.width, tile.height);
  // タイルごとに斜線を描くと線端のアンチエイリアスが継ぎ目に残る。
  context.fillStyle = stripeColor;
  context.fillRect(stripeStart * scale, 0, stripeWidth * scale, tile.height);
  const pattern = target.createPattern(tile, "repeat");
  pattern?.setTransform(new DOMMatrix().rotate(45).scale(1 / scale));
  return pattern ?? pendingColor;
}

/**
 * @param props 単位数と内訳
 * @returns 卒業要件の達成率を示す円グラフ
 */
export const DonutChart: Component<DonutChartProps> = (props) => {
  let canvasRef: HTMLCanvasElement | undefined;
  let chartInstance: Chart<"doughnut"> | null = null;

  const patterns = new Map<number, CanvasPattern | string>();
  /** @param canvas 描画先
   * @returns 現在の倍率に対応する斜線 */
  function stripe(canvas: HTMLCanvasElement) {
    const scale = Math.max(1, Math.ceil(window.devicePixelRatio || 1));
    const cached = patterns.get(scale);
    if (cached) return cached;
    const pattern = createStripePattern(canvas, scale);
    patterns.set(scale, pattern);
    return pattern;
  }
  /** @returns 現在の単位数と区分に対応する描画データ */
  const buildChartData = (): ChartConfiguration<"doughnut">["data"] => ({
    labels: props.segments.map((segment) => segment.label),
    datasets: [
      {
        data: props.segments.map((segment) => segment.credits),
        backgroundColor: props.segments.map((segment) =>
          segment.striped && canvasRef ? stripe(canvasRef) : segment.color,
        ),
        borderWidth: 0,
        hoverOffset: 4,
      },
    ],
  });
  const options: ChartConfiguration<"doughnut">["options"] = {
    responsive: true,
    maintainAspectRatio: true,
    cutout: "70%",
    plugins: {
      legend: {
        display: false,
      },
      tooltip: {
        callbacks: {
          label: (context) => {
            const segment = props.segments[context.dataIndex];
            return `${segment.label}: ${chartSegmentCredits(segment)}単位`;
          },
        },
      },
    },
  };
  createEffect(() => {
    if (!canvasRef) return;

    if (!chartInstance) {
      chartInstance = new Chart(canvasRef, { type: "doughnut", data: buildChartData(), options });
      return;
    }
    chartInstance.data = buildChartData();
    chartInstance.update();
  });

  onCleanup(() => {
    chartInstance?.destroy();
    chartInstance = null;
  });

  const percentage = () =>
    formatCreditPercentage(props.totalEarned + props.totalInProgress, props.totalRequired);

  return (
    <div class="relative mx-auto aspect-square w-full max-w-64">
      <canvas
        ref={(element) => {
          canvasRef = element;
        }}
      />
      <div class="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
        <span class="text-3xl font-bold whitespace-nowrap tabular-nums">{percentage()}</span>
        <span
          class={cn(
            "text-sm whitespace-nowrap tabular-nums text-muted-foreground",
            props.totalInProgress > 0 &&
              "pointer-events-auto max-w-3/5 text-center whitespace-normal",
          )}
        >
          <span class="sr-only">修得済み</span>
          {props.totalEarned}
          <wbr />
          <PendingCredits credits={props.totalInProgress} />
          <wbr />
          <span class="whitespace-nowrap">
            /<span class="sr-only">必要</span>
            {props.totalRequired}単位
          </span>
        </span>
        <Show when={props.surplusCredits > 0}>
          <span class="mt-1 text-xs tabular-nums text-muted-foreground">
            余剰 {props.surplusCredits}単位
          </span>
        </Show>
      </div>
    </div>
  );
};
