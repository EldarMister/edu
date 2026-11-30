import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/ui';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useAuth } from '@/store/auth';
import { colors, fontSize, spacing } from '@/theme';

type WorkShift = { id: string; startedAt: string; endedAt: string | null; autoCloseAt?: string | null };
const workShiftKey = ['staff', 'work-shift'] as const;
const bishkekTime = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Bishkek', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const time = (value: string) => bishkekTime.format(new Date(value));

/** Port of PWA WorkShiftBanner: own work time is independent of cash register shifts. */
export function WorkShiftBanner() {
  const t = useT();
  const { width } = useWindowDimensions();
  const user = useAuth((state) => state.user);
  const enabled = !!user && user.role !== 'OWNER' && user.permissions?.workShiftRequired !== false;
  const queryKey = [...workShiftKey, user?.id];
  const qc = useQueryClient();
  const [confirmEnd, setConfirmEnd] = React.useState(false);
  // Same cache entry as StaffShiftGate, so the gate and the banner agree about the open shift.
  const query = useQuery({
    queryKey, enabled, retry: false, staleTime: 15_000, refetchInterval: 30_000,
    queryFn: async ({ signal }) => (await api.get<WorkShift | null>('/staff/shifts/current', { signal })).data || null,
  });
  const change = useMutation({
    mutationFn: () => api.post<WorkShift>('/staff/shifts/end'),
    onSuccess: async () => {
      setConfirmEnd(false);
      qc.setQueryData(queryKey, null);
      await Promise.all([qc.invalidateQueries({ queryKey: ['admin', 'staff'] }), qc.invalidateQueries({ queryKey: ['admin', 'finance'] })]);
    },
    onError: () => void qc.invalidateQueries({ queryKey: workShiftKey }),
  });
  const current = query.data;
  if (!enabled || !current || current.endedAt) return null;
  return <>
    <View style={styles.banner}>
      <View style={styles.text}>
        <Text style={styles.title}>{t('Рабочая смена с')} {time(current.startedAt)}</Text>
        <Text style={styles.muted} translate>Время учитывается для табеля и расчёта зарплаты.</Text>
        {current.autoCloseAt ? <Text style={styles.muted}>{t('Автозавершение через 20 часов после начала:')} {time(current.autoCloseAt)}.</Text> : null}
      </View>
      <Button title="Завершить рабочую смену" size="md" disabled={change.isPending}
        onPress={() => { change.reset(); setConfirmEnd(true); }} />
    </View>
    {confirmEnd ? <BottomSheet visible title="Завершить рабочую смену?" presentation={width >= 768 ? 'dialog' : 'bottom'}
      dismissible={!change.isPending} onClose={() => setConfirmEnd(false)}
      footer={<View style={styles.footer}>
        <Button title="Завершить смену" size="md" loading={change.isPending} onPress={() => change.mutate()} />
      </View>}>
      <View style={styles.dialog}>
        <Text style={styles.body}>{t('Рабочее время с')} {time(current.startedAt)} {t('будет сохранено в табеле. При следующем выходе на работу начните новую смену.')}</Text>
        {change.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(change.error)}</Text> : null}
      </View>
    </BottomSheet> : null}
  </>;
}

const styles = StyleSheet.create({
  banner: {
    flexShrink: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.card,
  },
  text: { flexShrink: 1, minWidth: 0 },
  title: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  muted: { fontSize: fontSize.xs, color: colors.textMuted },
  footer: { flexDirection: 'row', justifyContent: 'flex-end' },
  dialog: { gap: spacing.md },
  body: { fontSize: fontSize.base, color: colors.textPrimary },
  error: { fontSize: fontSize.sm, color: colors.danger },
});
