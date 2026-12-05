import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import type { OnboardingStepId, StepOutcome } from '@/features/onboarding/model';

const key = 'edu-pos-permission-onboarding';

type SavedOnboarding = { completedAt: string; outcomes: Partial<Record<OnboardingStepId, StepOutcome>> };
type State = {
  /** When this device went through (or skipped) the permission screens; null until then. */
  completedAt: string | null;
  /** What the user did on each step. The permissions themselves are always read from the system. */
  outcomes: Partial<Record<OnboardingStepId, StepOutcome>>;
  hydrated: boolean;
  complete: (outcomes: Partial<Record<OnboardingStepId, StepOutcome>>) => void;
};

export const usePermissionOnboarding = create<State>((set) => ({
  completedAt: null,
  outcomes: {},
  hydrated: false,
  complete: (outcomes) => {
    const record: SavedOnboarding = { completedAt: new Date().toISOString(), outcomes };
    set(record);
    void AsyncStorage.setItem(key, JSON.stringify(record)).catch(() => undefined);
  },
}));

void AsyncStorage.getItem(key).then((saved) => {
  const record = saved ? JSON.parse(saved) as Partial<SavedOnboarding> : null;
  usePermissionOnboarding.setState({
    ...(record && typeof record.completedAt === 'string'
      ? { completedAt: record.completedAt, outcomes: record.outcomes ?? {} }
      : {}),
    hydrated: true,
  });
}).catch(() => usePermissionOnboarding.setState({ hydrated: true }));
