import { Component, useEffect, useLayoutEffect, type ErrorInfo, type ReactNode } from 'react';
import { useLocation, useRouteError } from 'react-router-dom';
import { holdSplash, startSplash, watchFirstScreen } from './splash';

/** Rendered beside a full-screen placeholder: the first screen is not ready while it is on screen. */
export function SplashHold(): null {
  useLayoutEffect(() => holdSplash(), []);
  return null;
}

/**
 * Inside the router, beside the app. Each routed screen that commits without a placeholder ends the splash,
 * so login, a workspace or an error/offline screen all count; data the screen loads later does not.
 */
export function SplashReadiness(): null {
  const { key } = useLocation();
  useEffect(() => watchFirstScreen(), [key]);
  return null;
}

/** The router's error element: a crash while rendering a screen. */
export function RouteErrorScreen() {
  return <AppErrorScreen error={useRouteError()} />;
}

/** The same screen for a crash above the router. */
export class StartupErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error('Unknown error') };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('EDU POS crashed while rendering', error, info.componentStack);
  }

  render() {
    return this.state.error ? <AppErrorScreen error={this.state.error} /> : this.props.children;
  }
}

/**
 * The app's error screen. During launch it is committed first and only then the splash is told to go (fail()),
 * so the splash never uncovers an empty page.
 */
function AppErrorScreen({ error }: { error: unknown }) {
  useEffect(() => startSplash().fail(), []);
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return (
    <main role="alert" className="flex h-full min-h-screen flex-col items-center justify-center gap-3 bg-white px-6 text-center">
      <h1 className="text-xl font-semibold text-text-primary">Не удалось открыть EDU POS</h1>
      <p className="max-w-sm text-text-secondary">Произошла ошибка. Перезагрузите приложение.</p>
      {message ? <p className="max-w-sm break-words text-xs text-text-muted">{message}</p> : null}
      <button type="button" className="btn-primary btn-md mt-2" onClick={() => window.location.reload()}>Перезагрузить</button>
    </main>
  );
}
