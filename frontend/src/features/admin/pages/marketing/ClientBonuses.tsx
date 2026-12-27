import { useId, useState, type FormEvent } from 'react';
import { Modal } from '@/components/Modal';
import { financeMoney, parseMoney } from '../finance/finance-format';
import { failure, useChangeBonuses, type Client } from './loyalty-api';
import { Radios } from './PromotionEditor';

/** Adds or takes bonuses by hand; the reason stays in the client's movements and in the journal. */
export function ClientBonuses({ client, onClose }: { client: Pick<Client, 'id' | 'name' | 'balance'>; onClose: () => void }) {
  const [way, setWay] = useState<'add' | 'take'>('add');
  const [amount, setAmount] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const form = useId();
  const save = useChangeBonuses();
  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) return;
    const sum = parseMoney(amount);
    if (!sum || sum < 0) return setError('Укажите сумму больше нуля');
    if (way === 'take' && sum > client.balance) return setError('У клиента ' + financeMoney(client.balance) + ' бонусами');
    if (comment.trim().length < 2) return setError('Напишите причину');
    save.mutate({ id: client.id, amount: way === 'add' ? sum : -sum, comment: comment.trim() }, { onSuccess: onClose });
  }
  const problem = error || failure(save.error);
  return <Modal open kind="sheet" manageFocus title="Бонусы клиента" onClose={() => { if (!save.isPending) onClose(); }}
    footer={<div className="flex justify-end gap-2">
      <button type="button" className="btn-secondary btn-md" disabled={save.isPending} onClick={onClose}>Отмена</button>
      <button className="btn-primary btn-md" form={form} disabled={save.isPending}>{save.isPending ? 'Сохраняем…' : way === 'add' ? 'Начислить' : 'Списать'}</button>
    </div>}>
    <form id={form} className="grid gap-4 text-sm" onSubmit={submit} noValidate onChange={() => { setError(''); save.reset(); }}>
      <p className="text-text-secondary">{client.name}. Сейчас бонусов: <b className="font-semibold text-text-primary">{financeMoney(client.balance)}</b></p>
      <Radios labels={{ add: 'Начислить', take: 'Списать' }} value={way} onChange={setWay} />
      <label className="grid gap-1.5">Сумма, с
        <input className="input w-full" inputMode="decimal" value={amount} placeholder="0" onChange={(event) => setAmount(event.target.value)} /></label>
      <label className="grid gap-1.5">Причина
        <input className="input w-full" maxLength={200} value={comment} placeholder="Например, извинение за долгое ожидание" onChange={(event) => setComment(event.target.value)} /></label>
      {problem && <p role="alert" className="text-danger">{problem}</p>}
    </form>
  </Modal>;
}
