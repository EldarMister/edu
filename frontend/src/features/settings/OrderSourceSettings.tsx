import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/Modal';
import { Toggle } from '@/components/Toggle';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { WorkspacePending } from '../admin/components/WorkspacePending';
import { EditorPage, useEditorDirty } from '../admin/pages/warehouse/EditorPage';
import { DocumentField } from '../admin/pages/warehouse/WarehouseUi';
import { SettingsSection } from './SettingsLayout';

type Source = { id: string; name: string; visibleOnPos: boolean };
type Details = Pick<Source, 'name' | 'visibleOnPos'>;
const path = '/admin/settings/order-sources';
const listKey = ['settings', 'order-sources'];

function useSources() {
  return useQuery({ queryKey: listKey, queryFn: async () => (await api.get<Source[]>(path)).data });
}

function useChangeSource() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (action: { id: string; remove: true } | { id?: string; data: Partial<Details> }) => {
      if ('remove' in action) return api.delete(`${path}/${action.id}`);
      return action.id ? api.patch(`${path}/${action.id}`, action.data) : api.post(path, action.data);
    },
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: listKey }),
      client.invalidateQueries({ queryKey: ['admin', 'order-source-catalog'] }),
      client.invalidateQueries({ queryKey: ['order-sources', 'pos'] }),
    ]),
  });
}

export function OrderSourceSettings({ editable, open }: { editable: boolean; open: (id?: string) => void }) {
  const t = useT();
  const sources = useSources();
  const change = useChangeSource();
  return <SettingsSection title="Источники заказов">
    {sources.isError && <p role="alert" className="text-danger">{apiError(sources.error)}</p>}
    {change.isError && <p role="alert" className="text-danger">{apiError(change.error)}</p>}
    {!!sources.data?.length && <div className="settings-table-wrap">
      <table className="poster-table text-left text-sm">
        <thead><tr><th scope="col">{t('Название')}</th><th scope="col">{t('Отображать на кассе')}</th>{editable && <th/>}</tr></thead>
        <tbody>{sources.data.map(source => <tr key={source.id}>
          <td>{source.name}</td><td><Toggle checked={source.visibleOnPos} disabled={!editable || change.isPending}
            ariaLabel={`${t('Отображать на кассе')} · ${source.name}`}
            onChange={visibleOnPos => change.mutate({ id: source.id, data: { visibleOnPos } })}/></td>
          {editable && <td><button type="button" className="settings-link" disabled={change.isPending}
            onClick={() => open(source.id)}>{t('Редактировать')}</button></td>}
        </tr>)}</tbody>
      </table>
    </div>}
    {editable && <button type="button" className="btn-secondary btn-md mt-2" disabled={change.isPending} onClick={() => open()}>{t('Добавить источник')}</button>}
  </SettingsSection>;
}

export function OrderSourceEditor({ id, editable, close }: { id?: string; editable: boolean; close: () => void }) {
  const t = useT();
  const sources = useSources();
  const source = sources.data?.find(row => row.id === id);
  if (id && sources.isPending) return <WorkspacePending/>;
  if (id && !source) return <EditorPage title={t('Источник заказа')} onClose={close}>
    <p role="alert" className="text-danger">{sources.isError ? apiError(sources.error) : t('Источник заказа не найден')}</p>
  </EditorPage>;
  return <SourceForm key={id ?? 'new'} source={source} editable={editable} close={close}/>;
}

function SourceForm({ source, editable, close }: { source?: Source; editable: boolean; close: () => void }) {
  const t = useT();
  const formId = useId();
  const [name, setName] = useState(source?.name ?? '');
  const [visible, setVisible] = useState(source?.visibleOnPos ?? true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const change = useChangeSource();
  const dirty = name !== (source?.name ?? '') || visible !== (source?.visibleOnPos ?? true);
  const { markSaved } = useEditorDirty(editable && dirty, save);
  async function save() {
    if (!editable || !name.trim() || change.isPending) return false;
    try {
      await change.mutateAsync({ id: source?.id, data: { name: name.trim(), visibleOnPos: visible } });
      markSaved();
      return true;
    } catch { return false; }
  }
  return <EditorPage title={t(source ? 'Источник заказа' : 'Новый источник заказа')} onClose={() => { if (!change.isPending) close(); }} footer={<div className="flex flex-wrap gap-2">
    {editable && <button type="submit" form={formId} className="btn-primary btn-md" disabled={!dirty || !name.trim() || change.isPending}>{t('Сохранить')}</button>}
    <button type="button" className="btn-secondary btn-md" disabled={change.isPending} onClick={close}>{t('Назад')}</button>
    {editable && source && <button type="button" className="btn-ghost btn-md text-danger" disabled={change.isPending}
      onClick={() => setConfirmDelete(true)}>{t('Удалить')}</button>}
  </div>}>
    <form id={formId} className="settings-source-editor space-y-4" onSubmit={async event => {
      event.preventDefault();
      if (await save()) close();
    }}>
      <DocumentField label={t('Название')}>
        <input className="input w-full" required maxLength={120} disabled={!editable || change.isPending}
          value={name} onChange={event => setName(event.target.value)}/>
      </DocumentField>
      <DocumentField label={t('Отображать на кассе')}>
        <Toggle ariaLabel={t('Отображать на кассе')} checked={visible} disabled={!editable || change.isPending} onChange={setVisible}/>
      </DocumentField>
      {change.isError && <p role="alert" className="text-danger">{apiError(change.error)}</p>}
    </form>
    {confirmDelete && source && <Modal open kind="dialog" manageFocus title={t('Удалить источник заказа?')} dismissible={!change.isPending}
      onClose={() => setConfirmDelete(false)} footer={<div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary btn-md" disabled={change.isPending} onClick={() => setConfirmDelete(false)}>{t('Отмена')}</button>
        <button type="button" className="btn-danger btn-md" disabled={change.isPending} onClick={async () => {
          try {
            await change.mutateAsync({ id: source.id, remove: true });
            markSaved();
            close();
          } catch { setConfirmDelete(false); }
        }}>{t('Удалить')}</button>
      </div>}>
      <p>{source.name}</p>
    </Modal>}
  </EditorPage>;
}
