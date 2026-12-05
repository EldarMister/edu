import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Select } from '@/components/Select';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Toggle } from '@/components/ui';
import { CashOperationForm, CashShiftForm } from '@/features/finance/CashShifts';
import { cashShiftKey, useCashHandover, useCashHandoverWrites } from '@/features/finance/api';
import { financeDay } from '@/features/finance/format';
import { usePermissions } from '@/hooks/usePermissions';
import { api, apiError } from '@/lib/api';
import { useCashCollectionAccounts } from '@/services/api/settings';
import { SettingsHint, SettingsRow, SettingsSection, settingsStyles } from '@/features/settings/SettingsLayout';
import { useAuth } from '@/store/auth';
import { colors, fontSize, spacing } from '@/theme';
import { money } from '@/utils/format';

type CashShift = { id: string; openingAmount: number; expectedAmount: number; collectionAccountName?: string | null };
type CashShiftState = { enabled: boolean; requireClosedOrders?: boolean; current: CashShift | null };
const endpoint = '/cash-shifts';

export function useCashShift(enabled = true) {
  const userId = useAuth((state) => state.user?.id);
  const workspace = useAuth((state) => state.workspace);
  return useQuery({
    queryKey: [...cashShiftKey, 'state', userId, workspace], enabled: enabled && !!userId, retry: false, refetchInterval: 15_000,
    queryFn: async () => (await api.get<CashShiftState>(endpoint)).data,
  });
}

/** PWA CashShiftSettings: «Кассовые смены» — кассовые смены, закрытие заказов и счёт для инкассации (владелец). */
export function CashShiftSettings({ collectionAccountId, onCollectionAccountChange, disabled = false }: {
  collectionAccountId?: string;
  onCollectionAccountChange?: (accountId: string) => void;
  disabled?: boolean;
}) {
  const query = useCashShift();
  const accounts = useCashCollectionAccounts(!!onCollectionAccountChange);
  const qc = useQueryClient();
  const change = useMutation({
    mutationFn: async (setting: Partial<Pick<CashShiftState, 'enabled' | 'requireClosedOrders'>>) =>
      (await api.patch(endpoint + '/setting', setting)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: cashShiftKey }),
  });
  if (isAxiosError(query.error) && query.error.response?.status === 404) return null;
  const safe = accounts.data?.find(({ isCollection }) => isCollection);
  const collectionOptions = [
    { value: '', label: safe ? `По умолчанию: ${safe.name}` : 'Сейф по умолчанию', translate: !safe },
    ...(accounts.data ?? []).map(({ id, name }) => ({ value: id, label: name, translate: false })),
  ];
  return <SettingsSection title="Кассовые смены">
    <SettingsRow label="Использовать кассовые смены" toggle
      hint="При включении для оплаты нужна открытая кассовая смена. Кассир считает наличные в начале и в конце смены. Сохраняется сразу.">
      <Toggle accessibilityLabel="Использовать кассовые смены" checked={query.data?.enabled ?? false}
        disabled={!query.data || change.isPending || disabled} onChange={(enabled) => change.mutate({ enabled })} />
    </SettingsRow>
    {query.data?.enabled ? <SettingsRow label="Требовать закрытия всех заказов перед закрытием кассовой смены" toggle>
      <Toggle accessibilityLabel="Требовать закрытия всех заказов" checked={query.data.requireClosedOrders ?? false}
        disabled={change.isPending || disabled} onChange={(requireClosedOrders) => change.mutate({ requireClosedOrders })} />
    </SettingsRow> : null}
    {onCollectionAccountChange ? <SettingsRow label="Счёт для инкассации"
      hint="На этот счёт поступают наличные при инкассации. Счёт фиксируется при открытии смены.">
      <Select title="Счёт для инкассации" value={collectionAccountId ?? ''} options={collectionOptions} style={settingsStyles.select}
        disabled={!accounts.isSuccess || change.isPending || disabled} onChange={onCollectionAccountChange} />
      {accounts.isError ? <SettingsHint tone="danger" alert>
        {'Не удалось загрузить счета.'} <Text accessibilityRole="button" style={styles.retryLink} onPress={() => void accounts.refetch()} translate>Повторить</Text>
      </SettingsHint> : null}
    </SettingsRow> : null}
    {change.error || query.error ? <SettingsHint tone="danger" alert>{apiError(change.error ?? query.error)}</SettingsHint> : null}
  </SettingsSection>;
}

