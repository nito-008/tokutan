import {
  type Accessor,
  type Component,
  createContext,
  type JSXElement,
  type Setter,
  useContext,
} from "solid-js";
import { getAllRequirements } from "~/lib/db/requirements";
import type { AppState as BaseAppState } from "~/lib/init";
import type { EnrollmentData, GraduationRequirements } from "~/types";

export interface AppState extends BaseAppState {
  availableRequirements?: GraduationRequirements[];
}

const refreshIds = new WeakMap<Setter<AppState | null>, number>();

/**
 * @param setState アプリ状態の更新関数
 * @returns 要件一覧だけを差し替える処理の完了
 */
export async function refreshAvailableRequirements(
  setState: Setter<AppState | null>,
): Promise<void> {
  const id = (refreshIds.get(setState) ?? 0) + 1;
  refreshIds.set(setState, id);
  const availableRequirements = await getAllRequirements();
  if (refreshIds.get(setState) !== id) return;
  setState((prev) => (prev ? { ...prev, availableRequirements } : prev));
}

const AppStateContext = createContext<Accessor<AppState | null>>();
const AppStateSetterContext = createContext<Setter<AppState | null>>();

interface AppStateProviderProps {
  state: Accessor<AppState | null>;
  setState: Setter<AppState | null>;
  children: JSXElement;
}

export const AppStateProvider: Component<AppStateProviderProps> = (props) => (
  <AppStateContext.Provider value={props.state}>
    <AppStateSetterContext.Provider value={props.setState}>
      {props.children}
    </AppStateSetterContext.Provider>
  </AppStateContext.Provider>
);

const ensureContext = <T,>(value: T | undefined, name: string): T => {
  if (!value) {
    throw new Error(`${name} must be used within AppStateProvider`);
  }
  return value;
};

/** @returns 単独表示時には未定義となるアプリ状態の取得関数 */
export const useOptionalAppState = () => useContext(AppStateContext);

/** @returns 単独表示時には未定義となるアプリ状態の更新関数 */
export const useOptionalAppStateSetter = () => useContext(AppStateSetterContext);

export const useAppState = () => ensureContext(useContext(AppStateContext), "AppState");
export const useAppStateSetter = () => ensureContext(useOptionalAppStateSetter(), "AppStateSetter");

/** @returns アプリ状態と保存内容を反映する操作 */
export const useAppStateActions = () => {
  const appState = useAppState();
  const setAppState = useAppStateSetter();

  const updateEnrollment = (enrollment: EnrollmentData) => {
    setAppState((prev) => (prev ? { ...prev, enrollment } : prev));
  };

  /**
   * @param requirements プロフィールに選択を保存した卒業要件
   * @param updatedAt 保存時に確定した更新日時
   */
  const selectRequirements = (requirements: GraduationRequirements, updatedAt: string) => {
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            requirements:
              prev.requirements?.id === requirements.id ? prev.requirements : requirements,
            profile: { ...prev.profile, selectedRequirementsId: requirements.id, updatedAt },
          }
        : prev,
    );
  };

  const replaceAppState = (state: AppState) => {
    setAppState(state);
  };

  return {
    appState,
    setAppState,
    replaceAppState,
    updateEnrollment,
    selectRequirements,
  };
};
