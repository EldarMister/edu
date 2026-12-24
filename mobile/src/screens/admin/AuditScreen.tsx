import { ScrollView, View } from '@/components/themed';
import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Text } from '@/components/typography';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { useT } from '@/lib/i18n';
import { apiError } from '@/lib/api';
import { colors, fontSize, radius, spacing } from '@/theme';
import { timeHM } from '@/utils/format';
import { warehouseLocalTime } from '@/utils/warehouseTiming';
import { useAuditFilters, useAuditLogs, type AuditLogEntry } from '@/services/api/admin';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { ReportPeriodFilter, reportPeriodRange, type ReportPeriodPreset } from './ReportPeriodFilter';

/** Человекочитаемые названия типов действий (PWA AuditPage). */
const ACTION_LABELS: Record<string, string> = {
  ORDER_CREATED: 'Создание заказа',
  ORDER_CANCELLED: 'Отмена заказа',
  ORDER_UPDATED: 'Изменение заказа',
  ORDER_PAID: 'Оплата',
  ORDER_REFUND: 'Возврат оплаты',
  ORDER_PAYMENT_METHOD_CHANGED: 'Смена способа оплаты',
  ORDER_ITEM_ADDED: 'Добавление блюда',
  ORDER_ITEM_REMOVED: 'Удаление блюда',
  ORDER_ITEM_QUANTITY_CHANGED: 'Изменение количества',
  ORDER_ITEMS_MOVED: 'Перенос блюд на другой стол',
  TABLE_CREATED: 'Добавление стола',
  TABLE_UPDATED: 'Изменение стола',
  TABLE_CLOSED: 'Закрытие стола',
  TABLE_MOVED: 'Перенос стола',
  TABLE_TRANSFERRED: 'Передача стола',
  MENU_ITEM_CREATED: 'Добавление блюда (меню)',
  MENU_ITEM_UPDATED: 'Изменение меню',
  MENU_ITEM_DELETED: 'Удаление блюда (меню)',
  MENU_ITEM_PRICE_CHANGED: 'Изменение цены',
  CATEGORY_CREATED: 'Добавление категории',
  CATEGORY_UPDATED: 'Изменение категории',
  CATEGORY_DELETED: 'Удаление категории',
  CATEGORY_RESTORED: 'Восстановление категории',
  WAREHOUSE_WRITEOFF_EDITED: 'Редактирование проведённого списания',
  WAREHOUSE_WRITEOFF_DELETED: 'Удаление списания',
  WAREHOUSE_WRITEOFF_RESTORED: 'Восстановление списания',
  STAFF_CREATED: 'Добавление сотрудника',
  STAFF_UPDATED: 'Изменение сотрудника',
  STAFF_DELETED: 'Удаление сотрудника',
  STAFF_SHIFT_CHANGED: 'Изменение рабочей смены',
  POSITION_CREATED: 'Добавление должности',
  POSITION_UPDATED: 'Изменение должности',
  POSITION_DELETED: 'Удаление должности',
  FINANCE_TRANSACTION_UPDATED: 'Изменение транзакции',
  FINANCE_ACCOUNT_ARCHIVED: 'Счёт перемещён в корзину',
  FINANCE_ACCOUNT_RESTORED: 'Счёт восстановлен',
  SALARY_ACCRUAL_UPDATED: 'Исправление начисления зарплаты',
  SALARY_ACCRUAL_CANCELLED: 'Отмена начисления зарплаты',
  SALARY_PAYMENT_REVERSED: 'Отмена выплаты зарплаты',
  SETTINGS_UPDATED: 'Изменение настроек',
  PROMOTION_UPDATED: 'Изменение скидок и акций',
  LOYALTY_UPDATED: 'Изменение клиентов и лояльности',
};

const ENTITY_LABELS: Record<string, string> = {
  ORDER: 'Заказ', TABLE: 'Стол', MENU_ITEM: 'Позиция меню', CATEGORY: 'Категория', STAFF: 'Сотрудник', STAFF_SHIFT: 'Рабочая смена',
  POSITION: 'Должность', SETTINGS: 'Настройки', PROMOTION: 'Акция', LOYALTY: 'Лояльность', FINANCE_TRANSACTION: 'Транзакция', FINANCE_ACCOUNT: 'Счёт',
  SALARY_ACCRUAL: 'Начисление зарплаты', WAREHOUSE_DOCUMENT: 'Складской документ',
};

