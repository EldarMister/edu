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

/** A till of the cafe, like Poster's «Доступ → Кассы»: its login opens the PIN screen on a device of its own. */
export interface CashRegister {
  id: string;
  number: number;
  name: string;
  login: string | null;
  password: string | null;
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
        У каждой кассы свой денежный ящик и свои кассовые смены. Логином и паролем кассы устройство входит
        на экран ПИН-кодов, дальше сотрудники входят своими ПИН-кодами.
      </p>
      <div className="overflow-x-auto">
      <table className="poster-table poster-directory-table poster-catalogue-table w-full min-w-[620px]">
        <colgroup><col style={{ width: 56 }} /><col style={{ width: '30%' }} /><col /><col /><col style={{ width: 96 }} /></colgroup>
        <thead><tr>
          <th scope="col">#</th><th scope="col">Название</th><th scope="col">Логин</th><th scope="col">Пароль</th>
          <th scope="col"><span className="sr-only">Действия</span></th>
        </tr></thead>
        <tbody>{rows.map((item) => <tr key={item.id}>
          <td className="tabular-nums text-text-secondary">{item.number}</td>
          <td>
            <button type="button" className="block max-w-full truncate text-left text-primary" title={item.name}
              onClick={() => openEditor({ type: 'register', id: item.id })}>{item.name}</button>
            {item.shiftOpen && <span className="text-xs text-success">Смена открыта</span>}
          </td>
          <td className={item.login ? '' : 'text-text-muted'}>{item.login ?? 'Не задан'}</td>
          <td className={item.password ? 'font-mono' : 'text-text-muted'}>{item.password ?? '—'}</td>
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

const PASSWORD_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';

function generatePassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => PASSWORD_CHARS[byte % PASSWORD_CHARS.length]).join('');
}

function RegisterEditor({ register, onClose }: { register?: CashRegister; onClose: () => void }) {
  const formId = useId();
  const [name, setName] = useState(register?.name ?? '');
  const [login, setLogin] = useState(register?.login ?? '');
  const [password, setPassword] = useState(register?.password ?? '');
  const { markSaved } = useEditorDirty(name !== (register?.name ?? '') || login !== (register?.login ?? '')
    || password !== (register?.password ?? ''));
  const changed = useRegisterChanges();
  const save = useMutation({
    mutationFn: async () => {
      const body = { name: name.trim() || undefined, login: login.trim(), ...(password ? { password } : {}) };
      return register ? api.patch(`/admin/cash-registers/${register.id}`, body) : api.post('/admin/cash-registers', body);
    },
    onSuccess: async () => { await changed(); markSaved(); onClose(); },
  });
  const needsPassword = !!login.trim() && !password;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending || needsPassword) return;
    save.mutate();
  }
  const close = () => { if (!save.isPending) onClose(); };
  return <Modal open title={register ? 'Редактирование кассы' : 'Добавление кассы'} onClose={close}
    footer={<div className="flex justify-end gap-2">
      <button type="button" className="btn-secondary btn-md" disabled={save.isPending} onClick={close}>Отмена</button>
      <button form={formId} type="submit" className="btn-primary btn-md" disabled={save.isPending || needsPassword}>Сохранить</button>
    </div>}>
    <form id={formId} onSubmit={submit} className="space-y-4">
      <label className="block text-sm font-medium">Название
        <input className="input mt-1.5 w-full" value={name} maxLength={60} disabled={save.isPending}
          placeholder={register ? undefined : 'Например, «Касса 2» или «Бар»'} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="block text-sm font-medium">Логин для входа
        <input className="input mt-1.5 w-full" value={login} maxLength={32} autoComplete="off" autoCapitalize="none" spellCheck={false}
          disabled={save.isPending} onChange={(event) => setLogin(event.target.value.toLowerCase().replace(/\s/g, ''))} />
        <span className="mt-1 block text-xs font-normal text-text-muted">Латинские буквы и цифры, от 3 символов. Пусто — касса без входа по логину</span>
      </label>
      <div className="text-sm font-medium">
        <label htmlFor={formId + '-password'}>Пароль для входа</label>
        <div className="mt-1.5 flex gap-2">
          <input id={formId + '-password'} className="input min-w-0 flex-1 font-mono" value={password} maxLength={32}
            autoComplete="new-password" spellCheck={false} disabled={save.isPending}
            onChange={(event) => setPassword(event.target.value.replace(/\s/g, ''))} />
          <button type="button" className="btn-secondary btn-md shrink-0" disabled={save.isPending}
            onClick={() => setPassword(generatePassword())}>Сгенерировать</button>
        </div>
      </div>
      {!register && <p className="text-sm text-text-muted">Для новой кассы создадим отдельный денежный счёт в «Финансы → Счета».</p>}
      {register?.accountName && <p className="text-sm text-text-muted">Денежный ящик: счёт «{register.accountName}».</p>}
      {needsPassword && <p className="text-sm text-text-muted">Задайте пароль, чтобы касса входила по логину.</p>}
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
  return <Modal open title="Удалить кассу?" onClose={close}
    footer={<div className="flex gap-2">
      <button type="button" className="btn-secondary btn-lg flex-1" disabled={remove.isPending} onClick={close}>Отмена</button>
      <button type="button" className="btn-danger btn-lg flex-1 font-semibold" disabled={remove.isPending}
        onClick={() => remove.mutate()}>{remove.isPending ? 'Удаляем…' : 'Удалить'}</button>
    </div>}>
    <div className="space-y-3 text-sm text-text-secondary">
      <p>Удалить кассу «{register.name}»? Её смены останутся в истории, а логин освободится.</p>
      <p>Устройства, вошедшие под этой кассой, будут работать с основной кассой заведения.</p>
      {remove.isError && <p role="alert" className="text-danger">{apiError(remove.error)}</p>}
    </div>
  </Modal>;
}
