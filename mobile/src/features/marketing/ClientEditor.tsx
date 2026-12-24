// Port of PWA features/admin/pages/marketing/ClientEditor.tsx: the card of a client.
import React, { useState } from 'react';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { DateField } from '@/components/DateField';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { useGuardedEditorClose } from '@/components/useGuardedEditorClose';
import { financeDay } from '@/features/finance/format';
import { useT } from '@/lib/i18n';
import { WarehouseWorkspace } from '@/screens/admin/WarehouseWorkspace';
import { failure, useSaveClient, type Client, type ClientGroup } from '@/services/api/loyalty';
import { parseIsoDate } from '@/utils/calendarDate';
import { DocumentField, EditorFooter, formStyles, Note } from './formParts';
import { cardText, percentText, validCard } from './loyaltyValues';

export function ClientEditor({ existing, groups, onClose }: { existing?: Client; groups: ClientGroup[]; onClose: () => void }) {
  const t = useT();
  const [initial] = useState(() => ({ name: existing?.name ?? '', cardNumber: cardText(existing?.cardNumber ?? null),
    birthday: existing?.birthday ?? '', comment: existing?.comment ?? '', groupId: existing?.groupId ?? groups.find(({ isDefault }) => isDefault)?.id ?? '' }));
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const save = useSaveClient();
  const guarded = useGuardedEditorClose(JSON.stringify(form) !== JSON.stringify(initial), onClose);
  const own = !!existing?.fromApp;
  const editable = !save.isPending;
  function change(patch: Partial<typeof form>) {
    setError('');
    save.reset();
    setForm((current) => ({ ...current, ...patch }));
  }
  function submit() {
    if (save.isPending) return;
    if (!form.name.trim()) return setError(t('Введите имя клиента'));
    if (form.cardNumber.trim() && !validCard(form.cardNumber.trim())) return setError(t('Номер карты состоит из цифр, не короче четырёх'));
    if (!form.groupId) return setError(t('Выберите группу'));
    save.mutate({ id: existing?.id, input: { name: form.name.trim(), groupId: form.groupId, cardNumber: form.cardNumber.trim() || null,
      birthday: form.birthday || null, comment: form.comment.trim() || null } },
    { onSuccess: () => { guarded.markSaved(); onClose(); } });
  }
  return <WarehouseWorkspace form title={existing ? 'Редактирование клиента' : 'Добавление клиента'} onClose={guarded.close}
    footer={<EditorFooter submitLabel={existing ? 'Сохранить' : 'Добавить'} pending={save.isPending} onSubmit={submit} onClose={guarded.close}
      error={error || failure(save.error)} />}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={formStyles.page}><AnchoredSelectScope>
      <View style={formStyles.form}>
        <DocumentField label="ФИО">
          {own ? <>
            <Text style={formStyles.value}>{form.name}</Text>
            <Note>Имя гость ведёт сам в приложении ordo +.</Note>
          </> : <TextInput accessibilityLabel="ФИО" style={formStyles.input} maxLength={100} value={form.name} editable={editable}
            placeholder="Фамилия и имя" onChangeText={(name) => change({ name })} />}
        </DocumentField>
        <DocumentField label="Номер карты">
          {own ? <Text style={formStyles.value}>{form.cardNumber}</Text> : <>
            <TextInput accessibilityLabel="Номер карты" style={formStyles.input} maxLength={30} value={form.cardNumber} editable={editable}
              keyboardType="numbers-and-punctuation" placeholder="Необязательно" onChangeText={(cardNumber) => change({ cardNumber })} />
            <Note>Своя карта заведения или номер из ordo +: тогда имя подставится из приложения.</Note>
          </>}
        </DocumentField>
        <DocumentField label="Группа">
          <Select title="Группа" value={form.groupId} disabled={!editable} placeholder="Выберите группу"
            options={groups.map((group) => ({ value: group.id, translate: false,
              label: `${group.name} · ${t(group.program === 'bonus' ? 'бонусы' : 'скидка')} ${percentText(group.percent)}` }))}
            onChange={(groupId) => change({ groupId })} />
        </DocumentField>
        <DocumentField label="День рождения">
          <DateField accessibilityLabel={t('День рождения')} value={form.birthday} editable={editable} maximumDate={parseIsoDate(financeDay()) ?? undefined}
            containerStyle={formStyles.date} onChangeText={(birthday) => change({ birthday })} />
        </DocumentField>
        <DocumentField label="Комментарий">
          <TextInput accessibilityLabel="Комментарий" multiline style={[formStyles.input, formStyles.area]} maxLength={500} value={form.comment}
            editable={editable} placeholder="Например, аллергия на орехи" onChangeText={(comment) => change({ comment })} />
        </DocumentField>
      </View>
    </AnchoredSelectScope></ScrollView>
  </WarehouseWorkspace>;
}
