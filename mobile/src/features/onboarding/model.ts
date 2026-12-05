/**
 * First-run permission onboarding: three steps, what each one asks for and how a step reacts to
 * the real permission state. Free of React Native so the rules can be tested on their own.
 */

export type OnboardingStepId = 'notifications' | 'microphone' | 'battery';
export const ONBOARDING_STEPS: readonly OnboardingStepId[] = ['notifications', 'microphone', 'battery'];

/**
 * The real state of a permission, read from the system.
 * - `undetermined`: never asked yet.
 * - `denied`: refused, but the system dialog can still be shown again.
 * - `blocked`: refused and the system will not show its dialog again: only the settings can change it.
 * - `unavailable`: this build cannot read the setting (for example without the native module).
 * - `unsupported`: the platform has no such setting.
 */
export type PermissionState = 'granted' | 'undetermined' | 'denied' | 'blocked' | 'unavailable' | 'unsupported' | 'error';

/** What the user did on a step. Stored apart from the permission itself, which only the system knows. */
export type StepOutcome = 'granted' | 'skipped' | 'already' | 'unsupported';

/** The shape `expo-notifications` and `expo-audio` both return. */
export type ExpoPermissionResponse = { status: string; granted: boolean; canAskAgain: boolean };

export function fromExpoPermission(response: ExpoPermissionResponse): PermissionState {
  if (response.granted || response.status === 'granted') return 'granted';
  if (response.status === 'undetermined') return 'undetermined';
  return response.canAskAgain ? 'denied' : 'blocked';
}

/** The battery step can only be read through the app's own native module. */
export function fromBatteryReading(ignoring: boolean | null | undefined, hasModule: boolean): PermissionState {
  if (!hasModule) return 'unavailable';
  if (ignoring === true) return 'granted';
  if (ignoring === false) return 'denied';
  return 'unavailable';
}

/** Steps whose setting is already in place, or does not exist here, need no screen. */
export function stepNeedsScreen(state: PermissionState | undefined): boolean {
  return state !== 'granted' && state !== 'unsupported';
}

/** The first step at or after `from` that still has something to do, or -1 when none is left. */
export function nextStepIndex(states: Partial<Record<OnboardingStepId, PermissionState>>, from: number): number {
  for (let index = Math.max(0, from); index < ONBOARDING_STEPS.length; index += 1) {
    if (stepNeedsScreen(states[ONBOARDING_STEPS[index]])) return index;
  }
  return -1;
}

/**
 * What the main button does in the current state:
 * - `request` shows the system permission dialog;
 * - `settings` opens the system settings, because the dialog can no longer be shown or the step is a setting;
 * - `continue` moves on (the setting is already in place).
 */
export type PrimaryAction = 'request' | 'settings' | 'continue';

export function primaryAction(step: OnboardingStepId, state: PermissionState | undefined): PrimaryAction {
  if (state === 'granted' || state === 'unsupported') return 'continue';
  if (step === 'battery') return 'settings';
  return state === 'blocked' ? 'settings' : 'request';
}

export function outcomeFor(state: PermissionState | undefined, asked: boolean): StepOutcome {
  if (state === 'unsupported') return 'unsupported';
  if (state === 'granted') return asked ? 'granted' : 'already';
  return 'skipped';
}

/** The note under the text after an attempt, or null while there is nothing to report. */
export function stepHint(step: OnboardingStepId, state: PermissionState | undefined, attempted: boolean): string | null {
  if (state === 'error') return 'Не удалось запросить доступ. Попробуйте ещё раз.';
  if (step === 'battery') {
    if (state === 'unavailable') return attempted ? 'Проверьте настройку вручную: для EDU POS выберите «Без ограничений».' : null;
    return attempted && state === 'denied' ? 'Ограничение фоновой работы не снято. Для EDU POS выберите «Без ограничений».' : null;
  }
  if (state === 'blocked') {
    return step === 'notifications'
      ? 'Уведомления запрещены. Включите их в настройках телефона.'
      : 'Доступ к микрофону запрещён. Разрешите его в настройках телефона.';
  }
  if (attempted && state === 'denied') return 'Доступ не предоставлен. Можно попробовать ещё раз.';
  return null;
}
