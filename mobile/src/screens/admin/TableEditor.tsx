import React, { useState } from 'react';
import { Share, StyleSheet, useWindowDimensions } from 'react-native';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { Select } from '@/components/Select';
import { Button, Loading, Toggle } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { useTableChanges, useTableMutations, type AdminHall, type AdminTableItem } from '@/services/api/admin';
import { colors, fontSize, radius, spacing } from '@/theme';
import type { FloorPlanTable } from '@/types';
import { layoutFloorTables, tableLabel } from '@/utils/floorPlan';

const SHAPES: { value: FloorPlanTable['shape']; label: string }[] = [
  { value: 'rectangle', label: 'Прямоугольная' },
  { value: 'round', label: 'Круглая' },
];

/** Port of PWA components/TableEditor.tsx: create, copy or edit a table with its map shape and change history. */
export function TableEditor({ hall, table, copy, onClose }: {
  hall: AdminHall;
  table: AdminTableItem | null;
  copy?: AdminTableItem;
  onClose: () => void;
}) {
  const t = useT();
  const wide = useWindowDimensions().width >= 640;
  const { create, update } = useTableMutations();
  const push = useNotifications((s) => s.push);
  const [tab, setTab] = useState<'general' | 'history'>('general');
  const [number, setNumber] = useState(table ? String(table.number) : '');
  const [name, setName] = useState(table?.name ?? (copy ? tableLabel(copy).slice(0, 32) + ' · копия' : ''));
  const [seats, setSeats] = useState(String(table?.seats ?? copy?.seats ?? 2));
  const [isActive, setIsActive] = useState(table?.isActive ?? true);
  const saved = hall.floorPlan?.find(({ tableId }) => tableId === (table?.id ?? copy?.id));
  const [shape, setShape] = useState<FloorPlanTable['shape']>(saved?.shape ?? 'rectangle');
  const [label, setLabel] = useState(table ? saved?.label ?? '' : '');
  const [error, setError] = useState('');
  const pending = create.isPending || update.isPending;

  // No clipboard module in the app: the system share sheet offers «Copy»; the UUID text is also selectable.
  async function copyId(id: string) {
    try {
      await Share.share({ message: id });
    } catch {
      setError('Не удалось скопировать UUID');
    }
  }

  async function submit() {
    if (pending) return;
    setError('');
    const positive = (value: string) => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 2147483647;
    if (!positive(seats) || (number !== '' && !positive(number)) || (table && number === '')) {
      setError(t('Заполните поле корректным целым числом'));
      return;
    }
    const draftId = table?.id ?? 'draft-table';
    const base = layoutFloorTables(table ? hall.tables : [...hall.tables, { id: draftId }], hall.floorPlan)
      .find(({ tableId }) => tableId === draftId);
    const placement = base && (shape !== base.shape || label.trim() !== (base.label ?? ''))
      ? { x: base.x, y: base.y, width: base.width, height: base.height, shape, label, version: hall.floorPlanVersion ?? 0 }
      : undefined;
    const values = { number: number === '' ? undefined : Number(number), name: name.trim() || null, seats: Number(seats), placement };
    try {
      if (table) await update.mutateAsync({ id: table.id, ...values, isActive });
      else await create.mutateAsync({ hallId: hall.id, ...values });
      push({ message: table ? 'Стол обновлён' : 'Стол добавлен', type: 'success', at: new Date().toISOString() });
      onClose();
    } catch (failure) {
      setError(apiError(failure));
    }
  }

  const field = (caption: string, control: React.ReactNode) => <View style={[styles.field, wide && styles.fieldWide]}>
    <Text style={[styles.label, wide && styles.labelWide]} translate>{caption}</Text>
    <View style={styles.control}>{control}</View>
  </View>;

  return <BottomSheet visible onClose={() => { if (!pending) onClose(); }} expanded
    title={table ? 'Изменение стола' : copy ? 'Копирование стола' : 'Новый стол'} panelStyle={{ maxWidth: 704 }}
    headerContent={table ? <View style={styles.tabs} accessibilityLabel={t('Данные стола')}>
      {(['general', 'history'] as const).map((key) => <FastPressable key={key} disabled={pending} onPress={() => setTab(key)}
        accessibilityRole="button" accessibilityState={{ selected: tab === key }} style={[styles.tab, tab === key && styles.tabActive]}>
        <Text style={[styles.tabText, tab === key && styles.tabTextActive]} translate>{key === 'general' ? 'Общее' : 'История изменений'}</Text>
      </FastPressable>)}
    </View> : undefined}
    footer={<View style={styles.footer}>
      <Button title={tab === 'general' ? 'Отмена' : 'Закрыть'} variant="secondary" size="md" disabled={pending} onPress={onClose} />
      {tab === 'general' ? <Button title={table ? 'Сохранить' : 'Добавить стол'} size="md" loading={pending} onPress={() => void submit()} /> : null}
    </View>}>
    {tab === 'history' && table ? <TableHistory tableId={table.id} /> : <View style={styles.form}>
      {table ? field('UUID', <View style={styles.uuidRow}>
        <Text style={styles.uuid} selectable>{table.id}</Text>
        <Button title="Копировать" variant="secondary" size="md" onPress={() => void copyId(table.id)} />
      </View>) : null}
      {field('Название стола', <TextInput style={styles.input} value={name} maxLength={40} onChangeText={setName}
        placeholder={table ? tableLabel({ number: table.number }) : 'Например, У окна'} placeholderTextColor={colors.textLight} />)}
      {field('Номер стола', <TextInput style={styles.input} value={number} onChangeText={(value) => setNumber(value.replace(/\D/g, ''))}
        keyboardType="number-pad" maxLength={10} placeholder="Автоматически" placeholderTextColor={colors.textLight} />)}
      {field('Форма стола', <Select title="Форма стола" value={shape} options={SHAPES} onChange={setShape} />)}
      {field('Количество мест', <TextInput style={styles.input} value={seats} onChangeText={(value) => setSeats(value.replace(/\D/g, ''))}
        keyboardType="number-pad" maxLength={10} />)}
      {field('Подпись на карте', <TextInput style={styles.input} value={label} maxLength={30} onChangeText={setLabel}
        placeholder="Как в названии стола" placeholderTextColor={colors.textLight} />)}
      {table ? <View style={[styles.activeRow, wide && { marginLeft: 156 }]}>
        <Toggle checked={isActive} onChange={setIsActive} accessibilityLabel="Стол активен" />
        <Text style={styles.activeText} translate>Стол активен</Text>
      </View> : null}
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
    </View>}
  </BottomSheet>;
}

