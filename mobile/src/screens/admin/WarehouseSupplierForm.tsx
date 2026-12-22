import React, { useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { Button, Card, Field } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useWarehouseSupplierMutations, type WarehouseSupplier } from '@/services/api/warehouse';
import { colors, spacing } from '@/theme';
import { WarehouseDirectoryField, WarehouseDirectorySection } from './WarehouseDirectoryTable';
import { WarehouseWorkspace } from './WarehouseWorkspace';

const fields = [
  { key: 'name', label: 'Название', maxLength: 160 },
  { key: 'taxId', label: 'ИНН', maxLength: 80 },
  { key: 'phone', label: 'Телефон', maxLength: 80 },
  { key: 'address', label: 'Адрес', maxLength: 500 },
  { key: 'note', label: 'Комментарий', maxLength: 2000 },
] as const;

/** PWA SupplierForm: a page in the directory (`page`), a dialog for «+ Добавить поставщика» in a supply. */
export function WarehouseSupplierForm({ supplier, initialName = '', onSaved, onClose, page = false }: {
  supplier?: WarehouseSupplier;
  initialName?: string;
  onSaved?: (supplier: WarehouseSupplier) => void;
  onClose: () => void;
  page?: boolean;
}) {
  const { canEditSection, canAction } = usePermissions();
  const editable = canEditSection('warehouse') && canAction('warehouseSettings');
  const { save } = useWarehouseSupplierMutations();
  const [form, setForm] = useState({
    name: supplier?.name ?? initialName, taxId: supplier?.taxId ?? '', phone: supplier?.phone ?? '',
    address: supplier?.address ?? '', note: supplier?.note ?? '', email: supplier?.email ?? '', registrationCode: supplier?.registrationCode ?? '',
  });
  const [advanced, setAdvanced] = useState(false);
  const wide = useWindowDimensions().width >= 640;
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
  const title = supplier ? editable ? 'Редактирование поставщика' : 'Поставщик' : 'Новый поставщик';
  const locked = !editable || save.isPending;
  const change = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const footer = editable ? <View style={styles.footer}>
    <Button title="Сохранить" size="md" loading={save.isPending} disabled={!form.name.trim() || !!emailError} onPress={() => void submit()} />
    <Button title="Отмена" size="md" variant="secondary" disabled={save.isPending} onPress={close} />
  </View> : undefined;
  const content = <>
    {fields.map(({ key, label, maxLength }) => {
      const multiline = key === 'address' || key === 'note';
      return <WarehouseDirectoryField key={key} label={label} wide={wide}>
        <Field accessibilityLabel={label} value={form[key]} maxLength={maxLength} editable={!locked} keyboardType={key === 'phone' ? 'phone-pad' : undefined}
          multiline={multiline} style={multiline ? styles.multiline : undefined} onChangeText={change(key)} />
      </WarehouseDirectoryField>;
    })}
    <WarehouseDirectorySection label="Дополнительно" expanded={advanced || !!emailError} onPress={() => setAdvanced(!advanced)} />
    {advanced || emailError ? <>
      <WarehouseDirectoryField label="Электронная почта" wide={wide}>
        <Field accessibilityLabel="Электронная почта" value={form.email} maxLength={254} editable={!locked} keyboardType="email-address"
          autoCapitalize="none" error={editable ? emailError : undefined} onChangeText={change('email')} />
      </WarehouseDirectoryField>
      <WarehouseDirectoryField label="ЕГРПОУ" wide={wide}>
        <Field accessibilityLabel="ЕГРПОУ" value={form.registrationCode} maxLength={80} editable={!locked} onChangeText={change('registrationCode')} />
      </WarehouseDirectoryField>
    </> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </>;
  if (page) return <WarehouseWorkspace title={title} onClose={close} footer={footer}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}><Card style={styles.body}>{content}</Card></ScrollView>
  </WarehouseWorkspace>;
  return <BottomSheet visible presentation="center" hideHandle onClose={close} title={title} footer={footer}>
    <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>{content}</SheetScrollView>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  page: { padding: spacing.md },
  body: { gap: spacing.md },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  multiline: { minHeight: 64, textAlignVertical: 'top' },
  error: { color: colors.danger },
});
