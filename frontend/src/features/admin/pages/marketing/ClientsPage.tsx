import { useMemo, useState } from 'react';
import { usePermissions } from '@/hooks/usePermissions';
import { ChoiceFilter, MultiChoiceFilter, multiFilterValues } from '../../components/FilterDropdown';
import { IconImport, IconTrash } from '../../components/icons';
import { RowActionButton, RowActions, RowActionsMenu } from '../../components/RowActions';
import { FinanceRegister, type RegisterColumn } from '../finance/FinanceRegister';
import { financeMoney } from '../finance/finance-format';
import { WorkspaceHeaderCount } from '../WorkspaceHeader';
import { WorkspaceSearch } from '../WorkspaceSearch';
import { EditorPage } from '../warehouse/EditorPage';
import { RemoveDirectoryEntry } from '../warehouse/RemoveDirectoryEntry';
import { OrderSource } from '../warehouse/SourceDocumentModal';
import { QueryState } from '../warehouse/WarehouseUi';
import { useEditorRoute, usePageFilters } from '../warehouse/workspace-route';
import { ClientBonuses } from './ClientBonuses';
import { ClientEditor } from './ClientEditor';
import { ClientImport } from './ClientImport';
import { ClientReportPage } from './ClientReportPage';
import { cardText, failure, percentText, useArchiveClient, useClients, type Client } from './loyalty-api';

const DAY = 86_400_000;
const dayFormat = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Bishkek', dateStyle: 'short' });
export const dayText = (value: string | null) => value ? dayFormat.format(new Date(value)) : '—';

type Row = Client & { group: string; percent: number };
const VISITS = [
  { value: '30', label: 'Были за 30 дней' }, { value: 'lost30', label: 'Не были больше 30 дней' },
  { value: 'lost90', label: 'Не были больше 90 дней' }, { value: 'never', label: 'Ещё не покупали' },
];
function visited(client: Client, filter: string) {
  if (!filter) return true;
  if (filter === 'never') return !client.lastVisitAt;
  if (!client.lastVisitAt) return false;
  const days = (Date.now() - +new Date(client.lastVisitAt)) / DAY;
  return filter === '30' ? days <= 30 : days > (filter === 'lost30' ? 30 : 90);
}

/** What a column holds: `value` sorts the list and goes to the export, `text` is shown and printed. */
const COLUMNS: { key: string; label: string; width?: number; numeric?: boolean; value: (row: Row) => string | number; text?: (row: Row) => string }[] = [
  { key: 'name', label: 'ФИО', width: 230, value: (row) => row.name },
  { key: 'card', label: 'Номер карты', width: 130, value: (row) => row.cardNumber ?? '', text: (row) => cardText(row.cardNumber) },
  { key: 'phone', label: 'Телефон', width: 150, value: (row) => row.phone ?? '' },
  { key: 'group', label: 'Группа', width: 160, value: (row) => row.group },
  { key: 'percent', label: '%', width: 80, numeric: true, value: (row) => row.percent, text: (row) => percentText(row.percent) },
  { key: 'balance', label: 'Бонусы', width: 120, numeric: true, value: (row) => row.balance, text: (row) => financeMoney(row.balance) },
  { key: 'total', label: 'Сумма покупок', width: 140, numeric: true, value: (row) => row.totalPaid, text: (row) => financeMoney(row.totalPaid) },
  { key: 'checks', label: 'Чеков', width: 90, numeric: true, value: (row) => row.checks, text: (row) => String(row.checks) },
  { key: 'visit', label: 'Последний визит', width: 140, value: (row) => row.lastVisitAt ?? '', text: (row) => dayText(row.lastVisitAt) },
  { key: 'created', label: 'Дата добавления', width: 140, value: (row) => row.createdAt, text: (row) => dayText(row.createdAt) },
  { key: 'birthday', label: 'День рождения', width: 140, value: (row) => row.birthday ?? '', text: (row) => row.birthday?.split('-').reverse().join('.') ?? '—' },
  { key: 'comment', label: 'Комментарий', width: 200, value: (row) => row.comment ?? '' },
];
const DEFAULT_COLUMNS = ['name', 'card', 'phone', 'group', 'percent', 'balance', 'total'];

