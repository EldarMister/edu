// Port of PWA features/admin/pages/marketing/ClientBonuses.tsx.
import React, { useState } from 'react';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { financeMoney, parseMoney } from '@/features/finance/format';
import { useT } from '@/lib/i18n';
import { DialogButtons, MenuDialog } from '@/screens/admin/MenuWorkspaceUi';
import { failure, useChangeBonuses, type Client } from '@/services/api/loyalty';
import { dialogStyles, formStyles, Radios } from './formParts';

/** Adds or takes bonuses by hand; the reason stays in the client's movements and in the journal. */
export function ClientBonuses({ client, onClose }: { client: Pick<Client, 'id' | 'name' | 'balance'>; onClose: () => void }) {
  const t = useT();
  const [way, setWay] = useState<'add' | 'take'>('add');
  const [amount, setAmount] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const save = useChangeBonuses();
  const editable = !save.isPending;
  function change(apply: () => void) {
    setError('');
    save.reset();
    apply();
  }
  function submit() {
    if (save.isPending) return;
    const sum = parseMoney(amount);
    if (!sum || sum < 0) return setError(t('Укажите сумму больше нуля'));
    if (way === 'take' && sum > client.balance) return setError(t('У клиента {amount} бонусами').replace('{amount}', financeMoney(client.balance)));
    if (comment.trim().length < 2) return setError(t('Напишите причину'));
    save.mutate({ id: client.id, amount: way === 'add' ? sum : -sum, comment: comment.trim() }, { onSuccess: onClose });
  }
  const problem = error || failure(save.error);
  return <MenuDialog title="Бонусы клиента" dismissible={editable} onClose={() => { if (editable) onClose(); }} footer={<View style={dialogStyles.footer}>
    <DialogButtons>
      <Button title="Отмена" variant="secondary" size="md" disabled={!editable} onPress={onClose} />
      <Button title={save.isPending ? 'Сохраняем…' : way === 'add' ? 'Начислить' : 'Списать'} size="md" disabled={!editable} onPress={submit} />
    </DialogButtons>
  </View>}>
    <Text style={dialogStyles.text}>{client.name}. <Text translate>Сейчас бонусов:</Text> <Text style={dialogStyles.strong}>{financeMoney(client.balance)}</Text></Text>
    <Radios labels={{ add: 'Начислить', take: 'Списать' }} value={way} disabled={!editable} onChange={(value) => change(() => setWay(value))} />
    <View style={dialogStyles.field}>
      <Text style={formStyles.text} translate>Сумма, с</Text>
      <TextInput accessibilityLabel="Сумма, с" style={formStyles.input} keyboardType="decimal-pad" value={amount} placeholder="0" editable={editable}
        onChangeText={(value) => change(() => setAmount(value))} />
    </View>
    <View style={dialogStyles.field}>
      <Text style={formStyles.text} translate>Причина</Text>
      <TextInput accessibilityLabel="Причина" style={formStyles.input} maxLength={200} value={comment} editable={editable}
        placeholder="Например, извинение за долгое ожидание" onChangeText={(value) => change(() => setComment(value))} />
    </View>
    {problem ? <Text accessibilityRole="alert" style={formStyles.error}>{problem}</Text> : null}
  </MenuDialog>;
}
