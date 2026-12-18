import type { EnrollmentData, GraduationRequirements, UserProfile } from "~/types";
import { getEnrollment } from "./db/enrollment";
import { ensureDefaultProfile } from "./db/profiles";
import { initialRequirement } from "./requirements/selector-utils";
import { getAllRequirements } from "./db/requirements";

export interface AppState {
  profile: UserProfile;
  requirements: GraduationRequirements | null;
  enrollment: EnrollmentData | null;
}

// アプリ初期化
export async function initializeApp(): Promise<AppState> {
  // プロファイルを確保
  const profile = await ensureDefaultProfile();

  const available = await getAllRequirements();
  const requirements = initialRequirement(available, profile.selectedRequirementsId);

  // 履修データを取得
  const enrollment = (await getEnrollment(profile.id)) || null;

  return {
    profile,
    requirements,
    enrollment,
  };
}
