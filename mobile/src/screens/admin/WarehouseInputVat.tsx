import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Field } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { unitLabel, type UnitCode } from '@/services/api/warehouseUnits';
import { colors, radius, spacing } from '@/theme';
import { balanceMoney, balanceQuantity } from '@/utils/warehouseBalance';
import { shareCsv } from './print';
import { WarehouseWorkspace } from './WarehouseWorkspace';

/** PWA warehouse/InputVatReconciliation.tsx (dev c815864f): GET /admin/warehouse/input-vat and POST …/confirm. */
type Stock = {
  ingredientId: string; name: string; warehouse: string; warehouseKey: string; unit: UnitCode; quantity: number;
  knownNet: number; knownVat: number; gross: number | null; unconfirmedQuantity: number;
};
type Movement = { id: string; name: string; date: string; kind: string; sourceType: string; sourceId: string | null;
  warehouse: string; unit: UnitCode; quantity: number; knownNet: number; knownVat: number; invoiceTax: number | null; gross: number | null };
type Origin = {
  ingredientId: string; name: string; warehouseKey: string; warehouse: string; sourceKey: string;
  kind: string; date: string | null; quantity: number; baseQuantity: number; unit: UnitCode; bookAmount: number | null; bookKnown: boolean;
  confirmed: boolean; revision: number; documentRef: string; netAmount: number | null; vatAmount: number | null;
  confirmedBy: string | null; confirmedAt: string | null;
};

const key = ['admin', 'warehouse', 'input-vat'];
const kinds: Record<string, string> = { purchase: 'Поставка', manual: 'Начальный остаток', opening: 'Начальный остаток',
  inventory: 'Инвентаризация', correction: 'Корректировка', transfer: 'Перемещение', production: 'Производство', processing: 'Переработка',
  sale: 'Продажа', supplier_return: 'Возврат поставщику', correction_balance: 'Остаток после исторического исправления', writeoff: 'Списание', cancel: 'Сторно', return: 'Возврат' };
const headers = ['Позиция', 'Склад', 'Остаток', 'Подтверждено без НДС', 'Входной НДС', 'Стоимость с НДС', 'Количество без подтверждения'];
const journalHeaders = ['Дата', 'Позиция', 'Склад', 'Операция', 'Документ', 'Количество', 'Подтверждено без НДС', 'Входной НДС в движении', 'НДС по документу', 'Остаток с НДС'];
const originHeaders = ['Позиция', 'Склад', 'Основание', 'Дата', 'Количество', 'Учётная стоимость', 'Документ', 'Статус'];
const displayQty = (value: number, unit: UnitCode) => balanceQuantity(value, unitLabel(unit));
const dateText = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('ru') : '—';
/** Cell texts that are fixed phrases (translated), not data. */
const phrases = new Set(['Требует сверки', 'Подтверждено', 'Не подтверждена', ...Object.values(kinds), 'Приход']);