/** «Клиенты»: everyone with a card — guests of ordo + and those the cafe added itself. */
export function ClientsPage() {
  const query = useClients();
  const { editor, openEditor, closeEditor } = useEditorRoute();
  const { canEditSection, canSection } = usePermissions();
  const editable = canEditSection('marketing');
  const archive = useArchiveClient();
  const [filters, setFilters] = usePageFilters({ clientSearch: '', clientGroup: '', clientSource: '', clientVisit: '', clientBonus: '' });
  const [sort, setSort] = useState({ key: 'name', ascending: true });
  const [removing, setRemoving] = useState<Client | null>(null);
  const [bonusesOf, setBonusesOf] = useState<Client | null>(null);
  const [importing, setImporting] = useState(false);
  const groups = query.data?.groups;
  const all = useMemo<Row[]>(() => {
    const byId = new Map((groups ?? []).map((group) => [group.id, group]));
    return (query.data?.clients ?? []).map((client) => ({ ...client, group: byId.get(client.groupId)?.name ?? '—', percent: byId.get(client.groupId)?.percent ?? 0 }));
  }, [query.data, groups]);
  if (!groups) return <QueryState pending={query.isPending} error={query.error} />;

  if (editor?.type === 'clientReport' && editor.id) {
    return editor.itemId && canSection('orders') ? <OrderSource id={editor.itemId} onClose={closeEditor} />
      : <ClientReportPage key={editor.id} id={editor.id} onClose={closeEditor}
          onCheck={canSection('orders') ? (itemId) => openEditor({ type: 'clientReport', id: editor.id, itemId }) : undefined} />;
  }
  if (editor?.type === 'client' && editable) {
    const existing = all.find(({ id }) => id === editor.id);
    if (!editor.id || existing) return <ClientEditor key={editor.id ?? 'new'} existing={existing} groups={groups} onClose={closeEditor} />;
  }
  if (editor?.type === 'clientTrash') return <ClientTrash rows={all.filter(({ archived }) => archived)} onClose={closeEditor} />;
  if (editor) return <button className="text-primary" onClick={closeEditor}>Вернуться к списку клиентов</button>;

  const text = filters.clientSearch.trim().toLocaleLowerCase('ru'), digits = text.replace(/\D/g, '').replace(/^0/, '');
  const chosen = multiFilterValues(filters.clientGroup);
  const present = all.filter(({ archived }) => !archived);
  const column = COLUMNS.find(({ key }) => key === sort.key) ?? COLUMNS[0];
  const rows = present.filter((row) => (!text || row.name.toLocaleLowerCase('ru').includes(text)
      || (digits.length > 2 && [row.cardNumber, row.phone].some((value) => value?.replace(/\D/g, '').includes(digits))))
    && (!chosen.length || chosen.includes(row.groupId))
    && (!filters.clientSource || row.fromApp === (filters.clientSource === 'app'))
    && (!filters.clientBonus || row.balance > 0 === (filters.clientBonus === 'yes'))
    && visited(row, filters.clientVisit))
    .sort((a, b) => {
      const [left, right] = [column.value(a), column.value(b)];
      const order = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right), 'ru');
      return (sort.ascending ? order : -order) || a.name.localeCompare(b.name, 'ru');
    });
  const sum = (key: 'balance' | 'totalPaid' | 'checks') => Math.round(rows.reduce((total, row) => total + row[key], 0) * 100) / 100;
  const filtered = Object.values(filters).some(Boolean);
  const report = (id: string) => openEditor({ type: 'clientReport', id });

  async function exportXlsx(visible: RegisterColumn[]) {
    const [{ financeWorkbook }, { downloadWarehouseWorkbook }] = await Promise.all([import('../finance/finance-workbook'), import('../warehouse/stock-documents-api')]);
    const chosenColumns = visible.flatMap(({ key }) => COLUMNS.find((item) => item.key === key) ?? []);
    const book = financeWorkbook('Клиенты', chosenColumns.map(({ label, numeric, width = 100 }) => ({ label, width: Math.round(width / 7),
      format: numeric ? '# ##0.##' : undefined })), rows.map((row) => chosenColumns.map((item) => ['visit', 'created', 'birthday'].includes(item.key)
      ? item.text!(row).replace('—', '') : item.value(row))));
    downloadWarehouseWorkbook(book, 'Клиенты.xlsx');
  }

  return <>
    <WorkspaceHeaderCount count={rows.length} />
    <FinanceRegister title="Клиенты" columnPreference="loyalty-clients" defaultColumns={DEFAULT_COLUMNS} exportXlsx={exportXlsx} limit={100}
      empty={filtered ? 'Клиенты по этим условиям не найдены' : 'Клиентов пока нет. Они появятся, когда гости выберут ваше заведение в ordo + или покажут карту на кассе.'}
      columns={COLUMNS.map(({ key, label, width, numeric }) => ({ key, label, width, numeric,
        sort: { ascending: sort.key === key ? sort.ascending : undefined,
          // Figures and dates are looked at from the largest and the latest.
          toggle: () => setSort({ key, ascending: sort.key === key ? !sort.ascending : !(numeric || key === 'visit' || key === 'created') }) } }))}
      filters={<>
        <WorkspaceSearch value={filters.clientSearch} onChange={(clientSearch) => setFilters({ clientSearch })} label="Быстрый поиск" placeholder="Имя, карта или телефон" />
        <MultiChoiceFilter label="Группа" value={filters.clientGroup} options={groups.map(({ id, name }) => ({ value: id, label: name }))}
          onChange={(clientGroup) => setFilters({ clientGroup })} />
        <ChoiceFilter label="Откуда" value={filters.clientSource} onChange={(clientSource) => setFilters({ clientSource })}
          options={[{ value: 'app', label: 'Из приложения ordo +' }, { value: 'cafe', label: 'Добавлены в заведении' }]} />
        <ChoiceFilter label="Визиты" value={filters.clientVisit} options={VISITS} onChange={(clientVisit) => setFilters({ clientVisit })} />
        <ChoiceFilter label="Бонусы" value={filters.clientBonus} onChange={(clientBonus) => setFilters({ clientBonus })}
          options={[{ value: 'yes', label: 'Есть бонусы' }, { value: 'no', label: 'Без бонусов' }]} />
      </>}
      tools={editable && <>
        <button type="button" className="workspace-tool" title="Импорт" onClick={() => setImporting(true)}>
          <IconImport aria-hidden="true" /><span className="catalogue-action-label">Импорт</span></button>
        <button type="button" className="workspace-tool" title="Корзина" onClick={() => openEditor({ type: 'clientTrash' })}>
          <IconTrash aria-hidden="true" /><span className="catalogue-action-label">Корзина</span></button>
        <button type="button" className="btn-primary btn-md" onClick={() => openEditor({ type: 'client' })}>Добавить</button>
      </>}
      totals={{ name: { value: 'Итого' }, balance: { value: sum('balance'), display: financeMoney(sum('balance')) },
        total: { value: sum('totalPaid'), display: financeMoney(sum('totalPaid')) }, checks: { value: String(sum('checks')) } }}
      rows={rows.map((row) => ({ id: row.id, values: Object.fromEntries(COLUMNS.map((item) => {
        const shown = item.text?.(row) ?? String(item.value(row));
        if (item.key === 'name') return [item.key, { value: row.name, display: <div className="flex flex-wrap items-center gap-x-2">
          <button type="button" className="text-left font-medium text-primary hover:underline" onClick={() => report(row.id)}>{row.name}</button>
          {row.fromApp && <span className="text-xs text-text-muted" title="Гость приложения ordo +">ordo +</span>}
        </div> }];
        return [item.key, { value: shown, display: !shown || (item.numeric && !item.value(row)) ? <span className="text-text-muted">{shown || '—'}</span> : shown }];
      })), action: <RowActions>
        {!editable && <RowActionButton kind="view" hint="Отчёт" label={'Отчёт: ' + row.name} onClick={() => report(row.id)} />}
        {editable && <RowActionButton kind="edit" label={'Редактировать клиента: ' + row.name} onClick={() => openEditor({ type: 'client', id: row.id })} />}
        {editable && <RowActionsMenu label={'клиент ' + row.name} actions={[
          { label: 'Отчёт', onAction: () => report(row.id) },
          { label: 'Изменить бонусы', onAction: () => setBonusesOf(row) },
          { label: 'Удалить', danger: true, onAction: () => { archive.reset(); setRemoving(row); } },
        ]} />}
      </RowActions> }))} />
    {bonusesOf && <ClientBonuses client={bonusesOf} onClose={() => setBonusesOf(null)} />}
    {importing && <ClientImport groups={groups} onClose={() => setImporting(false)} />}
    {removing && <RemoveDirectoryEntry title="Удалить клиента?" pending={archive.isPending} error={archive.error} onClose={() => setRemoving(null)}
      onRemove={() => archive.mutate({ id: removing.id, archived: true }, { onSuccess: () => setRemoving(null) })}>
      Клиент «{removing.name}» попадёт в корзину вместе с бонусами: его карту нельзя будет применить на кассе. Оттуда клиента можно восстановить.
    </RemoveDirectoryEntry>}
  </>;
}

