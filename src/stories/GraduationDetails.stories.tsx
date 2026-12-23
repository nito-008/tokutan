import { createMemo, createResource, createSignal, onCleanup, Show } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import GraduationDetails from "~/components/graduation/GraduationDetails";
import { calculateRequirementStatus } from "~/lib/calculator/requirements";
import { getCourseTypeMaster } from "~/lib/db/courseTypeMaster";
import { fetchKdb } from "~/lib/db/kdb";
import type { GraduationRequirements } from "~/types";
import { type Major, majorLabels, type Scenario, scenarioRecords } from "./enrollments";

/**
 * @param signal 画面を離れた際に取得を中断するシグナル
 * @returns 開講年度別の科目データ
 */
function loadData(signal: AbortSignal) {
  return Promise.all([fetchKdb(signal), getCourseTypeMaster(signal)]);
}

/**
 * @param major 選択した主専攻
 * @param signal 主専攻の変更や画面遷移で取得を中断するシグナル
 * @returns 選択した主専攻の2024年度入学者向け卒業要件
 */
async function loadRequirement(major: Major, signal: AbortSignal): Promise<GraduationRequirements> {
  const response = await fetch(`/data/requirements/2024-${major}.json`, {
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw new Error(`Failed to fetch requirements: ${response.status}`);
  return response.json();
}

/**
 * @param major 架空の履修例に適用する主専攻
 * @param scenario 確認する履修状況
 * @param requirements 対応する卒業要件
 * @param data 開講年度別の科目データ
 * @returns 本番と同じ計算ロジックによる卒業要件の判定と履修候補への入力
 */
function assess(
  major: Major,
  scenario: Scenario,
  requirements: GraduationRequirements,
  data: Awaited<ReturnType<typeof loadData>>,
) {
  const [catalog, master] = data;
  const records = scenarioRecords(catalog, major, scenario);
  const input = { requirements, records, catalog, master };
  const status = calculateRequirementStatus(requirements, records, catalog, master);
  return { input, status };
}

interface ScenarioArgs {
  major: Major;
  scenario: Scenario;
}

/**
 * @param props 主専攻と履修状況を指定するストーリーの引数
 * @returns 選択した履修例の卒業要件詳細
 */
function ScenarioPreview(props: ScenarioArgs) {
  const [showGrades, setShowGrades] = createSignal(false);
  const controller = new AbortController();
  let requirementController: AbortController | undefined;
  onCleanup(() => {
    controller.abort();
    requirementController?.abort();
  });
  const [data] = createResource(() => loadData(controller.signal));
  const [requirement] = createResource(
    () => props.major,
    async (major) => {
      requirementController?.abort();
      requirementController = new AbortController();
      return { major, requirements: await loadRequirement(major, requirementController.signal) };
    },
  );
  const assessment = createMemo(() => {
    const loaded = data.state === "ready" && data();
    const selected = requirement.state === "ready" && requirement();
    if (!loaded || !selected || selected.major !== props.major) return;
    try {
      return { result: assess(selected.major, props.scenario, selected.requirements, loaded) };
    } catch {
      return { failed: true };
    }
  });

  return (
    <main class="page-container flex flex-col gap-6 pt-6 pb-10 sm:pt-10">
      <p class="text-sm font-medium">2024年度入学 {majorLabels[props.major]}</p>
      <Show
        when={assessment()?.result}
        keyed
        fallback={
          <Show
            when={data.error || requirement.error || assessment()?.failed}
            fallback={<output>卒業要件を判定中...</output>}
          >
            <p role="alert">履修例を読み込めませんでした。ページを再読み込みしてください。</p>
          </Show>
        }
      >
        {(result) => (
          <GraduationDetails
            input={result.input}
            status={result.status}
            showGrades={showGrades()}
            onShowGradesChange={setShowGrades}
          />
        )}
      </Show>
    </main>
  );
}

const meta = {
  id: "graduation",
  title: "卒業要件判定",
  component: ScenarioPreview,
  args: { major: "esys-ies", scenario: "inProgress" },
  argTypes: {
    major: {
      name: "主専攻",
      options: Object.keys(majorLabels),
      control: { type: "select", labels: majorLabels },
    },
    scenario: { control: false, table: { disable: true } },
  },
} satisfies Meta<typeof ScenarioPreview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const InProgress: Story = { name: "履修途中", args: { scenario: "inProgress" } };
export const Empty: Story = { name: "未履修", args: { scenario: "empty" } };
export const OnTrack: Story = { name: "履修中で達成見込み", args: { scenario: "onTrack" } };
export const ShortTotal: Story = { name: "区分達成・合計不足", args: { scenario: "shortTotal" } };
export const MissingRequired: Story = {
  name: "125単位でも必修不足",
  args: { scenario: "missingRequired" },
};
export const PendingRequired: Story = {
  name: "125単位修得・指定必修を履修中",
  args: { scenario: "pendingRequired" },
};
export const Recognized: Story = { name: "認定多数", args: { scenario: "recognized" } };
export const Provisional: Story = { name: "仮算入で達成", args: { scenario: "provisional" } };
export const Complete: Story = { name: "卒業達成", args: { scenario: "complete" } };
export const CompleteWithPending: Story = {
  name: "卒業達成・ほかの科目を履修中",
  args: { scenario: "completeWithPending" },
};
export const Surplus: Story = { name: "超過", args: { scenario: "surplus" } };
