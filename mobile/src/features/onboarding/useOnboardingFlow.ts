import React from 'react';
import { AppState, BackHandler } from 'react-native';
import {
  ONBOARDING_STEPS,
  nextStepIndex,
  outcomeFor,
  primaryAction,
  stepHint,
  type OnboardingStepId,
  type PermissionState,
  type StepOutcome,
} from './model';
import { openPermissionSettings, readPermission, requestPermission } from './permissions';

type States = Partial<Record<OnboardingStepId, PermissionState>>;
type Outcomes = Partial<Record<OnboardingStepId, StepOutcome>>;

/**
 * After a return from the system settings the setting is read again at these delays (ms) until it reads as
 * granted. Some phones apply the battery exemption a moment after the settings screen closes, and the app can
 * resume before that: a single read right away kept the step showing optimization as still on.
 */
export const RESUME_READ_DELAYS = [0, 350, 900, 1800, 3500] as const;

async function readAll(): Promise<States> {
  const entries = await Promise.all(ONBOARDING_STEPS.map(async (step) => [step, await readPermission(step)] as const));
  return Object.fromEntries(entries);
}

/**
 * Drives the three permission steps. Moves on only after a user action or a confirmed result: a granted
 * dialog, or a setting that reads as changed once the app is back from the system settings.
 */
export function useOnboardingFlow(onFinish: (outcomes: Outcomes) => void) {
  const [states, setStates] = React.useState<States>({});
  const [index, setIndex] = React.useState<number | null>(null);
  const [direction, setDirection] = React.useState<1 | -1>(1);
  const [busy, setBusy] = React.useState(false);
  const [attempted, setAttempted] = React.useState<Partial<Record<OnboardingStepId, boolean>>>({});
  const indexRef = React.useRef<number | null>(null);
  const history = React.useRef<number[]>([]);
  const lock = React.useRef(false);
  const asked = React.useRef<Partial<Record<OnboardingStepId, boolean>>>({});
  const outcomes = React.useRef<Outcomes>({});
  const finished = React.useRef(false);
  const finish = React.useRef(onFinish);
  finish.current = onFinish;

  const show = React.useCallback((next: number, dir: 1 | -1) => {
    indexRef.current = next;
    setDirection(dir);
    setIndex(next);
  }, []);

  const complete = React.useCallback((all: States) => {
    if (finished.current) return;
    finished.current = true;
    for (const step of ONBOARDING_STEPS) outcomes.current[step] ??= outcomeFor(all[step], !!asked.current[step]);
    finish.current({ ...outcomes.current });
  }, []);

  /** Leaves step `from`: records what happened there and shows the next step that still needs the user. */
  const leave = React.useCallback(async (from: number) => {
    const all = await readAll();
    if (indexRef.current !== from || finished.current) return;
    setStates(all);
    const step = ONBOARDING_STEPS[from];
    outcomes.current[step] = outcomeFor(all[step], !!asked.current[step]);
    const next = nextStepIndex(all, from + 1);
    if (next < 0) { complete(all); return; }
    history.current.push(from);
    show(next, 1);
  }, [complete, show]);

  // Start on the first step that is not settled yet. With everything in place, there is nothing to show.
  React.useEffect(() => {
    let cancelled = false;
    void readAll().then((all) => {
      if (cancelled) return;
      setStates(all);
      const first = nextStepIndex(all, 0);
      if (first < 0) complete(all);
      else show(first, 1);
    });
    return () => { cancelled = true; };
  }, [complete, show]);

  // Back from the system settings (or any other app): read the real state again, a few times.
  const resumeReads = React.useRef(0);
  React.useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const subscription = AppState.addEventListener('change', (next) => {
      const current = indexRef.current;
      // A system dialog in flight also pauses the app; its own result is handled by the request.
      if (next !== 'active' || current === null || lock.current || finished.current) return;
      const step = ONBOARDING_STEPS[current];
      const round = ++resumeReads.current;
      timers.splice(0).forEach(clearTimeout);
      let settled = false;
      const read = () => void readPermission(step).then((state) => {
        if (settled || round !== resumeReads.current || indexRef.current !== current || finished.current) return;
        if (state === 'granted') {
          settled = true;
          timers.splice(0).forEach(clearTimeout);
          setStates((previous) => ({ ...previous, [step]: state }));
          void leave(current);
          return;
        }
        // Each read shows the state as it is now; the first one that reads as granted moves on.
        setStates((previous) => previous[step] === state ? previous : { ...previous, [step]: state });
      });
      for (const delay of RESUME_READ_DELAYS) timers.push(setTimeout(read, delay));
    });
    return () => { subscription.remove(); timers.forEach(clearTimeout); };
  }, [leave]);

  // Android back returns to the previous step, or leaves the app from the first one.
  React.useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (lock.current) return true;
      const previous = history.current.pop();
      if (previous === undefined) return false;
      show(previous, -1);
      return true;
    });
    return () => subscription.remove();
  }, [show]);

  const run = React.useCallback(async (task: () => Promise<void>) => {
    if (lock.current || finished.current) return;
    lock.current = true;
    setBusy(true);
    try { await task(); } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);

  const step = index === null ? null : ONBOARDING_STEPS[index];
  const state = step ? states[step] : undefined;
  const action = step ? primaryAction(step, state) : 'continue';

  const onPrimary = React.useCallback(() => run(async () => {
    const current = indexRef.current;
    if (current === null) return;
    const id = ONBOARDING_STEPS[current];
    const kind = primaryAction(id, states[id]);
    if (kind === 'continue') { await leave(current); return; }
    asked.current[id] = true;
    setAttempted((previous) => ({ ...previous, [id]: true }));
    if (kind === 'request' && id !== 'battery') {
      const result = await requestPermission(id);
      if (indexRef.current !== current) return;
      setStates((previous) => ({ ...previous, [id]: result }));
      if (result === 'granted') await leave(current);
      return;
    }
    // The result is read when the app comes back to the foreground.
    const opened = await openPermissionSettings(id);
    if (!opened) setStates((previous) => ({ ...previous, [id]: 'error' }));
  }), [leave, run, states]);

  const onLater = React.useCallback(() => run(async () => {
    const current = indexRef.current;
    if (current !== null) await leave(current);
  }), [leave, run]);

  return {
    index,
    step,
    direction,
    busy,
    /** The main button reads «Открыть настройки» once only the settings can change the permission. */
    opensSettings: action === 'settings',
    hint: step ? stepHint(step, state, !!attempted[step]) : null,
    onPrimary,
    onLater,
  };
}
