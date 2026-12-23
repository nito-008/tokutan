import Dexie, { type EntityTable } from "dexie";
import { nanoid } from "nanoid";
import type { CoursePlan, EnrollmentData, GraduationRequirements, UserProfile } from "~/types";

// 設定の型
export interface Setting {
  key: string;
  value: unknown;
}

// Dexie DBクラス定義
class TokutanDB extends Dexie {
  enrollment!: EntityTable<EnrollmentData, "id">;
  profiles!: EntityTable<UserProfile, "id">;
  coursePlans!: EntityTable<CoursePlan, "id">;
  settings!: EntityTable<Setting, "key">;

  constructor() {
    super("tokutan");

    this.version(1).stores({
      requirements: "id, name, year, department, isDefault",
      enrollment: "id, profileId",
      profiles: "id, name, enrollmentYear",
      coursePlans: "id, profileId",
      kdbCache: "id, name",
      settings: "key",
    });

    this.version(2).stores({
      requirements:
        "id, year, department, major, isDefault, [year+department], [year+department+major]",
      enrollment: "id, profileId",
      profiles: "id, name, enrollmentYear",
      coursePlans: "id, profileId",
      kdbCache: "id, name",
      settings: "key",
    });

    this.version(3).stores({
      requirements:
        "id, year, department, major, isDefault, [year+department], [year+department+major]",
      enrollment: "id, profileId",
      profiles: "id, name, enrollmentYear",
      coursePlans: "id, profileId",
      kdbCache: "id, name",
      settings: "key",
      courseTypeMaster: "id",
    });

    this.version(4)
      .stores({ kdbCache: null, courseTypeMaster: null })
      .upgrade(async (tx) => {
        await tx.table("settings").delete("kdbCachedAt");
      });
  }
}

const storage = new TokutanDB();
const imports = storage.table<GraduationRequirements & { imported?: boolean }, string>(
  "requirements",
);

// 要件テーブルを直接公開すると、旧版の配布キャッシュを再利用したり既存の要件を書き換えたりできてしまう。
export const db = {
  enrollment: storage.enrollment,
  profiles: storage.profiles,
  coursePlans: storage.coursePlans,
  settings: storage.settings,
  transaction: storage.transaction.bind(storage),

  /** @returns 旧形式を含む、利用者が取り込んだ要件のみ */
  async getImportedRequirements(): Promise<GraduationRequirements[]> {
    const rows = await imports
      .filter((r) => r.imported === true || r.id.startsWith("req-imported-"))
      .toArray();
    for (const row of rows) delete row.imported;
    return rows;
  },

  /**
   * @param data 取り込み対象の卒業要件
   * @returns 既存の要件と既定選択を上書きしない独立したコピー
   */
  async addImportedRequirement(
    data: Omit<GraduationRequirements, "createdAt" | "updatedAt">,
  ): Promise<GraduationRequirements> {
    const now = new Date().toISOString();
    const imported = {
      ...data,
      id: `requ_${nanoid()}`,
      isDefault: false,
      createdAt: now,
      updatedAt: now,
    };
    await imports.add({ ...imported, imported: true });
    return imported;
  },
};

/** @returns 利用者による全データの初期化が完了した時点で解決するPromise */
export async function resetDatabase(): Promise<void> {
  await storage.delete();
  await storage.open();
}
