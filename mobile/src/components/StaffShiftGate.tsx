import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigation, useRoute } from '@react-navigation/native';
import { SafeAreaView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { AppHeader } from '@/components/AppHeader';
import { BrandLogo } from '@/components/BrandLogo';
import { Button, Card, Loading } from '@/components/ui';
import { SplashHold } from '@/features/splash/SplashHold';
import { ShiftCard } from '@/components/ShiftCard';
import { ShiftRequiredScreen } from '@/components/ShiftRequiredScreen';
import { ShiftSummarySheet } from '@/components/ShiftSummarySheet';
import { WorkspaceSwitcher } from '@/components/WorkspaceSwitcher';
import { api, apiError } from '@/lib/api';
import { unregisterPushDevice } from '@/services/push';
import { disconnectSocket, useSocketEvent } from '@/services/socket';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { colors, spacing } from '@/theme';
import type { WaiterShift } from '@/types';
import { shiftRequestKey, useShiftStartRequest } from '@/services/api/shift-request';
import { startWorkShift } from '@/services/api/startWorkShift';
import { usePermissions } from '@/hooks/usePermissions';

const key = ['staff', 'work-shift'];
/** PWA WorkShiftActions: what the settings card shows and does for the own work shift. */
const StaffShiftContext = React.createContext<{
  startedAt?: string;
  request?: 'pending' | 'rejected';
  busy: boolean;
  loading: boolean;
  error: unknown;
  retry: () => void;
  act: () => void;
  end: () => void;
} | null>(null);

/** Port of PWA WorkShiftGate: staff outside the terminal start their work shift before working. */
export function StaffShiftGate({ children }: React.PropsWithChildren) {
  const user = useAuth((state) => state.user);
  const workspace = useAuth((state) => state.workspace);
  const adminWorkspace = workspace === 'admin';
  const navigation = useNavigation<{ setParams: (params: object) => void }>();
  const params = useRoute().params as { section?: string; view?: string } | undefined;
  const [summary, setSummary] = React.useState<WaiterShift | null>(null);
  const [starting, setStarting] = React.useState(false);
  const { canEditSection, canAction } = usePermissions();
  const mayManage = adminWorkspace && canEditSection('staff') && canAction('closeShift');
  const profileOpen = adminWorkspace && params?.section === 'profile';
  const shiftsOpen = mayManage && params?.section === 'staff' && params?.view === 'shifts';
  const submitting = React.useRef(false);
  const screenStart = React.useRef(false);
  const enabled = !!user && user.role !== 'OWNER' && user.permissions?.workShiftRequired !== false;
  const queryKey = [...key, user?.id];
  const client = useQueryClient();
  const toast = useNotifications((state) => state.push);
  const query = useQuery({
    queryKey, enabled, retry: false, staleTime: 15_000, refetchInterval: 30_000,
    queryFn: async ({ signal }) => (await api.get<WaiterShift | null>('/staff/shifts/current', { signal })).data || null,
  });
  const ownsShift = () => {
    const auth = useAuth.getState();
    return auth.user?.id === user?.id && auth.workspace === workspace;
  };
  const request = useShiftStartRequest(enabled && query.isSuccess && !query.data);
  const mutate = useMutation({
    mutationFn: async (action: 'start' | 'end') => action === 'start' ? startWorkShift<WaiterShift>('/staff/shifts/start?awaitApproval=true')
      : (await api.post<WaiterShift | null>('/staff/shifts/end')).data || null,
    onSuccess: async (shift, action) => {
      if (!ownsShift()) return;
      await client.cancelQueries({ queryKey, exact: true });
      if (!ownsShift()) return;
      if (action === 'end') {
        setSummary(shift);
        client.setQueryData(queryKey, null);
      } else if (shift) client.setQueryData(queryKey, shift);
      else await Promise.all([client.invalidateQueries({ queryKey: shiftRequestKey }), client.invalidateQueries({ queryKey })]);
      void client.invalidateQueries({ queryKey: ['admin', 'staff'] });
      void client.invalidateQueries({ queryKey: ['admin', 'finance'] });
    },
    onError: (error, action) => {
      if (!ownsShift()) return;
      // ShiftRequiredScreen reports its own start failure (PWA start.onError only refreshes).
      if (action === 'end' || !screenStart.current) toast({ message: apiError(error), type: 'error', at: new Date().toISOString() });
      void client.invalidateQueries({ queryKey });
    },
    onSettled: () => { submitting.current = false; screenStart.current = false; },
  });
  const changeShift = (action: 'start' | 'end') => {
    if (submitting.current) return;
    submitting.current = true;
    mutate.mutate(action);
  };
  const refresh = () => { if (enabled) void client.invalidateQueries({ queryKey: key }); };
  useSocketEvent('waiter:shift_started', refresh, [client, enabled]);
  useSocketEvent('waiter:shift_ended', refresh, [client, enabled]);

  if (!enabled) return <>{children}</>;
  const shift = query.data?.endedAt ? null : query.data;
  const ending = mutate.isPending && mutate.variables === 'end';
  // Keep the workspace mounted while the end request and its summary are on screen.
  if (!starting && (shift || ending || summary || profileOpen || shiftsOpen)) return (
    <StaffShiftContext.Provider value={{
      startedAt: shift?.startedAt ?? summary?.startedAt,
      request: shift ? undefined : request.data?.status,
      busy: mutate.isPending || !!summary,
      loading: query.isPending,
      error: query.data === undefined ? query.error : null,
      retry: () => void query.refetch(),
      act: () => changeShift(shift ? 'end' : 'start'),
      end: () => changeShift('end'),
    }}>
      {children}
      <ShiftSummarySheet shift={summary} visible={!!summary} onClose={() => setSummary(null)} />
    </StaffShiftContext.Provider>
  );

  const logout = () => {
    void unregisterPushDevice();
    disconnectSocket();
    useAuth.getState().logout();
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.white }} edges={['top', 'bottom']}>
      <AppHeader left={<BrandLogo />} right={<View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm }}>
        {adminWorkspace && !starting ? <Button title="Личный кабинет" size="md" variant="secondary"
          onPress={() => navigation.setParams({ section: 'profile', view: undefined })} /> : null}
        {mayManage && !starting ? <Button title="Смены" size="md" variant="secondary"
          onPress={() => navigation.setParams({ section: 'staff', view: 'shifts' })} /> : null}
        <Button title="Выйти" size="md" variant="secondary" onPress={logout} />
      </View>} />
      <View style={{ flex: 1, minHeight: 420 }}>
        {starting || (!query.isPending && !query.isError) ? (
          <ShiftRequiredScreen onBusyChange={setStarting} request={request.data?.status}
            startShift={() => new Promise<object | null>((resolve, reject) => {
              if (submitting.current) { resolve(null); return; }
              submitting.current = true;
              screenStart.current = true;
              mutate.mutate('start', { onSuccess: (started) => resolve(started), onError: reject });
            })}
            idleSubtitle="Начните смену, чтобы приступить к работе." />
        ) : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.lg }}>
          {query.isPending ? <><SplashHold /><Loading /></> : <>
            <Text accessibilityRole="alert" style={{ textAlign: 'center' }}>{apiError(query.error)}</Text>
            <Button title="Повторить" size="md" variant="secondary" onPress={() => void query.refetch()} />
          </>}
        </View>}
      </View>
      {!starting ? <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.md }}><WorkspaceSwitcher /></View> : null}
    </SafeAreaView>
  );
}

/** PWA WorkShiftSettingsCard: own work shift in the profile and production settings. */
export function StaffShiftCard() {
  const shift = React.useContext(StaffShiftContext);
  if (!shift) return null;
  if (shift.loading) return <Card style={{ padding: 20 }}><Loading /></Card>;
  if (shift.error) return <Card style={{ padding: 20, gap: spacing.md }}>
    <Text accessibilityRole="alert" style={{ fontSize: 14, color: colors.danger }} translate>{apiError(shift.error)}</Text>
    <Button title="Повторить" size="md" variant="secondary" onPress={shift.retry} />
  </Card>;
  if (shift.request === 'pending') return <Card style={{ padding: 20 }}>
    <Text accessibilityRole="text" accessibilityLiveRegion="polite" translate>Ожидается подтверждение начала смены</Text>
  </Card>;
  return <ShiftCard startedAt={shift.startedAt} busy={shift.busy} onAction={shift.act} showElapsed />;
}
