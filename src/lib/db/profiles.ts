import { nanoid } from "nanoid";
import type { UserProfile } from "~/types";
import { db } from "./index";
import { getSetting, SettingKeys, setSetting } from "./settings";

// 全プロファイルを取得
export async function getAllProfiles(): Promise<UserProfile[]> {
  return db.profiles.toArray();
}

// プロファイルを取得
export async function getProfile(id: string): Promise<UserProfile | undefined> {
  return db.profiles.get(id);
}

// アクティブなプロファイルを取得
export async function getActiveProfile(): Promise<UserProfile | undefined> {
  const activeId = await getSetting<string>(SettingKeys.ACTIVE_PROFILE_ID);
  if (!activeId) return undefined;
  return getProfile(activeId);
}

// アクティブなプロファイルを設定
export async function setActiveProfile(id: string): Promise<void> {
  await setSetting(SettingKeys.ACTIVE_PROFILE_ID, id);
}

// プロファイルを保存
export async function saveProfile(profile: UserProfile): Promise<string> {
  const now = new Date().toISOString();
  const data: UserProfile = {
    ...profile,
    updatedAt: now,
    createdAt: profile.createdAt || now,
  };
  await db.profiles.put(data);
  return data.id;
}

/**
 * @param name 表示名
 * @param enrollmentYear 入学年度
 * @param department 学類
 * @returns 保存したプロファイル
 */
export async function createProfile(
  name: string,
  enrollmentYear: number,
  department: string,
): Promise<UserProfile> {
  const now = new Date().toISOString();
  const profile: UserProfile = {
    id: `profile-${nanoid()}`,
    name,
    enrollmentYear,
    department,
    createdAt: now,
    updatedAt: now,
  };
  await db.profiles.add(profile);
  return profile;
}

/**
 * @param id 削除するプロファイルID
 * @returns 関連データの削除と選択の変更が完了した時点で解決するPromise
 */
export async function deleteProfile(id: string): Promise<void> {
  await db.transaction(
    "rw",
    [db.profiles, db.enrollment, db.coursePlans, db.settings],
    async () => {
      await db.profiles.delete(id);
      await db.enrollment.where("profileId").equals(id).delete();
      await db.coursePlans.where("profileId").equals(id).delete();
      if ((await getSetting<string>(SettingKeys.ACTIVE_PROFILE_ID)) === id) {
        const next = await db.profiles.toCollection().first();
        await setSetting(SettingKeys.ACTIVE_PROFILE_ID, next?.id ?? null);
      }
    },
  );
}

/**
 * @param profileId プロファイルID
 * @param requirementsId 選択する卒業要件ID
 * @returns 保存した更新日時
 */
export async function updateSelectedRequirements(
  profileId: string,
  requirementsId: string,
): Promise<string> {
  const updatedAt = new Date().toISOString();
  const count = await db.profiles.update(profileId, {
    selectedRequirementsId: requirementsId,
    updatedAt,
  });
  if (!count) throw new Error("Profile not found");
  return updatedAt;
}

/** @returns 選択済み、先頭、または初回作成したプロファイル */
export async function ensureDefaultProfile(): Promise<UserProfile> {
  const active = await getActiveProfile();
  if (active) return active;
  return db.transaction("rw", db.profiles, db.settings, async () => {
    const current = await getActiveProfile();
    if (current) return current;
    const profile =
      (await db.profiles.toCollection().first()) ??
      (await createProfile("デフォルト", new Date().getFullYear(), "工学システム学類"));
    await setActiveProfile(profile.id);
    return profile;
  });
}
