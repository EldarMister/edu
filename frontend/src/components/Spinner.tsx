import { SplashHold } from '@/features/splash/SplashGate';

export function Spinner({ className = '' }: { className?: string }) {
  return (
    <div
      className={`inline-block h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
      aria-label="Загрузка"
    />
  );
}

/** A whole screen still loading: the loading state the launch animation uncovers when the app is slow. */
export function FullScreenLoader() {
  return (
    <div className="flex h-full min-h-[60vh] items-center justify-center text-primary">
      <SplashHold />
      <Spinner className="h-8 w-8" />
    </div>
  );
}
