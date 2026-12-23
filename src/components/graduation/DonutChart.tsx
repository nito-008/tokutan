import {
  ArcElement,
  Chart,
  type ChartConfiguration,
  DoughnutController,
  Legend,
  Tooltip,
} from "chart.js";
import { type Component, createEffect, onCleanup, onMount } from "solid-js";
import { formatCreditPercentage, graduationChartCredits } from "~/lib/requirements/credits";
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
const stripeColor = "#0284c7";
const stripeTileSize = 8;
const stripeWidth = 2;
const stripePeriod = stripeTileSize / Math.SQRT2;
const stripeBackground = `repeating-linear-gradient(135deg, ${stripeColor} 0px ${stripeWidth}px, ${pendingColor} ${stripeWidth}px ${stripePeriod}px)`;
const categoryColors: Record<string, string> = {
  専門科目: "#0284c7", // sky-600 (濃い水色)
  専門基礎科目: "#0ea5e9", // sky-500 (水色)
  基礎科目共通科目: "#38bdf8", // sky-400 (明るい水色)
  基礎科目関連科目: "#7dd3fc", // sky-300 (薄い水色)
};

/**
 * @param status 卒業判定結果
 * @returns 円グラフと凡例に表示する区分別、履修中、未取得の単位
 */
export function graduationChartSegments(status: RequirementStatus): ChartSegment[] {
  const segments: ChartSegment[] = status.categoryStatuses.map((category) => ({
    label: category.categoryName,
    credits: category.earnedCredits,
    requiredCredits: category.requiredCredits,
    color: categoryColors[category.categoryName] || "#94a3b8",
    legendColor: categoryColors[category.categoryName] || "#bae6fd",
  }));
  const { inProgressCredits, remainingCredits } = graduationChartCredits({
    earnedCredits: status.totalEarnedCredits,
    requiredCredits: status.totalRequiredCredits,
    inProgressCredits: status.totalInProgressCredits,
  });
  if (inProgressCredits > 0) {
    segments.push({
      label:
        inProgressCredits < status.totalInProgressCredits ? "履修中（卒業までの分）" : "履修中",
      credits: inProgressCredits,
      color: pendingColor,
      striped: true,
    });
  }
  if (remainingCredits > 0) {
    segments.push({ label: "未取得", credits: remainingCredits, color: remainingColor });
  }
  return segments;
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
 * @returns 履修中部分の斜線パターン
 */
function createStripePattern(canvas: HTMLCanvasElement): CanvasPattern | string {
  const tile = canvas.ownerDocument.createElement("canvas");
  tile.width = tile.height = stripeTileSize;
  const context = tile.getContext("2d");
  const target = canvas.getContext("2d");
  if (!context || !target) return pendingColor;

  context.fillStyle = pendingColor;
  context.fillRect(0, 0, tile.width, tile.height);
  context.strokeStyle = stripeColor;
  context.lineWidth = stripeWidth;
  context.beginPath();
  for (let offset = 0; offset <= stripeTileSize * 2; offset += stripeTileSize) {
    context.moveTo(offset, 0);
    context.lineTo(offset - stripeTileSize, stripeTileSize);
  }
  context.stroke();
  return target.createPattern(tile, "repeat") ?? pendingColor;
}

export const DonutChart: Component<DonutChartProps> = (props) => {
  let canvasRef: HTMLCanvasElement | undefined;
  let chartInstance: Chart | null = null;

  const getChartConfig = (): ChartConfiguration<"doughnut"> => {
    return {
      type: "doughnut",
      data: {
        labels: props.segments.map((segment) => segment.label),
        datasets: [
          {
            data: props.segments.map((segment) => segment.credits),
            backgroundColor: props.segments.map((segment) =>
              segment.striped && canvasRef ? createStripePattern(canvasRef) : segment.color,
            ),
            borderWidth: 0,
            hoverOffset: 4,
          },
        ],
      },
      options: {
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
      },
    };
  };

  onMount(() => {
    if (canvasRef) {
      chartInstance = new Chart(canvasRef, getChartConfig());
    }
  });

  createEffect(() => {
    if (chartInstance) {
      const config = getChartConfig();
      chartInstance.data = config.data;
      chartInstance.update();
    }
  });

  onCleanup(() => {
    chartInstance?.destroy();
  });

  const percentage = () => formatCreditPercentage(props.totalEarned, props.totalRequired);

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
      </div>
    </div>
  );
};
