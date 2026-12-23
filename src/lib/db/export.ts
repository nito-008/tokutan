import { getAllRequirements } from "./requirements";
import { getRequirementLabel } from "~/lib/requirements/label";
import type { GraduationRequirements } from "~/types";

/**
 * @param data JSONに変換するデータ
 * @param filename 保存ファイル名
 * @returns ダウンロード開始後に終了
 */
export function downloadJson(data: unknown, filename: string): void {
  downloadText(JSON.stringify(data, null, 2), filename);
}

/**
 * @param json 整形済みJSON
 * @param filename 保存ファイル名
 * @returns ダウンロード開始後に終了
 */
function downloadText(json: string, filename: string): void {
  const blob = new Blob([json], { type: "application/json" });
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  try {
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
  } finally {
    URL.revokeObjectURL(url);
    a.remove();
  }
}

/**
 * @param id 卒業要件ID
 * @returns 該当する卒業要件。未登録ならundefined
 */
export async function exportRequirements(id: string): Promise<GraduationRequirements | undefined> {
  return (await getAllRequirements()).find((req) => req.id === id);
}

/**
 * @param requirements 取得済みの卒業要件
 * @returns DB内部の取り込みフラグを除いたJSON
 */
export function exportRequirementsObjectToJson(requirements: GraduationRequirements): string {
  const copy: GraduationRequirements & { imported?: boolean } = { ...requirements };
  delete copy.imported;
  return JSON.stringify(copy, null, 2);
}

/**
 * @param requirements 取得済みの卒業要件
 * @returns ダウンロード開始後に終了
 */
export function downloadRequirementsObject(requirements: GraduationRequirements): void {
  const label = getRequirementLabel(requirements).replace(/[\s\\/:*?"<>|]+/g, "-");
  downloadText(
    exportRequirementsObjectToJson(requirements),
    "tokutan-requirements-" + label + ".json",
  );
}

/**
 * @param id 卒業要件ID
 * @returns 指定された卒業要件。未登録なら例外を投げる
 */
async function requireRequirements(id: string): Promise<GraduationRequirements> {
  const req = await exportRequirements(id);
  if (!req) throw new Error("Requirements not found");
  return req;
}

/**
 * @param id 卒業要件ID
 * @returns 整形済みの卒業要件JSON
 */
export async function exportRequirementsToJson(id: string): Promise<string> {
  return exportRequirementsObjectToJson(await requireRequirements(id));
}

/**
 * @param id 卒業要件ID
 * @returns ダウンロード開始後に解決するPromise
 */
export async function downloadRequirements(id: string): Promise<void> {
  downloadRequirementsObject(await requireRequirements(id));
}

export { downloadRequirements as exportRequirementsAndDownload };
