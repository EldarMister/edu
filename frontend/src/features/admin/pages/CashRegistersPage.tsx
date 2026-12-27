import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/Modal';
import { api, apiError } from '@/lib/api';
import { RowActionButton, RowActions, RowActionsMenu } from '../components/RowActions';
import { QueryState } from './warehouse/WarehouseUi';
import { useEditorRoute } from './warehouse/workspace-route';
import { useEditorDirty } from './warehouse/EditorPage';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { cashShiftKey, financeKey } from './finance/api';

/** A till of the cafe: its own drawer and cash shifts; a device picks the till it is in the till's «Функции». */
export interface CashRegister {
  id: string;
  number: number;
  name: string;
  shiftOpen: boolean;
  accountName: string | null;
}

const registersKey = ['admin', 'cash-registers'] as const;

export function useCashRegisters(enabled = true) {
  return useQuery({
    queryKey: registersKey, enabled,
    queryFn: async () => (await api.get<CashRegister[]>('/admin/cash-registers')).data,
  });
}

function useRegisterChanges() {
  const client = useQueryClient();
  return () => Promise.all([
    client.invalidateQueries({ queryKey: registersKey }),
    client.invalidateQueries({ queryKey: cashShiftKey }),
    client.invalidateQueries({ queryKey: financeKey }),
  ]);
}

export function CashRegistersPage() {
  const query = useCashRegisters();
  const { editor, openEditor, closeEditor } = useEditorRoute();
  const [removeRegister, setRemoveRegister] = useState<CashRegister>();
  const editing = editor?.type === 'register';
  const register = editing ? query.data?.find((item) => item.id === editor.id) : undefined;
  const rows = query.data ?? [];
  return <QueryState pending={query.isPending} error={query.error}>
    <div className="poster-directory-surface">
      <WorkspaceHeaderCount count={rows.length} />
      <WorkspaceHeaderActions>
        <button type="button" aria-label="Добавить кассу" className="btn-primary btn-md"
          onClick={() => openEditor({ type: 'register' })}>Добавить</button>
      </WorkspaceHeaderActions>
      <p className="mb-3 text-sm text-text-muted">
        У каждой кассы свой денежный ящик и свои кассовые смены. Какая это касса, выбирают на самом устройстве:
        «Функции» → «Эта касса». Сотрудники входят как обычно — телефоном и паролем или ПИН-кодом.
      </p>
      <div className="overflow-x-auto">
      <table className="poster-table poster-directory-table poster-catalogue-table w-full min-w-[620px]">
        <colgroup><col style={{ width: 56 }} /><col style={{ width: '34%' }} /><col /><col /><col style={{ width: 96 }} /></colgroup>
        <thead><tr>
          <th scope="col">#</th><th scope="col">Название</th><th scope="col">Денежный ящик</th><th scope="col">Кассовая смена</th>
          <th scope="col"><span className="sr-only">Действия</span></th>
        </tr></thead>
        <tbody>{rows.map((item) => <tr key={item.id}>
          <td className="tabular-nums text-text-secondary">{item.number}</td>
          <td>
            <button type="button" className="block max-w-full truncate text-left text-primary" title={item.name}
              onClick={() => openEditor({ type: 'register', id: item.id })}>{item.name}</button>
          </td>
          <td className={item.accountName ? '' : 'text-text-muted'}>{item.accountName ?? '—'}</td>
          <td className={item.shiftOpen ? 'text-success' : 'text-text-muted'}>{item.shiftOpen ? 'Открыта' : 'Закрыта'}</td>
          <td><RowActions>
            <RowActionButton kind="edit" label={`Редактировать кассу: ${item.name}`}
              onClick={() => openEditor({ type: 'register', id: item.id })} />
            <RowActionsMenu label={`касса ${item.name}`} actions={[{
              label: 'Удалить', danger: true, disabled: rows.length <= 1 || item.shiftOpen, onAction: () => setRemoveRegister(item),
            }]} />
          </RowActions></td>
        </tr>)}
        {!rows.length && <tr><td colSpan={5} className="poster-directory-empty text-center text-text-muted">Кассы не найдены</td></tr>}
        </tbody>
      </table>
      </div>
    </div>
    {editing && (!editor.id || register) && <RegisterEditor key={register?.id ?? 'new'} register={register} onClose={closeEditor} />}
    {removeRegister && <RemoveRegisterDialog register={removeRegister} onClose={() => setRemoveRegister(undefined)} />}
  </QueryState>;
}

function RegisterEditor({ register, onClose }: { register?: CashRegister; onClose: () => void }) {
  const formId = useId();
  const [name, setName] = useState(register?.name ?? '');
  const { markSaved } = useEditorDirty(name !== (register?.name ?? ''));
  const changed = useRegisterChanges();
  const save = useMutation({
    mutationFn: async () => {
      const body = { name: name.trim() || undefined };
      return register ? api.patch(`/admin/cash-registers/${register.id}`, body) : api.post('/admin/cash-registers', body);
    },
    onSuccess: async () => { await changed(); markSaved(); onClose(); },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) return;
    save.mutate();
  }
  const close = () => { if (!save.isPending) onClose(); };
  return <Modal open kind="sheet" title={register ? 'Редактирование кассы' : 'Добавление кассы'} onClose={close}
    footer={<div className="flex justify-end gap-2">
      <button type="button" className="btn-secondary btn-md" disabled={save.isPending} onClick={close}>Отмена</button>
      <button form={formId} type="submit" className="btn-primary btn-md" disabled={save.isPending}>Сохранить</button>
    </div>}>
    <form id={formId} onSubmit={submit} className="space-y-4">
      <label className="block text-sm font-medium">Название
        <input className="input mt-1.5 w-full" value={name} maxLength={60} disabled={save.isPending}
          placeholder={register ? undefined : 'Например, «Касса 2» или «Бар»'} onChange={(event) => setName(event.target.value)} />
      </label>
      {!register && <p className="text-sm text-text-muted">Для новой кассы создадим отдельный денежный счёт в «Финансы → Счета».</p>}
      {register?.accountName && <p className="text-sm text-text-muted">Денежный ящик: счёт «{register.accountName}».</p>}
      {save.error && <p role="alert" className="text-danger">{apiError(save.error)}</p>}
    </form>
  </Modal>;
}

function RemoveRegisterDialog({ register, onClose }: { register: CashRegister; onClose: () => void }) {
  const changed = useRegisterChanges();
  const remove = useMutation({
    mutationFn: () => api.delete(`/admin/cash-registers/${register.id}`),
    onSuccess: async () => { await changed(); onClose(); },
  });
  const close = () => { if (!remove.isPending) onClose(); };
  return <Modal open kind="dialog" title="Удалить кассу?" onClose={close}
    footer={<div className="flex gap-2">
      <button type="button" className="btn-secondary btn-lg flex-1" disabled={remove.isPending} onClick={close}>Отмена</button>
      <button type="button" className="btn-danger btn-lg flex-1 font-semibold" disabled={remove.isPending}
        onClick={() => remove.mutate()}>{remove.isPending ? 'Удаляем…' : 'Удалить'}</button>
    </div>}>
    <div className="space-y-3 text-sm text-text-secondary">
      <p>Удалить кассу «{register.name}»? Её смены останутся в истории.</p>
      <p>Устройства, выбравшие эту кассу, будут работать с основной кассой заведения.</p>
      {remove.isError && <p role="alert" className="text-danger">{apiError(remove.error)}</p>}
    </div>
  </Modal>;
}