const HISTORY_FIELDS: Record<string, string> = {
  name: 'Название', number: 'Номер', seats: 'Места', shape: 'Форма', label: 'Подпись на карте', isActive: 'Статус',
};
const historyDate = (value: string) => new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bishkek' })
  .format(new Date(value));

function historyValue(key: string, value: unknown) {
  if (typeof value === 'boolean') return value ? 'Активен' : 'Отключён';
  if (key === 'shape') return SHAPES.find((shape) => shape.value === value)?.label ?? '—';
  return String(value ?? '—');
}

function TableHistory({ tableId }: { tableId: string }) {
  const query = useTableChanges(tableId);
  if (query.isPending) return <Loading />;
  if (query.isError) return <View style={{ gap: spacing.sm }}>
    <Text style={styles.error} accessibilityRole="alert">{apiError(query.error)}</Text>
    <Button title="Повторить" variant="secondary" size="md" onPress={() => void query.refetch()} />
  </View>;
  if (!query.data.length) return <Text style={styles.muted} translate>За последние 7 дней изменений нет</Text>;
  return <View>
    {query.data.map(({ id, description, createdAt, userName, oldValue, newValue }, index) => <View key={id}
      style={[styles.change, index > 0 && styles.changeBorder]}>
      <View style={styles.changeHead}>
        <Text style={styles.changeTitle}>{description}</Text>
        <Text style={styles.muted}>{historyDate(createdAt)}</Text>
      </View>
      {userName ? <Text style={styles.muted}>{userName}</Text> : null}
      {Object.entries(newValue ?? {}).filter(([key]) => Object.prototype.hasOwnProperty.call(HISTORY_FIELDS, key)).map(([key, value]) =>
        <View key={key} style={styles.changeRow}>
          <Text style={styles.changeKey} translate>{HISTORY_FIELDS[key]}</Text>
          <Text style={styles.changeValue}>
            {oldValue && key in oldValue ? historyValue(key, oldValue[key]) + ' → ' : ''}{historyValue(key, value)}
          </Text>
        </View>)}
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: 20, paddingHorizontal: spacing.lg },
  tab: { paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: colors.primary },
  tabText: { fontSize: 14, fontWeight: '500', color: colors.textSecondary },
  tabTextActive: { color: colors.primary },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  form: { gap: spacing.md, paddingVertical: spacing.sm },
  field: { gap: 4 },
  fieldWide: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { fontSize: 14, fontWeight: '500', color: colors.textSecondary },
  labelWide: { width: 144 },
  control: { flex: 1, minWidth: 0 },
  input: { height: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md,
    fontSize: fontSize.base, color: colors.textPrimary, backgroundColor: colors.white },
  uuidRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  uuid: { flex: 1, minWidth: 0, fontSize: 12, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: colors.background,
    color: colors.textPrimary, fontFamily: 'monospace' },
  activeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  activeText: { fontSize: 14, color: colors.textSecondary },
  error: { fontSize: 14, color: colors.danger },
  muted: { fontSize: 14, color: colors.textMuted, paddingVertical: 4 },
  change: { gap: 8, paddingVertical: 12 },
  changeBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  changeHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12, rowGap: 4 },
  changeTitle: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  changeRow: { flexDirection: 'row', gap: 8 },
  changeKey: { width: 144, fontSize: 14, color: colors.textSecondary },
  changeValue: { flex: 1, minWidth: 0, fontSize: 14, color: colors.textPrimary },
});
