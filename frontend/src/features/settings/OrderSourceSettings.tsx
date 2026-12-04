import { useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/Modal';
import { Toggle } from '@/components/Toggle';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { SettingsSection } from './SettingsLayout';

type Source = { id: string; name: string; visibleOnPos: boolean };
type Draft = Omit<Source, 'id'> & { id?: string };

export function OrderSourceSettings({ editable }: { editable: boolean }) {
  const t = useT();
  const client = useQueryClient();
  const path = '/admin/settings/order-sources';
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const sources = useQuery({
    queryKey: ['settings', 'order-sources'],
    queryFn: async () => (await api.get<Source[]>(path)).data,
  });
  const change = useMutation({
    mutationFn: async ({ record, remove, toggleOnly }: { record: Draft; remove?: boolean; toggleOnly?: boolean }) => {
      const data = { name: record.name.trim(), visibleOnPos: record.visibleOnPos };
      if (!record.id) return api.post(path, data);
      return remove ? api.delete(`${path}/${record.id}`) : api.patch(`${path}/${record.id}`, toggleOnly ? { visibleOnPos: record.visibleOnPos } : data);
    },
    onSuccess: async () => {
      setDraft(null);
      await Promise.all([
        client.invalidateQueries({ queryKey: ['settings', 'order-sources'] }),
        client.invalidateQueries({ queryKey: ['admin', 'order-source-catalog'] }),
        client.invalidateQueries({ queryKey: ['order-sources', 'pos'] }),
      ]);
    },
  });
  function open(record: Draft) {
    change.reset();
    setConfirmDelete(false);
    setDraft(record);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (editable && draft && !change.isPending && (confirmDelete || draft.name.trim())) change.mutate({ record: draft, remove: confirmDelete });
  }

  return <SettingsSection title="Источники заказов">
    {sources.isError && <p role="alert" className="text-danger">{apiError(sources.error)}</p>}
    {!draft && change.isError && <p role="alert" className="text-danger">{apiError(change.error)}</p>}
    {!!sources.data?.length && <div className="settings-table-wrap">
      <table className="poster-table text-left text-sm">
        <thead><tr><th scope="col">{t('Название')}</th><th scope="col">{t('Отображать на кассе')}</th>{editable && <th/>}</tr></thead>
        <tbody>{sources.data.map(source => <tr key={source.id}>
          <td>{source.name}</td><td><Toggle checked={source.visibleOnPos} disabled={!editable || change.isPending}
            ariaLabel={`${t('Отображать на кассе')} · ${source.name}`}
            onChange={visibleOnPos => change.mutate({ record: { ...source, visibleOnPos }, toggleOnly: true })}/></td>
          {editable && <td><button type="button" className="settings-link" disabled={change.isPending} onClick={() => open(source)}>{t('Редактировать')}</button></td>}
        </tr>)}</tbody>
      </table>
    </div>}
    {editable && <button type="button" className="btn-secondary btn-md mt-2" disabled={change.isPending} onClick={() => open({ name: '', visibleOnPos: true })}>{t('Добавить источник')}</button>}
    {editable && draft && createPortal(<Modal open manageFocus dismissible={!change.isPending}
      title={t(confirmDelete ? 'Удалить источник заказа?' : draft.id ? 'Источник заказа' : 'Новый источник заказа')}
      onClose={() => setDraft(null)}>
      <form onSubmit={submit} className="settings-source-editor space-y-4">
        {confirmDelete ? <p className="text-sm">{draft.name}</p> : <>
          <label className="block text-sm">{t('Название')}
            <input data-dialog-initial-focus className="input mt-1 w-full" required maxLength={120} disabled={change.isPending}
              value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })}/>
          </label>
          <label className="settings-check"><input type="checkbox" checked={draft.visibleOnPos} disabled={change.isPending}
            onChange={event => setDraft({ ...draft, visibleOnPos: event.target.checked })}/>{t('Отображать на кассе')}</label>
        </>}
        {change.isError && <p role="alert" className="text-sm text-danger">{apiError(change.error)}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {!confirmDelete && draft.id && <button type="button" className="btn-ghost btn-md mr-auto text-danger" disabled={change.isPending}
            onClick={() => setConfirmDelete(true)}>{t('Удалить')}</button>}
          <button type="button" className="btn-secondary btn-md" disabled={change.isPending} onClick={() => setDraft(null)}>{t('Отмена')}</button>
          <button type="submit" className={confirmDelete ? 'btn-danger btn-md' : 'btn-primary btn-md'}
            disabled={change.isPending || (!confirmDelete && !draft.name.trim())}>{t(confirmDelete ? 'Удалить' : 'Сохранить')}</button>
        </div>
      </form>
    </Modal>, document.body)}
  </SettingsSection>;
}