export function WarehouseInputVatReconciliation({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { canAction } = usePermissions();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [journalOpen, setJournalOpen] = useState(false);
  const [editing, setEditing] = useState<Origin>();
  const [exportError, setExportError] = useState('');
  const report = useQuery({ queryKey: key,
    queryFn: async () => (await api.get<{ balances: Stock[]; origins: Origin[]; movements: Movement[] }>('/admin/warehouse/input-vat')).data });
  const matches = (row: { name: string; warehouse: string }) =>
    (row.name + ' ' + row.warehouse).toLocaleLowerCase('ru').includes(search.trim().toLocaleLowerCase('ru'));
  const balances = (report.data?.balances ?? []).filter(matches);
  const origins = (report.data?.origins ?? []).filter(matches);
  const movements = (report.data?.movements ?? []).filter(matches);
  const journalCells = (m: Movement) => [dateText(m.date), m.name, m.warehouse, kinds[m.kind] ?? m.kind, m.sourceId ?? '—',
    displayQty(m.quantity, m.unit), balanceMoney(m.knownNet), balanceMoney(m.knownVat), m.invoiceTax == null ? '—' : balanceMoney(m.invoiceTax),
    m.gross == null ? 'Требует сверки' : balanceMoney(m.gross)];
  const rows = balances.map((row) => [row.name, row.warehouse, displayQty(row.quantity, row.unit),
    balanceMoney(row.knownNet), balanceMoney(row.knownVat), row.gross == null ? 'Требует сверки' : balanceMoney(row.gross),
    displayQty(row.unconfirmedQuantity, row.unit)]);
  const originCells = (row: Origin) => [row.name, row.warehouse, kinds[row.kind] ?? 'Приход', dateText(row.date), displayQty(row.quantity, row.unit),
    row.bookKnown && row.bookAmount != null ? balanceMoney(row.bookAmount) : 'Не подтверждена', row.documentRef || '—',
    row.confirmed ? 'Подтверждено' : 'Требует сверки'];
  const canConfirm = canAction('warehouseApprove');

  function exportCsv() {
    setExportError('');
    void shareCsv('Сверка входного НДС', [headers.map(t), ...rows.map((cells) => cells.map(cell)), [],
      ['Исходные операции', 'Склад', 'Дата', 'Количество', 'Учётная стоимость', 'Документ', 'Без НДС', 'НДС', 'Подтвердил'].map(t),
      ...origins.map((o) => [o.name, o.warehouse, dateText(o.date), displayQty(o.quantity, o.unit),
        o.bookAmount == null ? '' : balanceMoney(o.bookAmount), o.documentRef, o.netAmount == null ? '' : balanceMoney(o.netAmount),
        o.vatAmount == null ? '' : balanceMoney(o.vatAmount), o.confirmedBy ?? '']),
      [], journalHeaders.map(t), ...movements.map((m) => journalCells(m).map(cell))]).catch((failure) => setExportError(apiError(failure)));
  }
  const cell = (value: string) => phrases.has(value) ? t(value) : value;

  return <WarehouseWorkspace title="Сверка входного НДС" onClose={onClose}>
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <View style={styles.toolbar}>
        <Field containerStyle={styles.search} accessibilityLabel={t('Найти позицию или склад')} placeholder={t('Позиция или склад')}
          value={search} onChangeText={setSearch} />
        {canAction('exportReports') ? <Button title="Экспорт CSV" size="md" variant="secondary" disabled={!rows.length && !origins.length}
          onPress={exportCsv} /> : null}
      </View>
      {exportError ? <Text accessibilityRole="alert" style={styles.error}>{exportError}</Text> : null}
      {report.isPending ? <ActivityIndicator color={colors.primary} /> : report.isError ? <View style={styles.section}>
        <Text accessibilityRole="alert" style={styles.error}>{apiError(report.error)}</Text>
        <Button title="Повторить" size="md" variant="secondary" onPress={() => void report.refetch()} />
      </View> : <>
        <Table headers={headers} rows={rows} cell={cell} />
        {!rows.length ? <Text style={styles.muted} translate>Остатков по выбранным позициям нет.</Text> : null}
        <FastPressable accessibilityRole="button" accessibilityState={{ expanded: journalOpen }} style={styles.disclosure}
          onPress={() => setJournalOpen(!journalOpen)}>
          <Text style={styles.link}>{t('Журнал движений НДС')} ({movements.length})</Text>
        </FastPressable>
        {journalOpen ? <Table headers={journalHeaders} rows={movements.map(journalCells)} cell={cell} /> : null}
        <Text accessibilityRole="header" style={styles.heading} translate>Сверка исходных операций</Text>
        <Table headers={originHeaders} rows={origins.map(originCells)} cell={cell}
          action={canConfirm ? (index) => origins[index].bookAmount != null ? <FastPressable accessibilityRole="button" hitSlop={6}
            onPress={() => setEditing(origins[index])}>
            <Text style={styles.link} translate>{origins[index].confirmed ? 'Исправить' : 'Сверить'}</Text>
          </FastPressable> : null : undefined} />
        {!origins.length ? <Text style={styles.muted} translate>Операций для ручной сверки нет.</Text> : null}
      </>}
    </ScrollView>
    {editing ? <Confirmation origin={editing} onClose={() => setEditing(undefined)} onSaved={async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: key }), qc.invalidateQueries({ queryKey: ['admin'] }),
        qc.invalidateQueries({ queryKey: ['warehouse'] })]);
      setEditing(undefined);
    }} /> : null}
  </WarehouseWorkspace>;
}

/** Tablet: the PWA table scrolled sideways; phone: one block per row with labelled values. */
function Table({ headers, rows, cell, action }: {
  headers: string[]; rows: string[][]; cell: (value: string) => string; action?: (index: number) => React.ReactNode;
}) {
  const t = useT();
  const wide = useWindowDimensions().width >= 768;
  if (!rows.length) return null;
  if (!wide) return <View style={styles.cards}>
    {rows.map((cells, index) => <View key={index} style={styles.card}>
      <Text style={styles.cardTitle}>{cells[0]}</Text>
      {cells.slice(1).map((value, i) => <View key={headers[i + 1]} style={styles.cardLine}>
        <Text style={styles.cardLabel}>{t(headers[i + 1])}</Text>
        <Text style={styles.cardValue}>{cell(value)}</Text>
      </View>)}
      {action ? <View style={styles.cardAction}>{action(index)}</View> : null}
    </View>)}
  </View>;
  return <ScrollView horizontal keyboardShouldPersistTaps="handled">
    <View>
      <View style={styles.row}>
        {headers.map((label) => <Text key={label} style={[styles.cell, styles.headCell]}>{t(label)}</Text>)}
        {action ? <View style={styles.actionCell} /> : null}
      </View>
      {rows.map((cells, index) => <View key={index} style={styles.row}>
        {cells.map((value, i) => <Text key={headers[i]} style={styles.cell}>{cell(value)}</Text>)}
        {action ? <View style={styles.actionCell}>{action(index)}</View> : null}
      </View>)}
    </View>
  </ScrollView>;
}

