import type { GraduationRequirements } from "~/types";

let cachedPromise: Promise<GraduationRequirements[]> | null = null;

/**
 * 公開フォルダ内の要件JSONをすべて読み込む。
 * @returns 要件データの配列
 */
export async function loadAllRequirements(): Promise<GraduationRequirements[]> {
  cachedPromise ??= import("./bundled-requirements")
    .then(({ bundledRequirements }) => bundledRequirements)
    .catch((error) => {
      cachedPromise = null;
      throw error;
    });
  return [...(await cachedPromise)];
}
