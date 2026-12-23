import { db } from "./index";

/**
 * @param key 設定キー
 * @returns 保存値。明示的な解除はnull、未登録ならundefined
 */
export async function getSetting<T>(key: string): Promise<T | null | undefined> {
  const setting = await db.settings.get(key);
  return setting?.value as T | null | undefined;
}

/**
 * @param key 設定キー
 * @param value 保存値または解除を示すnull
 * @returns 保存完了時に解決するPromise
 */
export async function setSetting<T>(key: string, value: T | null): Promise<void> {
  await db.settings.put({ key, value });
}

// 設定を削除
export async function deleteSetting(key: string): Promise<void> {
  await db.settings.delete(key);
}

// 全設定を取得
export async function getAllSettings(): Promise<Record<string, unknown>> {
  const settings = await db.settings.toArray();
  return Object.fromEntries(settings.map((s) => [s.key, s.value]));
}

// デフォルト設定キー
export const SettingKeys = {
  ACTIVE_PROFILE_ID: "activeProfileId",
  LAST_IMPORT_DATE: "lastImportDate",
  THEME: "theme",
} as const;