function ClientTrash({ rows, onClose }: { rows: Row[]; onClose: () => void }) {
  const editable = usePermissions().canEditSection('marketing');
  const restore = useArchiveClient();
  return <EditorPage title="Корзина клиентов" onClose={onClose}>
    <FinanceRegister title="Удалённые клиенты" filters={null} reportActions={false} empty="Корзина клиентов пуста" limit={100}
      columns={[{ key: 'name', label: 'ФИО', width: '34%' }, { key: 'card', label: 'Номер карты' }, { key: 'phone', label: 'Телефон' },
        { key: 'balance', label: 'Бонусы', numeric: true }, { key: 'restore', label: '', width: 130 }]}
      rows={rows.map((row) => ({ id: row.id, values: { name: { value: row.name }, card: { value: cardText(row.cardNumber) || '—' }, phone: { value: row.phone ?? '—' },
        balance: { value: financeMoney(row.balance) },
        restore: { value: null, display: editable && <button type="button" className="text-primary hover:underline" disabled={restore.isPending}
          aria-label={'Восстановить ' + row.name} onClick={() => restore.mutate({ id: row.id, archived: false })}>Восстановить</button> } } }))} />
    {restore.error && <p role="alert" className="py-2 text-sm text-danger">{failure(restore.error)}</p>}
  </EditorPage>;
}
