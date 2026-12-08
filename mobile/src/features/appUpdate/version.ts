import Constants from 'expo-constants';

/** Версия этой сборки — `version` из app.json (её же видно в App Store и Google Play). */
export const currentAppVersion = Constants.expoConfig?.version ?? '0';
export const androidPackage = Constants.expoConfig?.android?.package ?? 'edu.pos';

/** 2.0.10 > 2.0.9; недостающие части считаются нулями (2.1 == 2.1.0). Нечисловые части — нули. */
export function compareVersions(left: string, right: string) {
  const parse = (value: string) => value.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const a = parse(left);
  const b = parse(right);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff) return Math.sign(diff);
  }
  return 0;
}

export type AppRelease = {
  latestVersion: string | null;
  minVersion: string | null;
  storeUrl: string;
  notes: string | null;
};

export type UpdateState = { kind: 'none' } | { kind: 'optional' | 'required'; release: AppRelease; version: string };

export function updateState(release: AppRelease | null, current = currentAppVersion): UpdateState {
  if (!release) return { kind: 'none' };
  if (release.minVersion && compareVersions(current, release.minVersion) < 0) {
    return { kind: 'required', release, version: release.latestVersion && compareVersions(release.latestVersion, release.minVersion) > 0
      ? release.latestVersion : release.minVersion };
  }
  if (release.latestVersion && compareVersions(current, release.latestVersion) < 0) {
    return { kind: 'optional', release, version: release.latestVersion };
  }
  return { kind: 'none' };
}
