import React from 'react';
import { launchSplash } from './controller';

/**
 * Rendered beside a full-screen placeholder (a loader instead of the first screen):
 * the launch animation keeps waiting while it is mounted. Does nothing once the splash is gone.
 */
export function SplashHold(): null {
  React.useLayoutEffect(() => launchSplash.hold(), []);
  return null;
}

const covering = () => launchSplash.getSnapshot().phase !== 'done';

/** True while the launch animation covers the app, including its fade-out. */
export function useLaunchSplashVisible(): boolean {
  return React.useSyncExternalStore(launchSplash.subscribe, covering);
}

/**
 * Renders its children only after the launch animation is gone. For native windows (Modal) that would
 * otherwise open above it: in the PWA the overlay covers dialogs, so they show up once it fades.
 */
export function AfterLaunch({ children }: { children: React.ReactNode }) {
  return useLaunchSplashVisible() ? null : <>{children}</>;
}
