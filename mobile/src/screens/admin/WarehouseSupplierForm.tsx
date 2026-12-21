import React, { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { Button, Field } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useWarehouseSupplierMutations, type WarehouseSupplier } from '@/services/api/warehouse';
import { colors, spacing } from '@/theme';
import { WarehouseDirectorySection } from './WarehouseDirectoryTable';

const fields = [
  { key: 'name', label: 'Название', maxLength: 160 },
  { key: 'taxId', label: 'ИНН', maxLength: 80 },
  { key: 'phone', label: 'Телефон', maxLength: 80 },
  { key: 'address', label: 'Адрес', maxLength: 500 },
  { key: 'note', label: 'Комментарий', maxLength: 2000 },
] as const;

/** PWA SupplierForm: one dialog for the directory and for «+ Добавить поставщика» in a supply. */
export function WarehouseSupplierForm({ supplier, initialName = '', onSaved, onClose }: {
  supplier?: WarehouseSupplier;
  initialName?: string;
  onSaved?: (supplier: WarehouseSupplier) => void;
  onClose: () => void;
}) {
  const { canEditSection, canAction } = usePermissions();
  const editable = canEditSection('warehouse') && canAction('warehouseSettings');
  const { save } = useWarehouseSupplierMutations();
  const [form, setForm] = useState({
    name: supplier?.name ?? initialName, taxId: supplier?.taxId ?? '', phone: supplier?.phone ?? '',
    address: supplier?.address ?? '', note: supplier?.note ?? '', email: supplier?.email ?? '', registrationCode: supplier?.registrationCode ?? '',
  });
  const [advanced, setAdvanced] = useState(false);
  const initial = useRef(JSON.stringify(form));
  const dirty = editable && JSON.stringify(form) !== initial.current;
  const { markSaved, confirmClose } = useEditorDirty(dirty);
  const [error, setError] = useState('');
  const email = form.email.trim();
  const emailError = email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? 'Укажите корректный адрес' : undefined;
  function close() {
    if (save.isPending) return;
    confirmClose(onClose);
  }
  async function submit(stayOpen = false): Promise<boolean> {
    if (!editable || save.isPending || !form.name.trim() || emailError) return false;
    setError('');
    try {
      const saved = await save.mutateAsync({ id: supplier?.id, name: form.name.trim(), taxId: form.taxId.trim() || null,
        phone: form.phone.trim() || null, address: form.address.trim() || null, note: form.note.trim() || null, email: email || null,
        // ЕГРПОУ is sent only when it is set or changed: an older server does not know the field.
        ...(form.registrationCode.trim() || supplier?.registrationCode ? { registrationCode: form.registrationCode.trim() || null } : {}) });
      onSaved?.(saved);
      markSaved();
      if (!stayOpen) onClose();
      return true;
    } catch (cause) {
      setError(apiError(cause));
      return false;
    }
  }
  return <BottomSheet visible presentation="center" hideHandle onClose={close}
    title={supplier ? editable ? 'Редактирование поставщика' : 'Поставщик' : 'Новый поставщик'}
    footer={editable ? <View style={styles.footer}>
      <Button title="Отмена" variant="secondary" style={styles.button} disabled={save.isPending} onPress={close} />
      <Button title="Сохранить" style={styles.button} loading={save.isPending} disabled={!form.name.trim() || !!emailError} onPress={() => void submit()} />
    </View> : undefined}>
    <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
      {fields.map(({ key, label, maxLength }) => {
        const multiline = key === 'address' || key === 'note';
        return <Field key={key} label={label} value={form[key]} maxLength={maxLength} editable={editable && !save.isPending}
          keyboardType={key === 'phone' ? 'phone-pad' : undefined} multiline={multiline} style={multiline ? styles.multiline : undefined}
          onChangeText={(value) => setForm((current) => ({ ...current, [key]: value }))} />;
      })}
      <WarehouseDirectorySection label="Дополнительно" expanded={advanced || !!emailError} onPress={() => setAdvanced(!advanced)} />
      {advanced || emailError ? <Field label="Электронная почта" value={form.email} maxLength={254} editable={editable && !save.isPending}
        keyboardType="email-address" autoCapitalize="none" error={editable ? emailError : undefined}
        onChangeText={(value) => setForm((current) => ({ ...current, email: value }))} /> : null}
      {advanced || emailError ? <Field label="ЕГРПОУ" value={form.registrationCode} maxLength={80} editable={editable && !save.isPending}
        onChangeText={(value) => setForm((current) => ({ ...current, registrationCode: value }))} /> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </SheetScrollView>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  body: { gap: spacing.sm },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  button: { flexGrow: 1, minWidth: 112 },
  multiline: { minHeight: 64, textAlignVertical: 'top' },
  error: { color: colors.danger },
});