/** Подписи для полей подробностей; неизвестные ключи показываются как есть. */
const FIELD_LABELS: Record<string, string> = {
  amount: 'Сумма', finalAmount: 'Итог заказа', method: 'Способ оплаты', reason: 'Причина', tableNumber: 'Стол',
  itemsCount: 'Позиций', source: 'Источник', dishName: 'Блюдо', variantName: 'Вариант', price: 'Цена', name: 'Название',
  quantity: 'Количество', seats: 'Мест', number: 'Номер', isActive: 'Активен', role: 'Роль', phone: 'Телефон',
  passwordChanged: 'Пароль изменён', historyRetained: 'История сохранена', hadOrderHistory: 'Была история заказов',
  cashHanded: 'Сдано наличных', date: 'Дата', previous: 'Было', revision: 'Ревизия', strategy: 'Способ',
  dishes: 'Блюда', moved: 'Перенесено', children: 'Подкатегории', transferred: 'Передано', items: 'Позиции',
  status: 'Статус', comment: 'Комментарий', note: 'Комментарий', description: 'Описание', categoryId: 'Категория',
};

const VALUE_LABELS: Record<string, string> = {
  cash: 'Наличные', card: 'Карта', qr: 'QR-код', mixed: 'Смешанная', waiter: 'Официант', delivery: 'Доставка',
  pickup: 'Самовывоз', food_cost: 'Фудкост', delete: 'Удалить', move: 'Перенести',
  OWNER: 'Владелец', ADMIN: 'Администратор', WAITER: 'Официант', KITCHEN: 'Кухня', BAR: 'Бар',
};

const ROLE_LABELS: Record<string, string> = { OWNER: 'Владелец', ADMIN: 'Администратор', WAITER: 'Официант', KITCHEN: 'Кухня', BAR: 'Бар' };

function actionTone(action: string): { bg: string; fg: string } {
  if (action.includes('CANCELLED') || action.includes('DELETED') || action.includes('REMOVED')) return { bg: colors.dangerSoft, fg: colors.danger };
  if (action.includes('PAID')) return { bg: colors.successSoft, fg: colors.success };
  if (action.includes('PRICE') || action.includes('TRANSFERRED') || action.includes('MOVED')) return { bg: colors.warningSoft, fg: colors.warning };
  if (action.includes('CREATED')) return { bg: colors.primarySoft, fg: colors.primary };
  return { bg: colors.background, fg: colors.textSecondary };
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function formatAuditValue(value: unknown, key?: string): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
  if (typeof value === 'number') {
    return ['amount', 'finalAmount', 'price', 'cashHanded', 'previous'].includes(key ?? '')
      ? `${value.toLocaleString('ru-RU')} с` : value.toLocaleString('ru-RU');
  }
  if (typeof value === 'string') {
    if (VALUE_LABELS[value]) return VALUE_LABELS[value];
    if (/^\d{4}-\d{2}-\d{2}T/.test(value)) return new Date(value).toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek' });
    return value;
  }
  if (Array.isArray(value)) {
    if (value.every((entry) => typeof entry !== 'object' || entry === null)) return value.map((entry) => formatAuditValue(entry)).join(', ');
    return `${value.length} шт.`;
  }
  if (isRecord(value)) return Object.entries(value).map(([k, v]) => `${FIELD_LABELS[k] ?? k}: ${formatAuditValue(v, k)}`).join(', ');
  return String(value);
}

// Technical identifiers are noise in a journal meant for people.
const hiddenKey = (key: string) => /(^id$|Id$|Ids$|^cafeId$|^updatedAt$|^createdAt$)/.test(key);

/** Поля, которые изменились: было → стало. */
export function auditChanges(oldValue: unknown, newValue: unknown) {
  if (!isRecord(oldValue) && !isRecord(newValue)) {
    if (oldValue === undefined && newValue === undefined) return [];
    if (oldValue === null && newValue === null) return [];
    return [{ key: 'value', label: 'Значение', from: formatAuditValue(oldValue), to: formatAuditValue(newValue) }];
  }
  const before = isRecord(oldValue) ? oldValue : {};
  const after = isRecord(newValue) ? newValue : {};
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => !hiddenKey(key) && JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map((key) => ({ key, label: FIELD_LABELS[key] ?? key, from: formatAuditValue(before[key], key), to: formatAuditValue(after[key], key) }));
}