function Confirmation({ origin, onClose, onSaved }: { origin: Origin; onClose: () => void; onSaved: () => Promise<void> }) {
  const t = useT();
  const wide = useWindowDimensions().width >= 640;
  const [documentRef, setDocument] = useState(origin.documentRef);
  const [net, setNet] = useState(origin.netAmount?.toString() ?? '');
  const [vat, setVat] = useState(origin.vatAmount?.toString() ?? '');
  const parse = (value: string) => /^\d+(?:[.,]\d{1,2})?$/.test(value.trim()) ? Number(value.trim().replace(',', '.')) : NaN;
  const netAmount = parse(net), vatAmount = parse(vat);
  const mutation = useMutation({ mutationFn: () => api.post('/admin/warehouse/input-vat/confirm', {
    sourceKey: origin.sourceKey, warehouseKey: origin.warehouseKey, ingredientId: origin.ingredientId,
    expectedQuantity: origin.baseQuantity, expectedBookAmount: origin.bookAmount, expectedRevision: origin.revision, documentRef, netAmount, vatAmount,
  }), onSuccess: onSaved });
  const valid = !!documentRef.trim() && Number.isFinite(netAmount) && Number.isFinite(vatAmount);
  return <BottomSheet visible title={t('Подтверждение входного НДС')} presentation={wide ? 'dialog' : 'bottom'} centerInViewport={wide} hideHandle={wide}
    dismissible={!mutation.isPending} onClose={() => { if (!mutation.isPending) onClose(); }}
    footer={<View style={styles.footer}>
      <Button title="Отмена" size="md" variant="secondary" disabled={mutation.isPending} onPress={onClose} style={styles.flex} />
      <Button title="Подтвердить" size="md" loading={mutation.isPending} disabled={!valid} style={styles.flex}
        onPress={() => { if (!mutation.isPending) mutation.mutate(); }} />
    </View>}>
    <SheetScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      <Text style={styles.value}>{origin.name} · {origin.warehouse} · {displayQty(origin.quantity, origin.unit)} · {origin.bookKnown
        ? balanceMoney(origin.bookAmount ?? 0) : t('Учётная стоимость не подтверждена')}</Text>
      <Field label={t('Номер и дата документа')} value={documentRef} maxLength={240} onChangeText={setDocument} />
      <Field label={t('Сумма без НДС')} value={net} keyboardType="decimal-pad" onChangeText={setNet} />
      <Field label={t('Входной НДС')} value={vat} keyboardType="decimal-pad" onChangeText={setVat} />
      {mutation.isError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(mutation.error)}</Text> : null}
    </SheetScrollView>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  page: { padding: spacing.md, gap: spacing.md },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  search: { flexGrow: 1, flexBasis: 220, maxWidth: 320 },
  section: { gap: spacing.sm },
  error: { color: colors.danger },
  muted: { color: colors.textMuted, fontSize: 14 },
  link: { color: colors.primary, fontSize: 14 },
  heading: { color: colors.textPrimary, fontSize: 16, fontWeight: '600', marginTop: spacing.md },
  disclosure: { minHeight: 36, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, minHeight: 44 },
  cell: { width: 150, paddingHorizontal: spacing.sm, paddingVertical: 8, fontSize: 13, color: colors.textPrimary },
  headCell: { color: colors.textMuted },
  actionCell: { width: 100, paddingHorizontal: spacing.sm },
  cards: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  card: { paddingVertical: spacing.sm, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  cardTitle: { fontSize: 15, fontWeight: '500', color: colors.textPrimary },
  cardLine: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  cardLabel: { flex: 1, fontSize: 12, color: colors.textMuted },
  cardValue: { flex: 1.2, fontSize: 13, color: colors.textPrimary, textAlign: 'right', fontVariant: ['tabular-nums'] },
  cardAction: { alignItems: 'flex-start', paddingTop: 2 },
  footer: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
  form: { padding: spacing.md, gap: spacing.md, borderRadius: radius.md },
  value: { fontSize: 14, color: colors.textPrimary },
});