/** Owner setting: waiters' cash reaches the register only after the handover is confirmed (Финансы → Сдача наличных). */
export function CashHandoverSetting({ disabled = false }: { disabled?: boolean }) {
  const today = financeDay();
  const report = useCashHandover(today, today, true);
  const { setEnabled } = useCashHandoverWrites();
  const enabled = report.data?.enabled ?? false;
  if (isAxiosError(report.error) && report.error.response?.status === 404) return null;
  return <SettingsSection title="Наличные официантов">
    <SettingsRow label="Принимать наличные от официантов вручную" toggle
      hint="При включённом режиме наличные по новым чекам официантов поступают в кассу после подтверждения сдачи в «Финансы → Сдача наличных». Сохраняется сразу.">
      <Toggle accessibilityLabel="Принимать наличные от официантов вручную" checked={enabled}
        disabled={!report.data?.canConfigure || setEnabled.isPending || disabled} onChange={(value) => setEnabled.mutate(value)} />
    </SettingsRow>
    {setEnabled.error || report.error ? <SettingsHint tone="danger" alert>{apiError(setEnabled.error ?? report.error)}</SettingsHint> : null}
  </SettingsSection>;
}

export type CashShiftEditor = 'open' | 'close' | 'operation';

/** PWA CashShiftBanner: promptOnEntry opens the opening form once; the terminal can drive the editor from its menu. */
export function CashShiftBanner({ promptOnEntry = false, editor: controlledEditor, setEditor: setControlledEditor,
  dismissed: controlledDismissed, onDismiss }: {
  promptOnEntry?: boolean;
  editor?: CashShiftEditor | null;
  setEditor?: (editor: CashShiftEditor | null) => void;
  /** Owner-held «Отмена» of the entry prompt, so it survives the banner moving between layouts. */
  dismissed?: boolean;
  onDismiss?: () => void;
} = {}) {
  const { canAction, canSection, canEditSection } = usePermissions();
  const workspace = useAuth((state) => state.workspace);
  const finance = workspace === 'admin' && canSection('finance');
  const allowed = finance || canAction('financeCashShifts');
  const canManage = finance ? canEditSection('finance') : canAction('financeCashShifts');
  const query = useCashShift(allowed);
  const [ownEditor, setOwnEditor] = useState<CashShiftEditor | null>(null);
  const [ownDismissed, setOwnDismissed] = useState(false);
  const dismissed = controlledDismissed ?? ownDismissed;
  const setDismissed = () => { setOwnDismissed(true); onDismiss?.(); };
  const editor = controlledEditor !== undefined ? controlledEditor : ownEditor;
  const setEditor = setControlledEditor ?? setOwnEditor;
  if (!allowed || !query.data?.enabled) return null;
  const current = query.data.current;
  const showOpening = canManage && !current && (editor === 'open' || (editor === null && promptOnEntry && !dismissed));
  const close = () => {
    setDismissed();
    setEditor(null);
  };
  return <>
    <View style={styles.banner}>
      {current ? <Text style={styles.hint}><Text translate>В кассе по расчёту</Text> <Text style={styles.strong}>{money(current.expectedAmount)}</Text></Text>
        : <Text style={styles.hint} translate>Кассовая смена не открыта</Text>}
      {canManage ? <View style={styles.actions}>
        {current ? <Button title="Операция с наличными" variant="secondary" size="md" onPress={() => setEditor('operation')} /> : null}
        <Button title={current ? 'Закрыть кассовую смену' : 'Открыть кассовую смену'} variant="secondary" size="md"
          onPress={() => setEditor(current ? 'close' : 'open')} />
      </View> : null}
    </View>
    {showOpening ? <CashShiftForm current={null} endpoint={endpoint} onClose={close} /> : null}
    {canManage && editor === 'close' && current ? <CashShiftForm key={current.id} current={current} endpoint={endpoint} onClose={close} /> : null}
    {canManage && editor === 'operation' && current ? (
      <CashOperationForm endpoint={endpoint + '/' + current.id} cashier={workspace === 'terminal'}
        collectionAccountName={current.collectionAccountName} onClose={() => setEditor(null)} />
    ) : null}
  </>;
}

const styles = StyleSheet.create({
  hint: { color: colors.textSecondary, fontSize: fontSize.sm, lineHeight: 19 },
  strong: { fontWeight: '700', color: colors.textPrimary },
  retryLink: { color: colors.primary },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  banner: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap',
    gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, backgroundColor: colors.card,
  },
});