/** Журнал действий — порт PWA AuditPage: период, сотрудник, тип действия и раскрываемые записи с изменениями. */
export function AuditScreen() {
  const t = useT();
  const wide = useWindowDimensions().width >= 640;
  const today = React.useMemo(() => warehouseLocalTime().date, []);
  const [period, setPeriod] = useState<ReportPeriodPreset>('all');
  const [range, setRange] = useState({ from: '', to: '' });
  const { dateFrom: from = '', dateTo: to = '' } = reportPeriodRange(period, today, range.from, range.to);
  const [userId, setUserId] = useState('');
  const [actionType, setActionType] = useState('');
  const [page, setPage] = useState(1);

  const filtersQ = useAuditFilters();
  const logsQ = useAuditLogs({ userId, actionType, page, from, to });
  const data = logsQ.data;
  const hasFilters = !!(from || to || userId || actionType);
  function clearFilters() {
    setPeriod('all');
    setRange({ from: '', to: '' });
    setUserId('');
    setActionType('');
    setPage(1);
  }

  return (
    <AnchoredSelectScope>
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      <View style={[styles.card, styles.filters, wide && styles.filtersWide]}>
        <Field label="Период">
          <ReportPeriodFilter preset={period} today={today} label="Период журнала" range={{ dateFrom: from, dateTo: to }}
            onPreset={(value) => { setPeriod(value); setPage(1); }}
            onRange={(start, end) => { setRange({ from: start, to: end }); setPeriod('custom'); setPage(1); }} />
        </Field>
        <Field label="Сотрудник" width={wide ? 224 : undefined}>
          <Select value={userId} onChange={(value) => { setUserId(value); setPage(1); }} title="Сотрудник" searchable style={styles.select}
            options={[{ value: '', label: 'Все сотрудники' }, ...(filtersQ.data?.users ?? []).map((u) => ({ value: u.id, label: u.name, translate: false }))]} />
        </Field>
        <Field label="Тип действия" width={wide ? 288 : undefined}>
          <Select value={actionType} onChange={(value) => { setActionType(value); setPage(1); }} title="Тип действия" searchable style={styles.select}
            options={[{ value: '', label: 'Все действия' }, ...(filtersQ.data?.actionTypes ?? []).map((a) => ({ value: a, label: ACTION_LABELS[a] ?? a }))]} />
        </Field>
        {hasFilters ? <Button title="Сбросить" variant="secondary" size="md" style={styles.reset} onPress={clearFilters} /> : null}
      </View>

      <View style={[styles.card, styles.list]}>
        {logsQ.isLoading ? <AdminLoadingSkeleton /> : logsQ.isError ? <View style={styles.center}>
          <Text style={styles.error} accessibilityRole="alert">{apiError(logsQ.error)}</Text>
          <Button title="Повторить" variant="secondary" size="md" onPress={() => void logsQ.refetch()} />
        </View> : !data || data.items.length === 0 ? <Text style={styles.empty} translate>Записей не найдено</Text> : <>
          {data.items.map((log, index) => <AuditRow key={log.id} log={log} wide={wide} first={index === 0} />)}
          <View style={styles.pager}>
            <Text style={styles.pagerInfo}>{t('Всего')}: {data.total} · {data.page} / {data.pages}</Text>
            <View style={styles.pagerBtns}>
              <Button title="Назад" variant="secondary" size="md" disabled={page <= 1} onPress={() => setPage((p) => p - 1)} />
              <Button title="Вперёд" variant="secondary" size="md" disabled={page >= data.pages} onPress={() => setPage((p) => p + 1)} />
            </View>
          </View>
        </>}
      </View>
    </ScrollView>
    </AnchoredSelectScope>
  );
}

function AuditRow({ log, wide, first }: { log: AuditLogEntry; wide: boolean; first: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const date = new Date(log.createdAt);
  const amount = typeof log.metadata?.amount === 'number' ? (log.metadata.amount as number) : null;
  const tone = actionTone(log.actionType);
  const changes = auditChanges(log.oldValue, log.newValue);
  const details = Object.entries(log.metadata ?? {}).filter(([key, value]) => !hiddenKey(key) && value !== null && value !== undefined && value !== '');
  return (
    <View style={!first && styles.rowBorder}>
      <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((value) => !value)}
        style={[styles.row, wide && styles.rowWide]}>
        <View style={wide ? styles.rowTimeWide : undefined}>
          <Text style={styles.dateText}>{date.toLocaleDateString('ru-RU')}</Text>
          <Text style={styles.timeText}>{timeHM(log.createdAt)}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.badgeRow}>
            <View style={[styles.actionBadge, { backgroundColor: tone.bg }]}>
              <Text style={[styles.actionText, { color: tone.fg }]} translate>{ACTION_LABELS[log.actionType] ?? log.actionType}</Text>
            </View>
            <Text style={styles.userName}>{log.userName ?? '—'}</Text>
            {log.userRole ? <Text style={styles.userRole} translate>{ROLE_LABELS[log.userRole] ?? log.userRole}</Text> : null}
            {changes.length > 0 ? <View style={styles.changesBadge}><Text style={styles.changesText}>{t('Изменено полей')}: {changes.length}</Text></View> : null}
          </View>
          <Text style={styles.desc}>{log.description ?? '—'}</Text>
        </View>
        <View style={[styles.rowEnd, wide && styles.rowEndWide]}>
          {amount !== null ? <Text style={styles.amount}>{amount.toLocaleString('ru-RU')} с</Text> : null}
          <View style={open ? styles.chevronOpen : undefined}><PwaIcon name="chevronDown" size={16} color={colors.textMuted} strokeWidth={2} /></View>
        </View>
      </FastPressable>
      {open ? <Animated.View entering={FadeIn.duration(200)} style={[styles.details, wide && styles.detailsWide]}>
        <View style={styles.detailGrid}>
          <DetailRow label="Время" value={date.toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek', dateStyle: 'long', timeStyle: 'medium' })} summary />
          <DetailRow label="Объект" value={t(ENTITY_LABELS[log.entityType] ?? log.entityType)} summary />
        </View>
        {changes.length > 0 ? <View>
          <Text style={styles.detailsTitle} translate>Что изменилось</Text>
          {changes.map((change) => <View key={change.key} style={[styles.detailRow, !wide && styles.detailRowStacked]}>
            <Text style={styles.detailLabel} translate>{change.label}</Text>
            <Text style={styles.detailValue}>
              <Text style={styles.changeFrom}>{change.from}</Text>
              <Text style={styles.arrow}>  →  </Text>
              <Text style={styles.changeTo}>{change.to}</Text>
            </Text>
          </View>)}
        </View> : null}
        {details.length > 0 ? <View>
          <Text style={styles.detailsTitle} translate>Подробности</Text>
          {details.map(([key, value]) => <DetailRow key={key} label={FIELD_LABELS[key] ?? key} value={formatAuditValue(value, key)} stacked={!wide} />)}
        </View> : null}
        {!changes.length && !details.length ? <Text style={styles.detailLabel} translate>Дополнительных данных нет</Text> : null}
      </Animated.View> : null}
    </View>
  );
}

