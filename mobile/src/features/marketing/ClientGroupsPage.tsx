// Port of PWA features/admin/pages/marketing/ClientGroupsPage.tsx: «Маркетинг → Группы клиентов».
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { useGuardedEditorClose } from '@/components/useGuardedEditorClose';
import { Button } from '@/components/ui';
import { FinanceScroll } from '@/features/finance/components';
import { FinanceRegister } from '@/features/finance/FinanceRegister';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { recordText, useRecordCards } from '@/screens/admin/RecordCards';
import { WarehouseConfirmDialog, WarehouseRowIconButton, WarehouseRowMenu } from '@/screens/admin/WarehouseUiKit';
import { WarehouseWorkspace } from '@/screens/admin/WarehouseWorkspace';
import { WorkspaceHeaderCount } from '@/screens/admin/WorkspaceHeader';
import { failure, programLabels, useClientGroups, useRemoveGroup, useSaveGroup, type ClientGroup, type Program } from '@/services/api/loyalty';
import { colors } from '@/theme';
import { DocumentField, EditorFooter, formStyles, Note, NumberUnit, PageState, Radios, Toggle } from './formParts';
import { parsePercent, percentText } from './loyaltyValues';

/** What the guests of a group get — a share of the check in bonuses or a discount. `create` opens a new group at once. */
export function ClientGroupsPage({ create = false }: { create?: boolean } = {}) {
  const t = useT();
  const query = useClientGroups();
  const cards = useRecordCards();
  const editable = usePermissions().canEditSection('marketing');
  const remove = useRemoveGroup();
  const [editor, setEditor] = useState<{ id?: string } | null>(create ? {} : null);
  const [removing, setRemoving] = useState<ClientGroup | null>(null);
  const groups = query.data;
  if (!groups) return <PageState query={query} />;
  const existing = editor?.id ? groups.find(({ id }) => id === editor.id) : undefined;
  const closeEditor = () => setEditor(null);

  return <>
    <WorkspaceHeaderCount count={groups.length} />
    <FinanceScroll>
      <FinanceRegister title="Группы клиентов" columnPreference="loyalty-groups" empty="Групп пока нет"
        columns={[
          { key: 'name', label: 'Название', width: 260 },
          { key: 'program', label: 'Программа лояльности', width: 210 },
          { key: 'percent', label: '%', width: 110, numeric: true },
          { key: 'clients', label: 'Клиентов', width: 120, numeric: true },
        ]}
        tools={editable ? <Button title="Добавить" size="md" style={styles.add} onPress={() => setEditor({})} /> : null}
        rows={groups.map((group) => ({ id: group.id, values: {
          name: { value: group.name, display: <View style={styles.name}>
            {editable ? <FastPressable accessibilityRole="button" style={styles.nameButton} onPress={() => setEditor({ id: group.id })}>
              <Text style={[cards ? recordText.title : styles.nameText, styles.link]}>{group.name}</Text>
            </FastPressable> : <Text style={cards ? recordText.title : styles.nameText}>{group.name}</Text>}
            {group.isDefault ? <Text style={styles.small} translate>Для новых клиентов</Text> : null}
          </View> },
          program: { value: programLabels[group.program], translate: true },
          percent: { value: percentText(group.percent) },
          clients: { value: String(group.clients), tone: group.clients ? undefined : 'muted' },
        }, action: editable ? <>
          <WarehouseRowIconButton icon="edit" label={t('Редактировать группу') + ': ' + group.name} onPress={() => setEditor({ id: group.id })} />
          <WarehouseRowMenu label={t('группа') + ' ' + group.name} actions={[{ label: 'Удалить', danger: true, disabled: group.isDefault || group.clients > 0,
            onAction: () => { remove.reset(); setRemoving(group); } }]} />
        </> : undefined }))} />
      <Text style={[formStyles.muted, styles.about]} translate>У каждого клиента одна группа. От неё зависит, что он получает: процент чека бонусами или скидку. Удалить можно группу без клиентов.</Text>
    </FinanceScroll>
    {editor ? editable && (!editor.id || existing) ? <GroupEditor key={editor.id ?? 'new'} existing={existing} onClose={closeEditor} />
      : <WarehouseWorkspace form title="Группы клиентов" onClose={closeEditor}>
        <View style={formStyles.page}>
          <FastPressable accessibilityRole="button" onPress={closeEditor}>
            <Text style={formStyles.link} translate>Вернуться к группам клиентов</Text>
          </FastPressable>
        </View>
      </WarehouseWorkspace> : null}
    {removing ? <WarehouseConfirmDialog title="Удалить группу?" pending={remove.isPending} error={remove.error} onClose={() => setRemoving(null)}
      onConfirm={() => remove.mutate(removing.id, { onSuccess: () => setRemoving(null) })}>
      <Text style={formStyles.dialogText}>{t('Группа «{name}» исчезнет из списка и из условий перехода между группами.').replace('{name}', removing.name)}</Text>
    </WarehouseConfirmDialog> : null}
  </>;
}

