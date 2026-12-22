// Port of PWA features/admin/pages/CashRegistersPage.tsx: «Персонал → Кассы», the cafe's tills like Poster's.
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { Text } from '@/components/typography';
import { useGuardedEditorClose } from '@/components/useGuardedEditorClose';
import { Button, Field } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useCashRegisters, useRemoveCashRegister, useSaveCashRegister, type CashRegister } from '@/services/api/cashRegisters';
import { colors, fontSize, radius, spacing } from '@/theme';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { RecordCard, RecordMetric, useRecordCards } from './RecordCards';
import { WarehouseDirectoryLink, WarehouseDirectoryTable, WarehouseDirectoryValue, type DirectoryColumn } from './WarehouseDirectoryTable';
import { WarehouseRowIconButton, WarehouseRowMenu } from './WarehouseUiKit';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';

export function CashRegistersPage() {
  const t = useT();
  const query = useCashRegisters();
  const cards = useRecordCards();
  const [editor, setEditor] = useState<{ id?: string } | null>(null);
  const [removeRegister, setRemoveRegister] = useState<CashRegister>();
  const rows = query.data ?? [];
  const register = editor?.id ? rows.find((item) => item.id === editor.id) : undefined;
  const open = (id?: string) => setEditor({ id });
  const name = (item: CashRegister) => <WarehouseDirectoryLink label={item.name} translate={false}
    accessibilityLabel={t('Редактировать кассу') + ': ' + item.name} onPress={() => open(item.id)} />;
  const account = (item: CashRegister) => <WarehouseDirectoryValue muted={!item.accountName}>{item.accountName ?? '—'}</WarehouseDirectoryValue>;
  const shift = (item: CashRegister) => <Text style={[styles.value, { color: item.shiftOpen ? colors.success : colors.textMuted }]} translate>
    {item.shiftOpen ? 'Открыта' : 'Закрыта'}
  </Text>;
  const actions = (item: CashRegister) => <View style={styles.actions}>
    <WarehouseRowIconButton icon="edit" label={t('Редактировать кассу') + ': ' + item.name} onPress={() => open(item.id)} />
    <WarehouseRowMenu label={t('касса') + ' ' + item.name}
      actions={[{ label: 'Удалить', danger: true, disabled: rows.length <= 1 || item.shiftOpen, onAction: () => setRemoveRegister(item) }]} />
  </View>;
  const columns: DirectoryColumn<CashRegister>[] = [
    { key: 'number', title: '#', width: 56, cell: (item) => <WarehouseDirectoryValue muted>{item.number}</WarehouseDirectoryValue> },
    { key: 'name', title: 'Название', width: 240, cell: name },
    { key: 'account', title: 'Денежный ящик', width: 200, cell: account },
    { key: 'shift', title: 'Кассовая смена', width: 160, cell: shift },
    { key: 'actions', width: 96, cell: actions },
  ];

  return <>
    {query.isSuccess ? <WorkspaceHeaderCount count={rows.length} /> : null}
    <WorkspaceHeaderActions>
      <Button title="Добавить" accessibilityLabel="Добавить кассу" size="md" onPress={() => open()} />
    </WorkspaceHeaderActions>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {query.isPending ? <AdminLoadingSkeleton /> : query.isError ? <View style={styles.retry}>
        <Text accessibilityRole="alert" style={styles.error}>{apiError(query.error)}</Text>
        <Button title="Повторить" variant="secondary" size="md" onPress={() => void query.refetch()} />
      </View> : <>
        <Text style={styles.muted} translate>У каждой кассы свой денежный ящик и свои кассовые смены. Какая это касса, выбирают на самом устройстве: «Функции» → «Эта касса». Сотрудники входят как обычно — телефоном и паролем или ПИН-кодом.</Text>
        <View style={styles.table}>
          {cards ? rows.map((item, index) => <RecordCard key={item.id} first={index === 0} title={name(item)} trailing={actions(item)}>
            <RecordMetric label="#" translateLabel={false} value={item.number} />
            <RecordMetric label="Кассовая смена">{shift(item)}</RecordMetric>
            <RecordMetric label="Денежный ящик" wide>{account(item)}</RecordMetric>
          </RecordCard>) : <WarehouseDirectoryTable columns={columns} rows={rows} />}
          {!rows.length ? <Text style={[styles.muted, styles.empty]} translate>Кассы не найдены</Text> : null}
        </View>
      </>}
    </ScrollView>
    {editor && (!editor.id || register) ? <RegisterEditor key={register?.id ?? 'new'} register={register} onClose={() => setEditor(null)} /> : null}
    {removeRegister ? <RemoveRegisterDialog register={removeRegister} onClose={() => setRemoveRegister(undefined)} /> : null}
  </>;
}

