import React from 'react';
import ReactDOM from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/lib/queryClient';
import { App } from './App';
import { EditorNavigationGuard } from '@/components/EditorNavigationGuard';
import { installAudioUnlock } from '@/lib/audio';
import { watchRecordTables } from '@/lib/recordTables';
import { APP_RELOAD_PARAM } from '@/lib/app-update';
import { backLayersMoved, installBackLayers } from '@/lib/back-layers';
import { watchKeyboard } from '@/lib/keyboard-inset';
import { RouteErrorScreen, SplashReadiness, StartupErrorBoundary } from '@/features/splash/SplashGate';
import './index.css';
import './theme.css';
import './features/waiter/pos/pos.css';
import './features/admin/components/workspace-tool.css';

installAudioUnlock();
watchRecordTables();

const loadedUrl = new URL(window.location.href);
if (loadedUrl.searchParams.has(APP_RELOAD_PARAM)) {
  loadedUrl.searchParams.delete(APP_RELOAD_PARAM);
  window.history.replaceState(window.history.state, '', loadedUrl);
}

// Точная высота вьюпорта на мобильных. Обновляется при ресайзе и
// показе клавиатуры, чтобы нижняя навигация не «уезжала» вниз.
// Ориентацией управляет система — мы просто слушаем resize.
function setAppHeight() {
  document.documentElement.style.setProperty('--app-height', `${window.innerHeight}px`);
}
setAppHeight();
window.addEventListener('resize', setAppHeight);
window.visualViewport?.addEventListener('resize', setAppHeight);
watchKeyboard();
// Скролл живёт во внутренних контейнерах; на компьютере (без экранной клавиатуры)
// сама страница не должна сдвигаться, иначе под приложением появляется пустая полоса.
const finePointer = window.matchMedia('(pointer: fine)');
window.addEventListener('scroll', () => {
  if (finePointer.matches && (window.scrollX || window.scrollY)) window.scrollTo(0, 0);
}, { passive: true });

installBackLayers();
const router = createBrowserRouter([{
  path: '*',
  element: <><App /><EditorNavigationGuard /><SplashReadiness /></>,
  errorElement: <RouteErrorScreen />,
}]);
router.subscribe(backLayersMoved);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <StartupErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StartupErrorBoundary>
  </React.StrictMode>,
);
