import { useId, useState, type FormEvent } from 'react';
import { DatePicker } from '@/components/DatePicker';
import { Select } from '@/components/Select';
import { financeDay } from '../finance/finance-format';
import { EditorPage, useEditorDirty } from '../warehouse/EditorPage';
import { DocumentField } from '../warehouse/WarehouseUi';
import { cardText, failure, percentText, useSaveClient, type Client, type ClientGroup } from './loyalty-api';

export function ClientEditor({ existing, groups, onClose }: { existing?: Client; groups: ClientGroup[]; onClose: () => void }) {
  const [initial] = useState(() => ({ name: existing?.name ?? '', cardNumber: cardText(existing?.cardNumber ?? null), phone: existing?.phone ?? '',
    birthday: existing?.birthday ?? '', comment: existing?.comment ?? '', groupId: existing?.groupId ?? groups.find(({ isDefault }) => isDefault)?.id ?? '' }));
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const id = useId();
  const save = useSaveClient();
  const { markSaved } = useEditorDirty(JSON.stringify(form) !== JSON.stringify(initial));
  const own = !!existing?.fromApp;
  function change(patch: Partial<typeof form>) {
    setError('');
    save.reset();
    setForm((current) => ({ ...current, ...patch }));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) return;
    if (!form.name.trim()) return setError('Введите имя клиента');
    if (form.cardNumber.trim() && !/^[\d\s-]{4,30}$/.test(form.cardNumber.trim())) return setError('Номер карты состоит из цифр, не короче четырёх');
    if (!form.groupId) return setError('Выберите группу');
    save.mutate({ id: existing?.id, input: { name: form.name.trim(), groupId: form.groupId, cardNumber: form.cardNumber.trim() || null,
      phone: form.phone.trim() || null, birthday: form.birthday || null, comment: form.comment.trim() || null } },
    { onSuccess: () => { markSaved(); onClose(); } });
  }
  const problem = error || failure(save.error);
  return <EditorPage title={existing ? 'Редактирование клиента' : 'Добавление клиента'} onClose={onClose}
    footer={<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <button className="btn-primary btn-md min-w-32 font-semibold" form={id} disabled={save.isPending}>{save.isPending ? 'Сохраняем…' : existing ? 'Сохранить' : 'Добавить'}</button>
      <button type="button" className="btn-ghost btn-md" onClick={onClose}>Отмена</button>
      {problem && <p role="alert" className="min-w-0 grow text-sm text-danger">{problem}</p>}
    </div>}>
    <form id={id} onSubmit={submit} noValidate>
      <fieldset className="poster-form min-w-0 pt-2" disabled={save.isPending}>
        <DocumentField label="ФИО">
          {own ? <p className="py-2 text-sm">{form.name}<span className="mt-1 block text-xs text-text-muted">Имя гость ведёт сам в приложении ordo +.</span></p>
            : <input className="input w-full" maxLength={100} value={form.name} placeholder="Фамилия и имя" onChange={(event) => change({ name: event.target.value })} />}
        </DocumentField>
        <DocumentField label="Номер карты">
          {own ? <p className="py-2 text-sm tabular-nums">{form.cardNumber}</p> : <>
            <input className="input w-full tabular-nums" inputMode="numeric" maxLength={30} value={form.cardNumber} placeholder="Необязательно"
              onChange={(event) => change({ cardNumber: event.target.value })} />
            <span className="mt-1 block text-xs text-text-muted">Своя карта заведения или номер из ordo +: тогда имя подставится из приложения.</span>
          </>}
        </DocumentField>
        <DocumentField label="Телефон">
          <input className="input w-full" type="tel" inputMode="tel" maxLength={30} value={form.phone} placeholder="0555 123 456" onChange={(event) => change({ phone: event.target.value })} />
        </DocumentField>
        <DocumentField label="Группа">
          <Select ariaLabel="Группа" className="w-full" value={form.groupId} disabled={save.isPending} placeholder="Выберите группу"
            options={groups.map((group) => ({ value: group.id, label: `${group.name} · ${group.program === 'bonus' ? 'бонусы' : 'скидка'} ${percentText(group.percent)}` }))}
            onChange={(groupId) => change({ groupId })} />
        </DocumentField>
        <DocumentField label="День рождения">
          <DatePicker className="input w-full" containerClassName="w-[200px] max-w-full" aria-label="День рождения" value={form.birthday} max={financeDay()}
            disabled={save.isPending} onChange={(birthday) => change({ birthday })} />
        </DocumentField>
        <DocumentField label="Комментарий">
          <textarea className="input min-h-20 w-full py-2" maxLength={500} value={form.comment} placeholder="Например, аллергия на орехи"
            onChange={(event) => change({ comment: event.target.value })} />
        </DocumentField>
      </fieldset>
    </form>
  </EditorPage>;
}