function RegisterEditor({ register, onClose }: { register?: CashRegister; onClose: () => void }) {
  const t = useT();
  const [name, setName] = useState(register?.name ?? '');
  const guarded = useGuardedEditorClose(name !== (register?.name ?? ''), onClose);
  const save = useSaveCashRegister(register);
  const submit = () => {
    if (save.isPending) return;
    save.mutate(name, { onSuccess: () => { guarded.markSaved(); onClose(); } });
  };
  const close = () => { if (!save.isPending) guarded.close(); };
  return <BottomSheet visible modal={448} title={register ? 'Редактирование кассы' : 'Добавление кассы'} dismissible={!save.isPending}
    onClose={close} footer={<View style={styles.footer}>
      <Button title="Отмена" variant="secondary" size="md" disabled={save.isPending} onPress={close} />
      <Button title="Сохранить" size="md" disabled={save.isPending} onPress={submit} />
    </View>}>
    <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
      <Field label="Название" value={name} maxLength={60} editable={!save.isPending} onChangeText={setName}
        placeholder={register ? undefined : t('Например, «Касса 2» или «Бар»')} onSubmitEditing={submit} />
      {!register ? <Text style={styles.muted} translate>Для новой кассы создадим отдельный денежный счёт в «Финансы → Счета».</Text> : null}
      {register?.accountName ? <Text style={styles.muted}>{t('Денежный ящик: счёт «{name}».').replace('{name}', register.accountName)}</Text> : null}
      {save.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(save.error)}</Text> : null}
    </SheetScrollView>
  </BottomSheet>;
}

function RemoveRegisterDialog({ register, onClose }: { register: CashRegister; onClose: () => void }) {
  const t = useT();
  const remove = useRemoveCashRegister(register);
  const close = () => { if (!remove.isPending) onClose(); };
  return <BottomSheet visible modal={448} title="Удалить кассу?" dismissible={!remove.isPending} onClose={close}
    footer={<View style={styles.footer}>
      <Button title="Отмена" variant="secondary" disabled={remove.isPending} onPress={close} style={styles.grow} />
      <Button title={remove.isPending ? 'Удаляем…' : 'Удалить'} variant="danger" fontWeight="600" disabled={remove.isPending}
        onPress={() => remove.mutate(undefined, { onSuccess: onClose })} style={styles.grow} />
    </View>}>
    <View style={styles.form}>
      <Text style={styles.text}>{t('Удалить кассу «{name}»? Её смены останутся в истории.').replace('{name}', register.name)}</Text>
      <Text style={styles.text} translate>Устройства, выбравшие эту кассу, будут работать с основной кассой заведения.</Text>
      {remove.isError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(remove.error)}</Text> : null}
    </View>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  table: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, overflow: 'hidden' },
  retry: { gap: spacing.sm, alignItems: 'flex-start' },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  value: { fontSize: 14 },
  muted: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textMuted },
  text: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textSecondary },
  empty: { padding: spacing.lg, textAlign: 'center' },
  form: { gap: spacing.md },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  grow: { flex: 1 },
  error: { fontSize: fontSize.sm, color: colors.danger },
});
