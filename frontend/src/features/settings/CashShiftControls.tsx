import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { Modal } from '@/components/Modal';
import { Toggle } from '@/components/Toggle';
import { Select } from '@/components/Select';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { api, apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useNotifications } from '@/store/notifications';
import { cashShiftKey, financeKey, useCashHandover, useCashHandoverWrites, type CashRegisterRef, type CashShift } from '@/features/admin/pages/finance/api';
import { financeDay } from '@/features/admin/pages/finance/finance-format';
import { CashOperationDialog } from '@/features/admin/pages/finance/CashOperationDialog';
import { CashShiftScreen } from '@/features/waiter/CashShiftScreen';
import { LeaveFormQuestion } from '@/features/waiter/LeaveFormQuestion';
import { useTouchPhone } from '@/lib/terminal-layout';
import { useCashCollectionAccounts } from './api';
import { SettingsRow, SettingsSection } from './SettingsLayout';

type CurrentShift = Pick<CashShift, 'id' | 'expectedAmount' | 'collectionAccountName' | 'openedById' | 'openedByName'>;
type CashShiftState = {
  enabled: boolean; requireClosedOrders: boolean; current: CurrentShift | null;
  /** The till of this device; `registers` are all the cafe's tills. */
  register?: CashRegisterRef; registers?: CashRegisterRef[];
};
/** The till's name, when the cafe has more than one: with a single till nothing changes on screen. */
export function cashRegisterName(state: Pick<CashShiftState, 'register' | 'registers'> | undefined) {
  return state?.register && (state.registers?.length ?? 0) > 1 ? state.register.name : null;
}
const key = cashShiftKey;
export function useCashShiftAccess() {
  const { canSection, canEditSection, canAction, officeLevel } = usePermissions();
  const finance = canSection('finance');
  // In the cash desk's back office the shifts are read-only below the full level.
  return { canView: finance || canAction('financeCashShifts'),
    canManage: finance ? canEditSection('finance') : canAction('financeCashShifts') && officeLevel('cashShifts') === 'full' };
}
export function useCashShiftState(enabled = true) {
  return useQuery({
    queryKey: key, enabled, retry: false, refetchInterval: 15_000,
    queryFn: async () => (await api.get<CashShiftState>('/cash-shifts')).data,
  });
}