function DetailRow({ label, value, stacked = false, summary = false }: { label: string; value: string; stacked?: boolean; summary?: boolean }) {
  return <View style={[styles.detailRow, stacked && styles.detailRowStacked, summary && styles.summaryRow]}>
    <Text style={[styles.detailLabel, summary && styles.summaryLabel]} translate>{label}</Text>
    <Text style={styles.detailValue}>{value}</Text>
  </View>;
}

function Field({ label, width, children }: { label: string; width?: number; children: React.ReactNode }) {
  return (
    <View style={[styles.field, width ? { width } : null]}>
      <Text style={styles.fieldLabel} translate>{label}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
  card: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: radius.md },
  filters: { gap: spacing.md, padding: spacing.lg },
  filtersWide: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' },
  field: { gap: 4 },
  fieldLabel: { fontSize: fontSize.xs, color: colors.textMuted },
  select: { height: 36, borderRadius: radius.sm },
  reset: { height: 36 },
  list: { overflow: 'hidden' },
  center: { paddingVertical: 48, alignItems: 'center', gap: spacing.sm },
  error: { color: colors.danger },
  empty: { paddingVertical: 48, textAlign: 'center', color: colors.textMuted },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  row: { gap: 6, padding: spacing.lg },
  rowWide: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.lg },
  rowTimeWide: { width: 128 },
  dateText: { fontSize: fontSize.sm, color: colors.textMuted },
  timeText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  badgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  actionBadge: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 2 },
  actionText: { fontSize: fontSize.xs, fontWeight: '500' },
  userName: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  userRole: { fontSize: fontSize.xs, color: colors.textMuted },
  changesBadge: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: colors.background },
  changesText: { fontSize: 11, color: colors.textMuted },
  desc: { marginTop: 4, fontSize: fontSize.sm, color: colors.textSecondary },
  rowEnd: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowEndWide: { width: 144, justifyContent: 'flex-end' },
  amount: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  chevronOpen: { transform: [{ rotate: '180deg' }] },
  details: { marginHorizontal: spacing.lg, marginBottom: spacing.lg, gap: spacing.md, padding: spacing.md, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.md, backgroundColor: colors.background },
  detailsWide: { marginLeft: 160 },
  detailGrid: { gap: 4 },
  detailsTitle: { marginBottom: 6, fontSize: fontSize.xs, fontWeight: '600', letterSpacing: 0.5, textTransform: 'uppercase', color: colors.textMuted },
  detailRow: { flexDirection: 'row', gap: spacing.md, paddingVertical: 2 },
  detailRowStacked: { flexDirection: 'column', gap: 0 },
  summaryRow: { gap: spacing.lg, paddingVertical: 0 },
  summaryLabel: { width: 55 },
  detailLabel: { width: 160, fontSize: fontSize.sm, color: colors.textMuted },
  detailValue: { flex: 1, minWidth: 0, fontSize: fontSize.sm, color: colors.textPrimary },
  changeFrom: { color: colors.danger, textDecorationLine: 'line-through' },
  arrow: { color: colors.textMuted },
  changeTo: { color: colors.success, fontWeight: '500' },
  pager: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  pagerInfo: { fontSize: fontSize.sm, color: colors.textMuted },
  pagerBtns: { flexDirection: 'row', gap: spacing.sm },
});