function GroupEditor({ existing, onClose }: { existing?: ClientGroup; onClose: () => void }) {
  const t = useT();
  const [initial] = useState({ name: existing?.name ?? '', program: existing?.program ?? 'bonus' as Program,
    percent: String(existing?.percent ?? 5).replace('.', ','), isDefault: existing?.isDefault ?? false });
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const save = useSaveGroup();
  const guarded = useGuardedEditorClose(JSON.stringify(form) !== JSON.stringify(initial), onClose);
  const disabled = save.isPending;
  function change(patch: Partial<typeof form>) {
    setError('');
    save.reset();
    setForm((current) => ({ ...current, ...patch }));
  }
  function submit() {
    if (disabled) return;
    const percent = parsePercent(form.percent);
    if (!form.name.trim()) return setError(t('Введите название группы'));
    if (percent == null) return setError(t('Укажите процент от 0 до 100'));
    save.mutate({ ...form, name: form.name.trim(), percent, id: existing?.id }, { onSuccess: () => { guarded.markSaved(); onClose(); } });
  }
  const bonus = form.program === 'bonus';
  return <WarehouseWorkspace form title={existing ? 'Редактирование группы' : 'Добавление группы'} onClose={guarded.close}
    footer={<EditorFooter submitLabel={existing ? 'Сохранить' : 'Добавить'} pending={disabled} onSubmit={submit} onClose={guarded.close}
      error={error || failure(save.error)} />}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={formStyles.page}>
      <View style={formStyles.form}>
        <DocumentField label="Название">
          <TextInput accessibilityLabel="Название" style={formStyles.input} maxLength={60} value={form.name} editable={!disabled}
            placeholder="Например, Постоянные гости" onChangeText={(name) => change({ name })} />
        </DocumentField>
        <DocumentField label="Программа лояльности">
          <Radios labels={programLabels} value={form.program} disabled={disabled} onChange={(program) => change({ program })} />
          <Note>{bonus ? 'Клиент копит бонусы и оплачивает ими часть следующих чеков.' : 'Клиент сразу получает скидку от суммы чека.'}</Note>
        </DocumentField>
        <DocumentField label={bonus ? 'Начислять бонусами' : 'Скидка'}>
          <NumberUnit label="Процент" value={form.percent} unit="%" disabled={disabled} onChange={(percent) => change({ percent })} />
          <Note>{bonus ? 'От суммы, которую клиент заплатил деньгами. На часть чека, оплаченную бонусами, новые бонусы не начисляются.'
            : 'На блюда без другой скидки: скидки не складываются.'}</Note>
        </DocumentField>
        <DocumentField label="Новые клиенты">
          <Toggle label="Попадают в эту группу" checked={form.isDefault} disabled={disabled || existing?.isDefault} onChange={(isDefault) => change({ isDefault })} />
          {existing?.isDefault ? <Note>Чтобы сменить её, включите это в другой группе.</Note> : null}
        </DocumentField>
      </View>
    </ScrollView>
  </WarehouseWorkspace>;
}

const styles = StyleSheet.create({
  add: { height: 36 },
  name: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 },
  nameButton: { flexShrink: 1 },
  nameText: { fontSize: 15, lineHeight: 21, fontWeight: '500', color: colors.textPrimary },
  link: { color: colors.primary },
  small: { fontSize: 12, color: colors.textMuted },
  about: { maxWidth: 672 },
});
