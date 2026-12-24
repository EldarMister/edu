// Port of PWA features/admin/pages/marketing/ClientsPage.tsx: «Маркетинг → Клиенты», everyone with a card — guests of ordo + and those the cafe added itself.
import React, { useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { Button } from '@/components/ui';
import { FinanceRegister, ReportTools } from '@/features/finance/FinanceRegister';
import { FinanceScroll } from '@/features/finance/components';
import { financeMoney } from '@/features/finance/format';
import { shareFinanceWorkbook, useReportOutput } from '@/features/finance/output';
import { registerHtml } from '@/features/finance/register-output';
import { financeWorkbook } from '@/features/finance/workbook';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { ReorderableColumnMenu } from '@/screens/admin/ColumnPopover';
import { ChoiceFilter, MultiChoiceFilter } from '@/screens/admin/FilterDropdown';
import { ToolTextButton } from '@/screens/admin/MenuWorkspaceUi';
import { recordText, useRecordCards } from '@/screens/admin/RecordCards';
import { visibleWarehouseColumns } from '@/screens/admin/WarehouseFilters';
import { WarehouseConfirmDialog, WarehouseRowIconButton, WarehouseRowMenu } from '@/screens/admin/WarehouseUiKit';
import { WarehouseWorkspace } from '@/screens/admin/WarehouseWorkspace';
import { WorkspaceHeaderCount, WorkspaceHeaderProvider } from '@/screens/admin/WorkspaceHeader';
import { WorkspaceSearch } from '@/screens/admin/WorkspaceSearch';
import { failure, useArchiveClient, useClients, type Client } from '@/services/api/loyalty';
import { colors, spacing } from '@/theme';
import { ClientBonuses } from './ClientBonuses';
import { ClientEditor } from './ClientEditor';
import { ClientImport } from './ClientImport';
import { ClientReportPage } from './ClientReportPage';
import {
  clientSheet, COLUMN_KEYS, COLUMNS, DEFAULT_COLUMNS, NO_FILTERS, nextSort, shownClients, shownText, sumOf, VISITS, withGroups,
  type ClientFilters, type ClientRow,
} from './clientList';
import { formStyles, PageState } from './formParts';
import { cardText } from './loyaltyValues';

/** Rows shown at once, the rest by a button (PWA FinanceRegister `limit`); the export and print take them all. */
const PAGE = 100;
type Editor = { type: 'client' | 'report'; id: string } | { type: 'client' | 'trash'; id?: undefined };

/** The rows of a long list, a page at a time. */
function usePages<T>(rows: T[]) {
  const [pages, setPages] = useState(1);
  const t = useT();
  const shown = rows.slice(0, PAGE * pages);
  const left = rows.length - shown.length;
  return { shown, more: left ? <Button title={t('Показать ещё {count} из {total}').replace('{count}', String(Math.min(PAGE, left))).replace('{total}', String(left))}
    variant="secondary" size="md" style={styles.more} onPress={() => setPages(pages + 1)} /> : null };
}

export function ClientsPage() {
  const t = useT();
  const query = useClients();
  const { canAction, canEditSection } = usePermissions();
  const editable = canEditSection('marketing');
  const archive = useArchiveClient();
  const output = useReportOutput();
  const cards = useRecordCards();
  const [saved, saveColumns] = useColumnPreference<string>('loyalty-clients', []);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState({ key: 'name', ascending: true });
  const [editor, setEditor] = useState<Editor | null>(null);
  const [removing, setRemoving] = useState<Client | null>(null);
  const [bonusesOf, setBonusesOf] = useState<Client | null>(null);
  const [importing, setImporting] = useState(false);
  const groups = query.data?.groups;
  const all = useMemo(() => withGroups(query.data?.clients ?? [], query.data?.groups ?? []), [query.data]);
  const rows = useMemo(() => shownClients(all, filters, sort), [all, filters, sort]);
  const { shown, more } = usePages(rows);
  if (!groups) return <PageState query={query} />;

  const filter = (patch: Partial<ClientFilters>) => setFilters((current) => ({ ...current, ...patch }));
  const filtered = !!filters.groups.length || !!filters.search || !!filters.source || !!filters.visit || !!filters.bonus;
  const visible = visibleWarehouseColumns(saved.filter((key) => COLUMN_KEYS.includes(key)), DEFAULT_COLUMNS, COLUMN_KEYS)
    .flatMap((key) => COLUMNS.find((column) => column.key === key) ?? []);
  const sums = { balance: sumOf(rows, 'balance'), total: sumOf(rows, 'totalPaid'), checks: String(sumOf(rows, 'checks')) };
  const report = (id: string) => setEditor({ type: 'report', id });
  const existing = editor?.type === 'client' && editor.id ? all.find(({ id }) => id === editor.id) : undefined;
  const closeEditor = () => setEditor(null);

  async function exportXlsx() {
    const sheet = clientSheet(rows, visible);
    await shareFinanceWorkbook(financeWorkbook('Клиенты', sheet.columns, sheet.rows), 'Клиенты.xlsx');
  }
  function print() {
    const totals: Record<string, string | number> = { name: t('Итого'), ...sums };
    const landscape = visible.length > 6;
    output.print(registerHtml(t('Клиенты'), [visible.map(({ label }) => t(label)), ...rows.map((row) => visible.map((column) => shownText(column, row))),
      visible.map(({ key }) => totals[key] ?? '')], { landscape }), landscape);
  }
  const actions = (row: ClientRow) => editable ? <>
    <WarehouseRowIconButton icon="edit" label={t('Редактировать клиента') + ': ' + row.name} onPress={() => setEditor({ type: 'client', id: row.id })} />
    <WarehouseRowMenu label={t('клиент') + ' ' + row.name} actions={[
      { label: 'Отчёт', onAction: () => report(row.id) },
      { label: 'Изменить бонусы', onAction: () => setBonusesOf(row) },
      { label: 'Удалить', danger: true, onAction: () => { archive.reset(); setRemoving(row); } },
    ]} />
  </> : <WarehouseRowIconButton icon="details" label={t('Отчёт') + ': ' + row.name} onPress={() => report(row.id)} />;

  return <>
    <WorkspaceHeaderCount count={rows.length} />
    <FinanceScroll>
      <FinanceRegister title="Клиенты" columnPreference="loyalty-clients" reportActions={false}
        empty={filtered ? 'Клиенты по этим условиям не найдены'
          : 'Клиентов пока нет. Они появятся, когда гости выберут ваше заведение в ordo + или покажут карту на кассе.'}
        notice={output.error ? <Text accessibilityRole="alert" style={styles.notice}>{output.error}</Text> : null}
        columns={visible.map(({ key, label, width, numeric }) => ({ key, label, width, numeric,
          sort: { ascending: sort.key === key ? sort.ascending : undefined, toggle: () => setSort((current) => nextSort(current, key)) } }))}
        filters={<>
          <WorkspaceSearch value={filters.search} onChange={(search) => filter({ search })} label="Быстрый поиск" placeholder="Имя или карта" />
          <MultiChoiceFilter label="Группа" value={filters.groups} options={groups.map(({ id, name }) => ({ value: id, label: name, translate: false }))}
            onChange={(value) => filter({ groups: value })} />
          <ChoiceFilter label="Откуда" value={filters.source} onChange={(source) => filter({ source })}
            options={[{ value: 'app', label: 'Из приложения ordo +' }, { value: 'cafe', label: 'Добавлены в заведении' }]} />
          <ChoiceFilter label="Визиты" value={filters.visit} options={VISITS} onChange={(visit) => filter({ visit })} />
          <ChoiceFilter label="Бонусы" value={filters.bonus} onChange={(bonus) => filter({ bonus })}
            options={[{ value: 'yes', label: 'Есть бонусы' }, { value: 'no', label: 'Без бонусов' }]} />
        </>}
        tools={<>
          <ReorderableColumnMenu columns={visible.map(({ key }) => key)} available={COLUMN_KEYS} defaults={DEFAULT_COLUMNS}
            label={(key) => COLUMNS.find((column) => column.key === key)?.label ?? key} onChange={(next, reset) => saveColumns(reset ? [] : next)} />
          <ReportTools busy={output.busy} disabled={!rows.length} exportLabel="Экспорт в Excel"
            onExport={canAction('exportReports') ? () => output.exportFile(exportXlsx) : undefined} onPrint={print} />
          {editable ? <>
            <ToolTextButton catalogue icon="import" label="Импорт" onPress={() => setImporting(true)} />
            <ToolTextButton catalogue icon="trash" label="Корзина" onPress={() => setEditor({ type: 'trash' })} />
            <Button title="Добавить" size="md" style={styles.add} onPress={() => setEditor({ type: 'client' })} />
          </> : null}
        </>}
        totals={{ name: { value: 'Итого', translate: true }, balance: { value: financeMoney(sums.balance) },
          total: { value: financeMoney(sums.total) }, checks: { value: sums.checks } }}
        rows={shown.map((row) => ({ id: row.id, action: actions(row), values: Object.fromEntries(visible.map((column) => {
          if (column.key === 'name') return ['name', { value: row.name, display: <View style={styles.name}>
            <FastPressable accessibilityRole="button" onPress={() => report(row.id)} style={styles.nameButton}>
              <Text style={[cards ? recordText.title : styles.nameText, styles.link]}>{row.name}</Text>
            </FastPressable>
            {row.fromApp ? <Text style={styles.source}>ordo +</Text> : null}
          </View> }];
          const text = shownText(column, row);
          return [column.key, { value: text || '—', tone: !text || (column.numeric && !column.value(row)) ? 'muted' as const : undefined }];
        })) }))} />
      {more}
    </FinanceScroll>

    {editor?.type === 'report' && editor.id ? <ClientReportPage key={editor.id} id={editor.id} onClose={closeEditor} /> : null}
    {editor?.type === 'client' ? !editor.id || existing
      ? <ClientEditor key={editor.id ?? 'new'} existing={existing} groups={groups} onClose={closeEditor} />
      : <WarehouseWorkspace form title="Клиенты" onClose={closeEditor}>
        <View style={formStyles.page}>
          <FastPressable accessibilityRole="button" onPress={closeEditor}>
            <Text style={formStyles.link} translate>Вернуться к списку клиентов</Text>
          </FastPressable>
        </View>
      </WarehouseWorkspace> : null}
    {editor?.type === 'trash' ? <ClientTrash rows={all.filter(({ archived }) => archived)} onClose={closeEditor} /> : null}
    {bonusesOf ? <ClientBonuses client={bonusesOf} onClose={() => setBonusesOf(null)} /> : null}
    {importing ? <ClientImport groups={groups} onClose={() => setImporting(false)} /> : null}
    {removing ? <WarehouseConfirmDialog title="Удалить клиента?" pending={archive.isPending} error={archive.error} onClose={() => setRemoving(null)}
      onConfirm={() => archive.mutate({ id: removing.id, archived: true }, { onSuccess: () => setRemoving(null) })}>
      <Text style={formStyles.dialogText}>{t('Клиент «{name}» попадёт в корзину вместе с бонусами: его карту нельзя будет применить на кассе. Оттуда клиента можно восстановить.')
        .replace('{name}', removing.name)}</Text>
    </WarehouseConfirmDialog> : null}
  </>;
}

function ClientTrash({ rows, onClose }: { rows: ClientRow[]; onClose: () => void }) {
  const t = useT();
  const editable = usePermissions().canEditSection('marketing');
  const restore = useArchiveClient();
  const { shown, more } = usePages(rows);
  // A header of its own: the register inside must not take the actions of the list under this page.
  return <WarehouseWorkspace title="Корзина клиентов" onClose={onClose}><WorkspaceHeaderProvider><FinanceScroll>
    <FinanceRegister title="Удалённые клиенты" reportActions={false} empty="Корзина клиентов пуста" actionWidth={130}
      columns={[{ key: 'name', label: 'ФИО', width: 230 }, { key: 'card', label: 'Номер карты' }, { key: 'balance', label: 'Бонусы', numeric: true }]}
      rows={shown.map((row) => ({ id: row.id, values: { name: { value: row.name }, card: { value: cardText(row.cardNumber) || '—' },
        balance: { value: financeMoney(row.balance) } },
        action: editable ? <FastPressable accessibilityRole="button" accessibilityLabel={t('Восстановить') + ' ' + row.name} disabled={restore.isPending}
          hitSlop={8} onPress={() => restore.mutate({ id: row.id, archived: false })}>
          <Text style={styles.link} translate>Восстановить</Text>
        </FastPressable> : undefined }))} />
    {restore.error ? <Text accessibilityRole="alert" style={formStyles.error}>{failure(restore.error)}</Text> : null}
    {more}
  </FinanceScroll></WorkspaceHeaderProvider></WarehouseWorkspace>;
}

const styles = StyleSheet.create({
  add: { height: 36 },
  more: { alignSelf: 'center', marginVertical: spacing.xs },
  notice: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, fontSize: 14, color: colors.danger },
  name: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 },
  nameButton: { flexShrink: 1 },
  nameText: { fontSize: 15, lineHeight: 21, fontWeight: '500' },
  link: { color: colors.primary },
  source: { fontSize: 12, color: colors.textMuted },
});