export function CashShiftSettings({ collectionAccountId, onCollectionAccountChange }: {
  collectionAccountId: string;
  onCollectionAccountChange: (accountId: string) => void;
}) {
  const section = useRef<HTMLElement>(null);
  const { hash } = useLocation();
  const query = useCashShiftState();
  const accounts = useCashCollectionAccounts();
  const qc = useQueryClient();
  const change = useMutation({
    mutationFn: async (setting: Partial<Pick<CashShiftState, 'enabled' | 'requireClosedOrders'>>) =>
      (await api.patch('/cash-shifts/setting', setting)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  useEffect(() => {
    if (hash === '#cash-shift-settings') section.current?.scrollIntoView({ block: 'nearest' });
  }, [hash]);
  const safe = accounts.data?.find(({ isCollection }) => isCollection);
  const collectionOptions = [
    { value: '', label: safe ? `По умолчанию: ${safe.name}` : 'Сейф по умолчанию' },
    ...(accounts.data ?? []).map(({ id, name }) => ({ value: id, label: name })),
  ];
  return <section ref={section} id="cash-shift-settings" aria-labelledby="cash-shift-settings-title" className="settings-section">
    <h2 id="cash-shift-settings-title" className="settings-section-title">Кассовые смены</h2>
    <SettingsRow label="Использовать кассовые смены" toggle
      hint="При включении для оплаты нужна открытая кассовая смена. Кассир считает наличные в начале и в конце смены. Сохраняется сразу.">
      <Toggle ariaLabel="Использовать кассовые смены" checked={query.data?.enabled ?? false}
        disabled={!query.data || change.isPending} onChange={(enabled) => change.mutate({ enabled })} />
    </SettingsRow>
    {query.data?.enabled && <SettingsRow label="Требовать закрытия всех заказов перед закрытием кассовой смены" toggle>
      <Toggle ariaLabel="Требовать закрытия всех заказов" checked={query.data.requireClosedOrders}
        disabled={change.isPending} onChange={(requireClosedOrders) => change.mutate({ requireClosedOrders })} />
    </SettingsRow>}
    <SettingsRow label="Счёт для инкассации"
      hint="На этот счёт поступают наличные при инкассации. Счёт фиксируется при открытии смены.">
      <Select ariaLabel="Счёт для инкассации" className="h-9 w-full" disabled={!accounts.isSuccess || change.isPending}
        options={collectionOptions} value={collectionAccountId} onChange={onCollectionAccountChange} />
      {accounts.isError && <p role="alert" className="settings-hint" data-tone="danger">
        Не удалось загрузить счета. <button type="button" onClick={() => void accounts.refetch()}>Повторить</button>
      </p>}
    </SettingsRow>
    {(change.error || query.error) && <p role="alert" className="settings-hint" data-tone="danger">{apiError(change.error ?? query.error)}</p>}
  </section>;
}

export type CashShiftEditor = 'open' | 'close' | 'operation';

export function CashShiftBanner({ promptOnEntry = false, bar = true, editor, setEditor }: {
  promptOnEntry?: boolean;
  /** The cash desk has no bar: it opens the same dialogs from its own tiles. */
  bar?: boolean;
  editor: CashShiftEditor | null;
  setEditor: (editor: CashShiftEditor | null) => void;
}) {
  const { canView, canManage } = useCashShiftAccess();
  const query = useCashShiftState(canView);
  const [dismissed, setDismissed] = useState(false);
  if (!canView || !query.data?.enabled) return null;
  const current = query.data.current;
  const showOpening = canManage && !current && (editor === 'open' || (editor === null && promptOnEntry && !dismissed));
  function closeEditor() {
    setDismissed(true);
    setEditor(null);
  }
  return <>
    {bar && <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-2 text-sm">
      <span>{cashRegisterName(query.data) && <strong className="mr-2">{cashRegisterName(query.data)}</strong>}
        {current ? <>В кассе по расчёту <strong>{money(current.expectedAmount)}</strong></> : 'Кассовая смена не открыта'}</span>
      {canManage && <div className="flex flex-wrap gap-2">
        {current && <button type="button" className="btn-secondary btn-md" onClick={() => setEditor('operation')}>Операция с наличными</button>}
        <button type="button" className="btn-secondary btn-md" onClick={() => setEditor(current ? 'close' : 'open')}>
          {current ? 'Закрыть кассовую смену' : 'Открыть кассовую смену'}
        </button>
      </div>}
    </div>}
    {canManage && editor === 'operation' && current && <CashOperationDialog shiftId={current.id} cashier
      collectionAccountName={current.collectionAccountName} onClose={() => setEditor(null)} />}
    {showOpening && <CashShiftForm till={!bar} current={null} onClose={closeEditor} />}
    {canManage && editor === 'close' && current && <CashShiftForm key={current.id} till={!bar} current={current} onClose={closeEditor} />}
  </>;
}

export function CashShiftForm({ till = false, current, onClose, endpoint = '/cash-shifts', onComplete, register }: {
  /** On the cash desk the form takes the whole screen and has a keypad, as the payment. */
  till?: boolean;
  current: CurrentShift | null;
  onClose: () => void;
  endpoint?: string;
  onComplete?: () => void;
  /** The till whose shift opens or closes, when it is not this device's own (the back office picks it). */
  register?: CashRegisterRef | null;
}) {
  const form = useId();
  const touchPhone = useTouchPhone();
  const [leaving, setLeaving] = useState(false);
  const [amount, setAmount] = useState('');
  const [closingComment, setClosingComment] = useState('');
  const [closeEmployeeShifts, setCloseEmployeeShifts] = useState(false);
  const submitted = useRef(false);
  const dirty = !!(amount || closingComment || closeEmployeeShifts);
  const { markSaved } = useEditorDirty(dirty);
  const { canAction } = usePermissions();
  const { canManage } = useCashShiftAccess();
  const mayCloseEmployeeShifts = canAction('closeShift');
  const notify = useNotifications((state) => state.push);
  const qc = useQueryClient();
  const close = !!current;
  const state = useCashShiftState();
  const registerName = (state.data?.registers?.length ?? 0) > 1 ? register?.name ?? cashRegisterName(state.data) : null;
  const title = (close ? 'Закрытие кассовой смены' : 'Открытие кассовой смены') + (registerName ? ' · ' + registerName : '');
  const amountLabel = close ? 'Остаток наличных после инкассации' : 'Остаток в кассе';
  const mutate = useMutation({
    mutationFn: async (value: number) => (await api.post<CashShift>(endpoint + (close ? '/close' : '/open'),
      current ? {
        amount: value, shiftId: current.id, expectedAmount: current.expectedAmount,
        closingComment: closingComment.trim() || undefined,
        closeEmployeeShifts: mayCloseEmployeeShifts && closeEmployeeShifts ? true : undefined,
      } : { amount: value, ...(register ? { registerId: register.id } : {}) })).data,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: key }),
        qc.invalidateQueries({ queryKey: financeKey }),
        closeEmployeeShifts && mayCloseEmployeeShifts ? qc.invalidateQueries({ queryKey: ['waiter', 'shift'] }) : undefined,
        closeEmployeeShifts && mayCloseEmployeeShifts ? qc.invalidateQueries({ queryKey: ['staff', 'work-shift'] }) : undefined,
        closeEmployeeShifts && mayCloseEmployeeShifts ? qc.invalidateQueries({ queryKey: ['admin', 'staff'] }) : undefined,
      ]);
      markSaved();
      notify({ type: 'success', message: close ? 'Кассовая смена закрыта' : 'Кассовая смена открыта', at: new Date().toISOString() });
      (onComplete ?? onClose)();
    },
    onError: () => { void qc.invalidateQueries({ queryKey: key }); },
    onSettled: () => { submitted.current = false; },
  });
  const valid = /^\d+(?:[,.]\d{1,2})?$/.test(amount.trim()) && Number(amount.replace(',', '.')) <= 9999999999.99;
  const dismiss = () => {
    if (submitted.current) return;
    if (dirty && till) setLeaving(true);
    else if (!dirty || window.confirm('Закрыть форму без сохранения?')) onClose();
  };
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!canManage || !valid || submitted.current) return;
    submitted.current = true;
    mutate.mutate(Number(amount.replace(',', '.')));
  }
  if (!canManage) return null;
  if (till && !touchPhone) return createPortal(<><CashShiftScreen registerName={registerName}
    expected={current ? Number(current.expectedAmount) : null} amount={amount} onAmount={setAmount}
    comment={closingComment} onComment={setClosingComment}
    employeeShifts={mayCloseEmployeeShifts ? { checked: closeEmployeeShifts, onChange: setCloseEmployeeShifts } : undefined}
    valid={valid} busy={mutate.isPending} error={mutate.error ? apiError(mutate.error) : ''} onClose={dismiss} onSubmit={submit} />
    {leaving && <LeaveFormQuestion onStay={() => setLeaving(false)} onLeave={onClose} />}</>, document.body);
  return <><Modal open title={title} onClose={dismiss}
    footer={<div className="flex flex-wrap items-center justify-between gap-3">
      <button type="button" className="btn-secondary btn-md" disabled={mutate.isPending} onClick={dismiss}>Отмена</button>
      <button type="submit" form={form} className="btn-primary btn-md min-w-28" disabled={!valid || mutate.isPending}>
        {close ? 'Закончить' : 'Открыть'}
      </button>
      {close && mayCloseEmployeeShifts && <div className="flex items-center gap-2 text-sm">
        <span>Закрыть смены сотрудников</span>
        <Toggle ariaLabel="Закрыть смены сотрудников" checked={closeEmployeeShifts}
          disabled={mutate.isPending} onChange={setCloseEmployeeShifts} />
      </div>}
    </div>}>
    <form id={form} onSubmit={submit} className="space-y-4 py-2">
      {!close && <p className="rounded-lg bg-background px-3 py-2 text-sm text-text-secondary">
        Пересчитайте наличные в ящике. Если размена нет, введите 0.
      </p>}
      <label className="block text-sm font-medium">
        {amountLabel}
        <input className="input mt-2 h-14 w-full text-lg tabular-nums" autoFocus inputMode="decimal" placeholder="0,00" required
          value={amount} onChange={(event) => setAmount(event.target.value)} disabled={mutate.isPending} />
      </label>
      {current && <>
        <p className="text-sm text-text-secondary">По расчёту в кассе <strong className="text-text-primary">{money(current.expectedAmount)}</strong></p>
        <label className="block text-sm font-medium">Комментарий
          <input className="input mt-2 w-full" value={closingComment} onChange={(event) => setClosingComment(event.target.value)}
            maxLength={500} disabled={mutate.isPending} />
        </label>
        <p className="rounded-lg bg-background px-3 py-2 text-sm text-text-secondary">
          Если забираете выручку, сначала проведите инкассацию. При закрытии укажите сумму, которую оставили в ящике.
        </p>
      </>}
      {mutate.error && <p role="alert" className="text-sm text-danger">{apiError(mutate.error)}</p>}
    </form>
  </Modal>
    {leaving && <LeaveFormQuestion onStay={() => setLeaving(false)} onLeave={onClose} />}</>;
}

/** Owner setting: waiters' cash reaches the register only after the handover is confirmed (Финансы → Сдача наличных). */
export function CashHandoverSetting() {
  const today = financeDay();
  const report = useCashHandover(today, today);
  const { setEnabled } = useCashHandoverWrites();
  const enabled = report.data?.enabled ?? false;
  return <SettingsSection title="Наличные официантов">
    <SettingsRow label="Принимать наличные от официантов вручную" toggle
      hint="При включённом режиме наличные по новым чекам официантов поступают в кассу после подтверждения сдачи в «Финансы → Сдача наличных». Сохраняется сразу.">
      <Toggle ariaLabel="Принимать наличные от официантов вручную" checked={enabled}
        disabled={!report.data?.canConfigure || setEnabled.isPending} onChange={(value) => setEnabled.mutate(value)} />
    </SettingsRow>
    {(setEnabled.error || report.error) && <p role="alert" className="settings-hint" data-tone="danger">{apiError(setEnabled.error ?? report.error)}</p>}
  </SettingsSection>;
}
