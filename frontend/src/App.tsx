import { useEffect, useLayoutEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@/store/auth';
import { useTheme } from '@/store/theme';
import { useTerminalLock } from '@/store/terminalLock';
import { api } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import type { AuthUser } from '@/types';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { homeForUser, PRINT_STATION_PATH, workspaceForPath } from '@/lib/workspaces';
import { useWideTerminal } from '@/lib/terminal-layout';
import { getSocket } from '@/lib/socket';
import { useNativePushAppBridge } from '@/lib/push';
import { Toaster } from '@/components/Toaster';
import { TooltipLayer } from '@/components/TooltipLayer';
import { AudioUnlockButton } from '@/components/AudioUnlockButton';
import { UpdateModal } from '@/components/UpdateModal';
import { DomainMoveBanner } from '@/components/DomainMoveBanner';
import { PttOverlay } from '@/features/ptt/PttOverlay';
import { useRadioVisibility } from '@/features/ptt/radioVisibility';
import { LoginPage } from '@/features/auth/LoginPage';
import { WaiterApp } from '@/features/waiter/WaiterApp';
import { KitchenApp } from '@/features/kitchen/KitchenApp';
import { BarApp } from '@/features/bar/BarApp';
import { WarehouseStaffApp } from '@/features/admin/pages/warehouse/WarehouseStaffApp';
import { AdminApp } from '@/features/admin/AdminApp';
import { OnlineMenuApp } from '@/features/qr/OnlineMenuApp';
import { QrMenuApp } from '@/features/qr/QrMenuApp';
import { QueueApp } from '@/features/queue/QueueApp';
import { PlatformApp } from '@/features/platform/PlatformApp';
import { HallPreviewScreen } from '@/features/admin/hall-preview/HallPreviewScreen';
import { PrintStationApp } from '@/features/print-station/PrintStationApp';
import { HALL_PREVIEW_PATH } from '@/features/admin/hall-preview/protocol';
import { WorkShiftGate } from '@/features/settings/WorkShiftBanner';
import { setThemeColor } from '@/features/splash/splash';

export function App() {
  const user = useAuth((s) => s.user);
  const accessToken = useAuth((s) => s.accessToken);
  const updateUser = useAuth((s) => s.updateUser);
  const location = useLocation();
  useNativePushAppBridge(user?.id, !!accessToken);
  const theme = useTheme((state) => state.theme);
  const home = user ? homeForUser(user) : '/login';
  const publicPage = /^\/(menu|m|queue|q)(\/|$)/.test(location.pathname);
  const waiterButtonVisible = useRadioVisibility((s) => s.waiterButtonVisible);
  const onWaiter = location.pathname.startsWith('/waiter');
  // The floor editor's phone preview frame: only the waiter screen, no app-wide overlays.
  const hallPreview = location.pathname === HALL_PREVIEW_PATH;
  // The print station on the till's computer loads a new version by itself: nobody is there to press «Обновить».
  const printStation = location.pathname.startsWith(PRINT_STATION_PATH);
  // After signing in there the employee comes back to the station, not to their own workspace.
  const afterLogin = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname === PRINT_STATION_PATH
    ? PRINT_STATION_PATH : home;
  const showPtt =
    !!user &&
    ['/waiter', '/kitchen', '/bar', '/admin', '/owner', '/warehouse'].some((prefix) =>
      location.pathname.startsWith(prefix),
    );

  // The cash desk on a tablet or a desktop, and the admin sections it opens, have a theme of their own, kept on the
  // device: black unless it was switched to light (features/waiter/pos/pos.css).
  const wideTerminal = useWideTerminal();
  const pos = !!user && ((onWaiter && wideTerminal) || location.pathname.startsWith('/office'));
  const posLight = useTerminalLock((s) => s.lightTheme);

  useLayoutEffect(() => {
    const dark = (pos ? !posLight : theme === 'dark') && !publicPage;
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    if (pos) root.dataset.pos = '';
    else delete root.dataset.pos;
    setThemeColor(pos ? (posLight ? '#d3d8df' : '#000000') : dark ? '#101010' : '#005BFF');
  }, [theme, publicPage, pos, posLight]);

  // Обновляем должность и права также в открытой сессии, когда владелец меняет доступ.
  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;
    const userId = useAuth.getState().user?.id;
    let pending = false;
    const refreshUser = () => {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      void api.get<AuthUser>('/auth/me')
      .then(({ data }) => {
        const session = useAuth.getState();
        if (cancelled || session.user?.id !== userId) return;
        if (data?.id === userId) {
          const previous = session.user;
          const accessChanged = previous?.role !== data.role || previous?.positionId !== data.positionId
            || previous?.prepStation !== data.prepStation
            || JSON.stringify(previous?.permissions) !== JSON.stringify(data.permissions);
          updateUser(data);
          if (accessChanged) {
            getSocket().disconnect().connect();
            void queryClient.resetQueries();
          }
        }
        else if (session.accessToken === accessToken) session.logout();
      })
      .catch(() => {})
      .finally(() => { pending = false; });
    };
    refreshUser();
    const timer = window.setInterval(refreshUser, 30_000);
    window.addEventListener('focus', refreshUser);
    document.addEventListener('visibilitychange', refreshUser);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshUser);
      document.removeEventListener('visibilitychange', refreshUser);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  return (
    <>
      {showPtt && <AudioUnlockButton />}
      <Routes key={workspaceForPath(location.pathname, user)}>
        {/* Публичное QR-меню стола (EDU MENU) — без авторизации. */}
        <Route path="/menu/:tableToken" element={<QrMenuApp />} />
        {/* Публичное онлайн-меню заведения — ссылка для соцсетей, только просмотр. */}
        <Route path="/m/:slug" element={<OnlineMenuApp />} />

        {/* Публичное табло очереди заказов (монитор в зале) — без авторизации.
            /q/:code — короткая ссылка для ввода на ТВ. */}
        <Route path="/queue" element={<QueueApp />} />
        <Route path="/q/:code" element={<QueueApp />} />

        {/* Платформенная панель супер-админа — своя авторизация (вне ролей персонала). */}
        <Route path="/platform/*" element={<PlatformApp />} />
        <Route path={HALL_PREVIEW_PATH} element={<HallPreviewScreen />} />
        {/* Станция печати: окно на компьютере кассы, которое само печатает заявки официантов. */}
        <Route path={PRINT_STATION_PATH} element={<PrintStationApp />} />

        <Route
          path="/login"
          element={user ? <Navigate to={afterLogin} replace /> : <LoginPage />}
        />

        <Route
          path="/waiter/*"
          element={
            <ProtectedRoute workspace="terminal">
              <WaiterApp />
            </ProtectedRoute>
          }
        />

        <Route
          path="/kitchen/*"
          element={
            <ProtectedRoute workspace="kitchen">
              <WorkShiftGate><KitchenApp /></WorkShiftGate>
            </ProtectedRoute>
          }
        />

        <Route
          path="/bar/*"
          element={
            <ProtectedRoute workspace="bar">
              <WorkShiftGate><BarApp /></WorkShiftGate>
            </ProtectedRoute>
          }
        />

        <Route path="/warehouse/*" element={<ProtectedRoute workspace="warehouse"><WorkShiftGate><WarehouseStaffApp /></WorkShiftGate></ProtectedRoute>}/>

        {/* Этап 6 — администратор, Этап 7 — владелец (одна панель, нав зависит от роли) */}
        <Route
          path="/admin/*"
          element={
            <ProtectedRoute workspace="admin">
              <WorkShiftGate adminWorkspace><AdminApp /></WorkShiftGate>
            </ProtectedRoute>
          }
        />
        {/* Разделы админ-панели, открытые кассиру правами должности: из кассы, в её оформлении. */}
        <Route
          path="/office/*"
          element={
            <ProtectedRoute workspace="office">
              <AdminApp office />
            </ProtectedRoute>
          }
        />
        <Route
          path="/owner/*"
          element={
            <ProtectedRoute roles={['OWNER']} workspace="admin">
              <AdminApp />
            </ProtectedRoute>
          }
        />

        <Route path="/access-denied" element={home === '/access-denied' ? <div className="grid h-full place-content-center gap-4 p-6 text-center">
          <h1 className="text-xl font-semibold">Доступ не назначен</h1>
          <p>Владелец должен назначить должность с доступом к кассе или админ-панели.</p>
          <button className="btn-secondary btn-md" onClick={() => useAuth.getState().logout()}>Выйти</button>
        </div> : <Navigate to={home} replace />} />
        <Route
          path="*"
          element={<Navigate to={home} replace />}
        />
      </Routes>
      {showPtt && <PttOverlay waiterMode={onWaiter} buttonHidden={onWaiter && !waiterButtonVisible} />}
      {!hallPreview && <Toaster />}
      <TooltipLayer />
      {!hallPreview && !printStation && <UpdateModal />}
      {!hallPreview && !printStation && <DomainMoveBanner />}
    </>
  );
}
