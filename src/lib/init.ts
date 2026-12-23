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

export interface InitializedAppState extends AppState {
  availableRequirements: GraduationRequirements[];
}

/** @returns プロファイル、選択中の要件、利用可能な要件一覧と履修データ */
export async function initializeApp(): Promise<InitializedAppState> {
  const profilePromise = ensureDefaultProfile();
  const [profile, availableRequirements, enrollment] = await Promise.all([
    profilePromise,
    getAllRequirements(),
    profilePromise.then((profile) => getEnrollment(profile.id)),
  ]);
  return {
    profile,
    availableRequirements,
    requirements: initialRequirement(availableRequirements, profile.selectedRequirementsId),
    enrollment: enrollment ?? null,
  };
}
