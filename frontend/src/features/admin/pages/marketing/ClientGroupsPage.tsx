import { useId, useState, type FormEvent } from 'react';
import { usePermissions } from '@/hooks/usePermissions';
import { RowActionButton, RowActions, RowActionsMenu } from '../../components/RowActions';
import { FinanceRegister } from '../finance/FinanceRegister';
import { WorkspaceHeaderCount } from '../WorkspaceHeader';
import { EditorPage, useEditorDirty } from '../warehouse/EditorPage';
import { RemoveDirectoryEntry } from '../warehouse/RemoveDirectoryEntry';
import { DocumentField, QueryState } from '../warehouse/WarehouseUi';
import { useEditorRoute } from '../warehouse/workspace-route';
import { failure, percentText, programLabels, useClientGroups, useRemoveGroup, useSaveGroup, type ClientGroup, type Program } from './loyalty-api';
import { Radios } from './PromotionEditor';
import { parsePercent } from './loyalty-values';

/** «Группы клиентов»: what the guests of a group get — a share of the check in bonuses or a discount. */
export function ClientGroupsPage() {
  const query = useClientGroups();
  const { editor, openEditor, closeEditor } = useEditorRoute();
  const editable = usePermissions().canEditSection('marketing');
  const remove = useRemoveGroup();
  const [removing, setRemoving] = useState<ClientGroup | null>(null);
  const groups = query.data;
  if (!groups) return <QueryState pending={query.isPending} error={query.error} />;
  if (editor?.type === 'clientGroup') {
    const existing = groups.find(({ id }) => id === editor.id);
    if (!editable || (editor.id && !existing)) return <button className="text-primary" onClick={closeEditor}>Вернуться к группам клиентов</button>;
    return <GroupEditor key={editor.id ?? 'new'} existing={existing} onClose={closeEditor} />;
  }
  return <>
    <WorkspaceHeaderCount count={groups.length} />
    <FinanceRegister title="Группы клиентов" columnPreference="loyalty-groups" filters={null} empty="Групп пока нет"
      columns={[
        { key: 'name', label: 'Название', width: '34%' },
        { key: 'program', label: 'Программа лояльности', width: '28%' },
        { key: 'percent', label: '%', numeric: true },
        { key: 'clients', label: 'Клиентов', numeric: true },
      ]}
      tools={editable && <button type="button" className="btn-primary btn-md" onClick={() => openEditor({ type: 'clientGroup' })}>Добавить</button>}
      rows={groups.map((group) => ({ id: group.id, values: {
        name: { value: group.name, display: <div className="flex flex-wrap items-center gap-x-2">
          {editable ? <button type="button" className="text-left font-medium text-primary hover:underline"
            onClick={() => openEditor({ type: 'clientGroup', id: group.id })}>{group.name}</button> : group.name}
          {group.isDefault && <span className="text-xs text-text-muted">Для новых клиентов</span>}
        </div> },
        program: { value: programLabels[group.program] },
        percent: { value: percentText(group.percent) },
        clients: { value: String(group.clients), display: <span className={group.clients ? undefined : 'text-text-muted'}>{group.clients}</span> },
      }, action: editable && <RowActions>
        <RowActionButton kind="edit" label={'Редактировать группу: ' + group.name} onClick={() => openEditor({ type: 'clientGroup', id: group.id })} />
        <RowActionsMenu label={'группа ' + group.name} actions={[{ label: 'Удалить', danger: true, disabled: group.isDefault || group.clients > 0,
          onAction: () => { remove.reset(); setRemoving(group); } }]} />
      </RowActions> }))} />
    <p className="mt-4 max-w-2xl text-sm leading-relaxed text-text-muted">
      У каждого клиента одна группа. От неё зависит, что он получает: процент чека бонусами или скидку. Удалить можно группу без клиентов.
    </p>
    {removing && <RemoveDirectoryEntry title="Удалить группу?" pending={remove.isPending} error={remove.error} onClose={() => setRemoving(null)}
      onRemove={() => remove.mutate(removing.id, { onSuccess: () => setRemoving(null) })}>
      Группа «{removing.name}» исчезнет из списка и из условий перехода между группами.
    </RemoveDirectoryEntry>}
  </>;
}

function GroupEditor({ existing, onClose }: { existing?: ClientGroup; onClose: () => void }) {
  const [initial] = useState({ name: existing?.name ?? '', program: existing?.program ?? 'bonus' as Program,
    percent: String(existing?.percent ?? 5).replace('.', ','), isDefault: existing?.isDefault ?? false });
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const id = useId();
  const save = useSaveGroup();
  const { markSaved } = useEditorDirty(JSON.stringify(form) !== JSON.stringify(initial));
  function change(patch: Partial<typeof form>) {
    setError('');
    save.reset();
    setForm((current) => ({ ...current, ...patch }));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) return;
    const percent = parsePercent(form.percent);
    if (!form.name.trim()) return setError('Введите название группы');
    if (percent == null) return setError('Укажите процент от 0 до 100');
    save.mutate({ ...form, name: form.name.trim(), percent, id: existing?.id }, { onSuccess: () => { markSaved(); onClose(); } });
  }
  const problem = error || failure(save.error);
  return <EditorPage title={existing ? 'Редактирование группы' : 'Добавление группы'} onClose={onClose}
    footer={<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <button className="btn-primary btn-md min-w-32 font-semibold" form={id} disabled={save.isPending}>{save.isPending ? 'Сохраняем…' : existing ? 'Сохранить' : 'Добавить'}</button>
      <button type="button" className="btn-ghost btn-md" onClick={onClose}>Отмена</button>
      {problem && <p role="alert" className="min-w-0 grow text-sm text-danger">{problem}</p>}
    </div>}>
    <form id={id} onSubmit={submit} noValidate>
      <fieldset className="poster-form min-w-0 pt-2" disabled={save.isPending}>
        <DocumentField label="Название">
          <input className="input w-full" maxLength={60} value={form.name} placeholder="Например, Постоянные гости" onChange={(event) => change({ name: event.target.value })} />
        </DocumentField>
        <DocumentField label="Программа лояльности">
          <Radios labels={programLabels} value={form.program} onChange={(program) => change({ program })} />
          <span className="mt-1 block text-xs text-text-muted">{form.program === 'bonus'
            ? 'Клиент копит бонусы и оплачивает ими часть следующих чеков.' : 'Клиент сразу получает скидку от суммы чека.'}</span>
        </DocumentField>
        <DocumentField label={form.program === 'bonus' ? 'Начислять бонусами' : 'Скидка'}>
          <span className="poster-number-unit">
            <input className="input min-w-0" aria-label="Процент" inputMode="decimal" value={form.percent} onChange={(event) => change({ percent: event.target.value })} />
            <span>%</span>
          </span>
          <span className="mt-1 block text-xs text-text-muted">{form.program === 'bonus'
            ? 'От суммы, которую клиент заплатил деньгами. На часть чека, оплаченную бонусами, новые бонусы не начисляются.'
            : 'На блюда без другой скидки: скидки не складываются.'}</span>
        </DocumentField>
        <DocumentField label="Новые клиенты">
          <label className="flex min-h-9 items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-primary" checked={form.isDefault}
            disabled={existing?.isDefault} onChange={(event) => change({ isDefault: event.target.checked })} />Попадают в эту группу</label>
          {existing?.isDefault && <span className="mt-1 block text-xs text-text-muted">Чтобы сменить её, отметьте это в другой группе.</span>}
        </DocumentField>
      </fieldset>
    </form>
  </EditorPage>;
}
