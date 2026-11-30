import React, { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { Select } from '@/components/Select';
import { View } from '@/components/themed';
import { Alert, Text } from '@/components/typography';
import { Button, Card, Field } from '@/components/ui';
import { apiError } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { useSaveWriteoffReason, useWriteoffReasons, type StockDocument, type StockDocumentReason, type WriteoffReasonOption } from '@/services/api/stockDocuments';
import { colors, spacing } from '@/theme';
import { WarehouseWorkspace } from './WarehouseWorkspace';

export const builtinWriteoffReasons: { value: StockDocumentReason; label: string }[] = [
  { value: 'spoilage', label: 'Порча' }, { value: 'expired', label: 'Просрочка' },
  { value: 'damage', label: 'Брак' }, { value: 'staff_meal', label: 'Питание персонала' },
  { value: 'tasting', label: 'Дегустация' }, { value: 'household', label: 'Хозяйственные нужды' },
  { value: 'other', label: 'Другое' },
];
const addReason = '__add_reason';
export const noWriteoffReason = '__none';

export function useWriteoffReasonOptions(enabled = true, includeArchived = false) {
  const reasons = useWriteoffReasons(enabled, includeArchived);
  return { reasons, options: reasons.data?.map(({ id, label, custom, archived }) => ({
    value: id, label: archived ? `${label} (удалена)` : label, translate: !custom,
  })) ?? builtinWriteoffReasons };
}

export function writeoffReasonLabel(document: Pick<StockDocument, 'reasonLabel' | 'reason'>) {
  return document.reasonLabel ?? builtinWriteoffReasons.find(({ value }) => value === document.reason)?.label ?? 'Без причины';
}

export function writeoffReasonInput(value: string, savedCustomId?: string | null) {
  const builtin = builtinWriteoffReasons.find((reason) => reason.value === value);
  return { reason: builtin?.value ?? null,
    ...(value && !builtin ? { writeoffReasonId: value } : savedCustomId ? { writeoffReasonId: null } : {}) };
}

export function WarehouseWriteoffReasonField({ value, fallbackLabel, onChange, disabled }: {
  value: string; fallbackLabel?: string | null; onChange: (value: string) => void; disabled: boolean;
}) {
  const { canAction, canEditSection } = usePermissions();
  const { reasons, options } = useWriteoffReasonOptions();
  const [showCreate, setShowCreate] = useState(false);
  const retained = value && fallbackLabel && !options.some((option) => option.value === value)
    ? [{ value, label: fallbackLabel, translate: false }] : [];
  const allowCreate = canEditSection('warehouse') && canAction('warehouseSettings');
  return <>
    <Select title="Причина списания" value={value} disabled={disabled}
      options={[{ value: '', label: 'Без причины' }, ...options, ...retained,
        ...(allowCreate ? [{ value: addReason, label: '+ Добавить причину' }] : [])]}
      onChange={(next) => { if (next === addReason) setShowCreate(true); else onChange(next); }} />
    {reasons.isError && <FastPressable accessibilityRole="button" onPress={() => void reasons.refetch()} style={styles.retry}>
      <Text style={styles.error} translate>Повторить загрузку причин</Text>
    </FastPressable>}
    {showCreate && <WriteoffReasonEditor onClose={() => setShowCreate(false)}
      onSaved={(reason) => { onChange(reason.id); setShowCreate(false); }} />}
  </>;
}

/** Name and P&L block of a write-off reason; a sheet from a document, a page from the reasons list. */
export function WriteoffReasonEditor({ reason, page = false, onClose, onSaved }: {
  reason?: WriteoffReasonOption; page?: boolean; onClose: () => void; onSaved: (reason: WriteoffReasonOption) => void;
}) {
  const [name, setName] = useState(reason?.label ?? '');
  const [expense, setExpense] = useState(reason?.expense ?? false);
  const save = useSaveWriteoffReason();
  const title = reason ? 'Редактирование причины списания' : 'Новая причина списания';
  const dirty = name !== (reason?.label ?? '') || expense !== (reason?.expense ?? false);
  function close() {
    if (save.isPending) return;
    if (!page || !dirty) { onClose(); return; }
    Alert.alert('Есть несохранённые изменения', 'Выйти без сохранения?', [
      { text: 'Продолжить', style: 'cancel' }, { text: 'Выйти', style: 'destructive', onPress: onClose },
    ]);
  }
  function submit() {
    if (!name.trim() || save.isPending) return;
    save.mutate({ id: reason?.id, name, expense }, { onSuccess: onSaved });
  }
  const fields = <>
    <Field label="Название" value={name} maxLength={120} editable={!save.isPending} onChangeText={setName} />
    <Text style={styles.label} translate>Учитывать в блоке P&L</Text>
    <View style={styles.radios}>
      {([[false, 'Себестоимость'], [true, 'Расходы']] as const).map(([option, label]) =>
        <FastPressable key={label} accessibilityRole="radio" accessibilityState={{ checked: expense === option, disabled: save.isPending }}
          disabled={save.isPending} onPress={() => setExpense(option)} style={styles.radioRow}>
          <View style={[styles.radio, expense === option && styles.radioChecked]}>{expense === option ? <View style={styles.radioDot} /> : null}</View>
          <Text translate>{label}</Text>
        </FastPressable>)}
    </View>
    {save.isError && <Text accessibilityRole="alert" style={styles.error}>{apiError(save.error)}</Text>}
  </>;
  const actions = <View style={styles.actions}>
    <Button title={save.isPending ? 'Сохранение…' : 'Сохранить'} size="md" disabled={!name.trim() || save.isPending} onPress={submit} />
    <Button title="Отмена" size="md" variant="secondary" disabled={save.isPending} onPress={close} />
  </View>;
  if (page) return <WarehouseWorkspace title={title} onClose={close} footer={actions}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}><Card style={styles.fields}>{fields}</Card></ScrollView>
  </WarehouseWorkspace>;
  return <BottomSheet visible title={title} presentation="center" hideHandle onClose={close} footer={actions}>
    <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.fields}>{fields}</SheetScrollView>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  page: { padding: spacing.md },
  fields: { gap: spacing.sm },
  label: { fontSize: 13, color: colors.textSecondary },
  radios: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 24, rowGap: 8, paddingVertical: 4 },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center' },
  radioChecked: { borderColor: colors.primary },
  radioDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm },
  retry: { minHeight: 28, justifyContent: 'center' },
  error: { color: colors.danger, fontSize: 13 },
});
