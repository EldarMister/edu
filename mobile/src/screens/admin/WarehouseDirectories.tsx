import React, { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Select, type SelectOption } from '@/components/Select';
import { ScrollView, View } from '@/components/themed';
import { Alert, Text } from '@/components/typography';
import { Button, Card, EmptyState, Field, Loading } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import {
  useWarehousePackageMutations, useWarehousePackages, useWarehouseSupplierMutations, useWarehouseSuppliers,
  type WarehousePackage, type WarehouseSupplier,
} from '@/services/api/warehouse';
import { ALL_UNITS, UNIT_OPTIONS, unitTypeOf, type UnitCode } from '@/services/api/warehouseUnits';
import { colors, fontSize, radius, spacing } from '@/theme';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { WarehouseFilters } from './WarehouseFilters';
import { WarehouseRowIconButton, WarehouseRowMenu } from './WarehouseUiKit';
import { WarehouseSupplierForm } from './WarehouseSupplierForm';
import { useSupplierSettlements } from '@/services/api/warehousePurchasing';
import { balanceMoney } from '@/utils/warehouseBalance';
import {
  WarehouseDirectoryField, WarehouseDirectoryLink, WarehouseDirectorySearch, WarehouseDirectorySection,
  WarehouseDirectorySort, WarehouseDirectoryTable, WarehouseDirectoryUnavailable, WarehouseDirectoryValue, type DirectoryColumn,
} from './WarehouseDirectoryTable';

type DirectoryItem = { id: string; name: string; isActive: boolean };

const filterUnits: SelectOption<UnitCode | ''>[] = [
  { value: '', label: 'Ед. измерения' },
  ...UNIT_OPTIONS,
];
function useDirectoryFilters() {
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState(false);
  const [ascending, setAscending] = useState(true);

  function rows<T extends DirectoryItem>(items: T[], text: (item: T) => string) {
    const term = search.trim().toLocaleLowerCase('ru');
    return items.filter((item) =>
      item.isActive !== archived && text(item).toLocaleLowerCase('ru').includes(term),
    ).sort((a, b) => (ascending ? 1 : -1) * a.name.localeCompare(b.name, 'ru'));
  }

  return { search, setSearch, archived, setArchived, ascending, setAscending, rows };
}

function useDirectoryAction<T extends DirectoryItem>(archive: (id: string) => Promise<unknown>, restore: (item: T) => Promise<unknown>,
  archiveQuestion: (item: T) => string, archiveTitle = '') {
  const locked = useRef(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function apply(item: T) {
    if (locked.current) return;
    locked.current = true;
    setBusyId(item.id);
    setError('');
    try {
      await (item.isActive ? archive(item.id) : restore(item));
    } catch (cause) {
      setError(apiError(cause));
    } finally {
      setBusyId(null);
      locked.current = false;
    }
  }

  function changeStatus(item: T) {
    if (item.isActive) {
      // The PWA asks with a plain confirm() carrying the whole question.
      Alert.alert(archiveTitle, archiveQuestion(item), [
        { text: 'Отмена', style: 'cancel' },
        { text: 'В архив', style: 'destructive', onPress: () => void apply(item) },
      ]);
    } else {
      void apply(item);
    }
  }

  return { busyId, error, changeStatus };
}

function Records<T extends DirectoryItem>({
  rows, title, hint, pending, queryError, retry, editable, action, open, columns,
}: {
  rows: T[];
  title: string;
  hint?: string;
  pending: boolean;
  queryError?: string;
  retry: () => void;
  editable: boolean;
  action: ReturnType<typeof useDirectoryAction<T>>;
  open: (item: T) => void;
  columns: DirectoryColumn<T>[];
}) {
  const actionColumn: DirectoryColumn<T> = {
    key: 'actions',
    width: 116,
    cell: (item) => <View style={styles.actions}>
      {editable ? <WarehouseRowIconButton icon="edit" label={`Редактировать: ${item.name}`} disabled={action.busyId !== null} onPress={() => open(item)} />
        : <WarehouseDirectoryLink label="Открыть" accessibilityLabel={`Открыть: ${item.name}`} onPress={() => open(item)} translate />}
      {editable && item.isActive ? <WarehouseRowMenu label={item.name} disabled={action.busyId !== null}
        actions={[{ label: 'Архивировать', danger: true, onAction: () => action.changeStatus(item) }]} /> : null}
    </View>,
  };
  return <>
    {action.error ? <Text accessibilityRole="alert" style={styles.error}>{action.error}</Text> : null}
    {queryError ? <Card style={styles.stack}>
      <Text accessibilityRole="alert" style={styles.error}>{queryError}</Text>
      <Button title="Повторить" variant="secondary" size="md" onPress={retry} />
    </Card> : null}
    {pending ? <Loading /> : null}
    <WarehouseDirectoryTable columns={[...columns, actionColumn]} rows={rows} />
    {!pending && !queryError && !rows.length ? <>
      <EmptyState text={title} />
      {hint ? <Text style={styles.emptyHint} translate>{hint}</Text> : null}
    </> : null}
  </>;
}

export function WarehouseSuppliersTab() {
  const { canSection, canAction, canEditSection } = usePermissions();
  const readable = canSection('warehouse');
  const editable = readable && canEditSection('warehouse') && canAction('warehouseSettings');
  const canReadCosts = canAction('warehouseCosts');
  const filters = useDirectoryFilters();
  // PWA DirectoryConditions «Архив»: '' — working suppliers, «В архиве», «Все поставщики».
  const [archived, setArchived] = useState<'' | 'only' | 'all'>('');
  const [editor, setEditor] = useState<{ id?: string } | null>(null);
  const query = useWarehouseSuppliers(readable, !!archived || !!editor?.id);
  const settlement = useSupplierSettlements(readable && canReadCosts);
  const { archive, save } = useWarehouseSupplierMutations();
  const action = useDirectoryAction<WarehouseSupplier>(archive.mutateAsync, ({ id, name }) =>
    save.mutateAsync({ id, name, isActive: true }), (item) => `Поставщик «${item.name}» будет перемещён в архив. История поставок сохранится.`,
    'Архивировать поставщика?',
  );
  const totals = new Map(settlement.data?.map((row) => [row.supplierId, row]));
  if (!readable) return null;
  const term = filters.search.trim().toLocaleLowerCase('ru');
  const rows = (query.data ?? []).filter((item) => (archived === 'only' ? !item.isActive : archived === 'all' || item.isActive)
    && [item.name, item.phone, item.address, item.note].filter(Boolean).join(' ').toLocaleLowerCase('ru').includes(term))
    .sort((a, b) => (filters.ascending ? 1 : -1) * a.name.localeCompare(b.name, 'ru'));
  const open = (item: WarehouseSupplier) => setEditor({ id: item.id });
  const supplier = editor?.id ? query.data?.find((item) => item.id === editor.id) : undefined;
  const columns: DirectoryColumn<WarehouseSupplier>[] = [
    { key: 'name', title: <WarehouseDirectorySort name="Имя" ascending={filters.ascending}
      onToggle={() => filters.setAscending(!filters.ascending)} />, width: 178,
      cell: (item) => <View>
        <WarehouseDirectoryLink label={item.name} onPress={() => open(item)} />
        {!item.isActive ? <Text style={styles.archivedMark} translate>В архиве</Text> : null}
      </View> },
    { key: 'phone', title: 'Телефон', width: 125, cell: (item) => <WarehouseDirectoryValue>{item.phone || '—'}</WarehouseDirectoryValue> },
    { key: 'address', title: 'Адрес', width: 168, cell: (item) => <WarehouseDirectoryValue>{item.address || '—'}</WarehouseDirectoryValue> },
    { key: 'note', title: 'Комментарий', width: 175, cell: (item) => <WarehouseDirectoryValue>{item.note || '—'}</WarehouseDirectoryValue> },
  ];
  const footer = rows.reduce((sum, supplier) => {
    const amounts = totals.get(supplier.id);
    return { purchaseCount: sum.purchaseCount + (supplier.purchaseCount ?? 0), purchaseTotal: sum.purchaseTotal + (amounts?.purchaseTotal ?? 0),
      knownDebt: sum.knownDebt + (amounts?.knownDebt ?? 0), missing: sum.missing + (amounts?.missingSettlementCount ?? 0) };
  }, { purchaseCount: 0, purchaseTotal: 0, knownDebt: 0, missing: 0 });
  const debtNote = (count: number) => count ? <WarehouseDirectoryValue muted singleLine={false}>{`По сверенным. Требуют сверки: ${count}`}</WarehouseDirectoryValue> : null;
  columns[0].footer = 'Итого';
  columns.push({ key: 'purchases', title: 'Количество поставок', width: 150, footer: rows.every((supplier) => supplier.purchaseCount != null) ? String(footer.purchaseCount) : '—',
    cell: (item) => <WarehouseDirectoryValue>{item.purchaseCount == null ? '—' : String(item.purchaseCount)}</WarehouseDirectoryValue> });
  if (canReadCosts) columns.push(
    { key: 'purchaseTotal', title: 'Сумма поставок', width: 140, footer: settlement.data ? balanceMoney(footer.purchaseTotal) : '—',
      cell: (item) => <WarehouseDirectoryValue>{totals.get(item.id) ? balanceMoney(totals.get(item.id)!.purchaseTotal) : '—'}</WarehouseDirectoryValue> },
    { key: 'debt', title: 'Сумма задолженности', width: 170,
      footer: <View><WarehouseDirectoryValue>{settlement.data ? balanceMoney(footer.knownDebt) : '—'}</WarehouseDirectoryValue>{debtNote(footer.missing)}</View>,
      cell: (item) => <View><WarehouseDirectoryValue>{totals.get(item.id) ? balanceMoney(totals.get(item.id)!.knownDebt) : '—'}</WarehouseDirectoryValue>
        {debtNote(totals.get(item.id)?.missingSettlementCount ?? 0)}</View> },
  );

  return <View style={styles.surface}>
    <View style={styles.toolbar}>
      <WarehouseFilters view="suppliers" filters={[{ key: 'archived', label: 'Архив', defaultVisible: true, clear: archived ? () => setArchived('') : undefined,
        control: <Select title="Архив" value={archived} style={styles.unitFilter} onChange={setArchived}
          options={[{ value: '', label: 'Архив' }, { value: 'only', label: 'В архиве' }, { value: 'all', label: 'Все поставщики' }]} /> }]} />
      <View style={styles.search}><WarehouseDirectorySearch label="Поиск поставщика" value={filters.search} onChange={filters.setSearch} /></View>
      {editable ? <Button title="Добавить" size="md" disabled={action.busyId !== null} onPress={() => setEditor({})} /> : null}
    </View>
    {canReadCosts && settlement.isError ? <View style={styles.stack}>
      <Text accessibilityRole="alert" style={styles.error}>Не удалось загрузить взаиморасчёты.</Text>
      <Button title="Повторить" size="md" variant="secondary" onPress={() => void settlement.refetch()} />
    </View> : null}
    <Records rows={rows} title={filters.search.trim() || archived ? 'Поставщики не найдены' : 'Здесь будут ваши поставщики'}
      pending={query.isPending}
      queryError={query.isError ? apiError(query.error) : undefined} retry={() => void query.refetch()}
      editable={editable} action={action} open={open} columns={columns} />
    {editor ? editor.id && !supplier ? <WarehouseDirectoryUnavailable title="Поставщик недоступен"
      message="Поставщик не найден или находится в архиве." pending={query.isPending} error={query.error}
      onRetry={() => void query.refetch()} onClose={() => setEditor(null)} />
      : <WarehouseSupplierForm key={editor.id ?? 'new'} supplier={supplier} onClose={() => setEditor(null)} /> : null}
  </View>;
}

export function WarehousePackagesTab() {
  const { canSection, canAction } = usePermissions();
  const readable = canSection('warehouse');
  const editable = readable && canAction('warehouseSettings');
  const filters = useDirectoryFilters();
  const [unit, setUnit] = useState<UnitCode | ''>('');
  const query = useWarehousePackages(readable, { includeInactive: filters.archived, unitType: unit ? unitTypeOf(unit) : undefined });
  const { archive, save } = useWarehousePackageMutations();
  const [editor, setEditor] = useState<{ id?: string } | null>(null);
  const action = useDirectoryAction<WarehousePackage>(archive.mutateAsync, ({ id, name, unit, quantity }) =>
    save.mutateAsync({ id, name, unit, quantity, isActive: true }), (item) => `Архивировать фасовку «${item.name}»? Сохранённые поставки не изменятся.`,
  );
  if (!readable) return null;
  const rows = filters.rows((query.data ?? []).filter((item) => !unit || item.unit === unit), (item) => item.name);

  const open = (item: WarehousePackage) => setEditor({ id: item.id });
  const editing = editor?.id ? query.data?.find((item) => item.id === editor.id) : undefined;
  const filtered = filters.archived || !!filters.search.trim() || !!unit;
  const columns: DirectoryColumn<WarehousePackage>[] = [
    { key: 'name', title: <WarehouseDirectorySort ascending={filters.ascending}
      onToggle={() => filters.setAscending(!filters.ascending)} />, width: 176,
      cell: (item) => <WarehouseDirectoryLink label={item.name} onPress={() => open(item)} /> },
    { key: 'unit', title: 'Ед. измерения', width: 126, cell: (item) => <WarehouseDirectoryValue>{item.unitLabel}</WarehouseDirectoryValue> },
    { key: 'quantity', title: 'Количество', width: 116,
      cell: (item) => <WarehouseDirectoryValue>{item.quantity.toLocaleString('ru-RU', { maximumFractionDigits: 6 })}</WarehouseDirectoryValue> },
  ];
  return <View style={styles.surface}>
    <View style={styles.toolbar}>
      <View style={styles.search}><WarehouseDirectorySearch label="Поиск фасовок" value={filters.search} onChange={filters.setSearch} /></View>
      <WarehouseFilters view="packages" filters={[{ key: 'unit', label: 'Единица измерения', defaultVisible: true, clear: unit ? () => setUnit('') : undefined,
        control: <Select title="Единица фасовки" value={unit} options={filterUnits} onChange={setUnit} style={styles.unitFilter} /> }]} />
      {editable ? <Button title="Добавить" size="md" disabled={action.busyId !== null} onPress={() => setEditor({})} /> : null}
    </View>
    <Records rows={rows} title={filtered ? 'Фасовки не найдены' : 'Здесь будут ваши фасовки'}
      hint={filtered ? undefined : 'Фасовки позволяют оформлять поставки упаковками, например коробками по 12 штук.'}
      pending={query.isPending}
      queryError={query.isError ? apiError(query.error) : undefined} retry={() => void query.refetch()}
      editable={editable} action={action} open={open} columns={columns} />
    {editor ? editor.id && !editing ? <WarehouseDirectoryUnavailable title="Фасовка недоступна"
      message="Фасовка не найдена или находится в архиве. Вернитесь к списку фасовок." pending={query.isPending} error={query.error}
      onRetry={() => void query.refetch()} onClose={() => setEditor(null)} />
      : <PackageEditor key={editor.id ?? 'new'} item={editing} editable={editable} onClose={() => setEditor(null)} /> : null}
  </View>;
}

function PackageEditor({ item, editable, onClose }: { item?: WarehousePackage; editable: boolean; onClose: () => void }) {
  const { save } = useWarehousePackageMutations();
  const wide = useWindowDimensions().width >= 640;
  const [name, setName] = useState(item?.name ?? '');
  const [unit, setUnit] = useState<UnitCode>(item?.unit ?? 'kg');
  const initialQuantity = item ? String(item.quantity) : '';
  const [quantityText, setQuantity] = useState(initialQuantity);
  const normalized = quantityText.trim().replace(',', '.');
  const quantity = /^\d+(\.\d{0,6})?$|^\.\d{1,6}$/.test(normalized) ? Number(normalized) : 0;
  const quantityBase = quantity * (ALL_UNITS.find((entry) => entry.code === unit)?.factor ?? 1);
  const validQuantity = quantity >= 0.000001 && quantity < 100000000 && quantityBase >= 0.0005 && quantityBase < 100000000;

  return <DirectoryEditor title={item ? editable ? 'Редактирование фасовки' : 'Фасовка' : 'Новая фасовка'} editable={editable}
    valid={!!name.trim() && validQuantity} dirty={name !== (item?.name ?? '') || unit !== (item?.unit ?? 'kg') || quantityText !== initialQuantity}
    onSave={() => save.mutateAsync({ id: item?.id, name: name.trim(), unit, quantity })} onClose={onClose}>
    <WarehouseDirectoryField label="Название" wide={wide}>
      <Field accessibilityLabel="Название" value={name} maxLength={80} editable={editable}
        placeholder="Например, коробка 12 шт." onChangeText={setName} />
    </WarehouseDirectoryField>
    <WarehouseDirectoryField label="Единица измерения" wide={wide}>
      <Select title="Единица фасовки" value={unit} options={UNIT_OPTIONS} disabled={!editable} onChange={setUnit} />
    </WarehouseDirectoryField>
    <WarehouseDirectoryField label="Количество" wide={wide}>
      <Field accessibilityLabel="Количество" value={quantityText} keyboardType="decimal-pad" editable={editable}
        error={editable && !!quantityText.trim() && !validQuantity ? 'Укажите допустимое количество' : undefined} onChangeText={setQuantity} />
    </WarehouseDirectoryField>
  </DirectoryEditor>;
}

function DirectoryEditor({ title, editable, valid, dirty, onClose, onSave, children }: {
  title: string;
  editable: boolean;
  valid: boolean;
  dirty: boolean;
  onClose: () => void;
  onSave: () => Promise<unknown>;
  children: ReactNode;
}) {
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    if (!editable || !valid || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      await onSave();
      onClose();
    } catch (cause) {
      setError(apiError(cause));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function close() {
    if (locked.current) return;
    if (!dirty) {
      onClose();
      return;
    }
    Alert.alert('Закрыть без сохранения?', 'Внесённые изменения будут потеряны.', [
      { text: 'Продолжить', style: 'cancel' },
      { text: 'Закрыть', style: 'destructive', onPress: onClose },
    ]);
  }

  return <WarehouseWorkspace title={title} onClose={close}
    footer={editable ? <Button title="Сохранить" loading={busy} disabled={!valid} onPress={() => void save()} /> : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
      <Card style={styles.stack}>{children}</Card>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </ScrollView>
  </WarehouseWorkspace>;
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  surface: { borderRadius: radius.lg, backgroundColor: colors.card },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', padding: spacing.md, gap: spacing.sm },
  search: { flexGrow: 1, flexBasis: 160, maxWidth: 300 },
  unitFilter: { minWidth: 126, height: 36, borderRadius: 6, paddingHorizontal: spacing.sm },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  more: { width: 48, height: 36, borderWidth: 0, paddingHorizontal: 4, gap: 3 },
  multiline: { height: 68, paddingTop: spacing.sm, textAlignVertical: 'top' },
  emptyHint: { color: colors.textMuted, fontSize: fontSize.sm, textAlign: 'center', padding: spacing.md, marginTop: -12 },
  error: { color: colors.danger, fontSize: fontSize.sm },
  archivedMark: { color: colors.textMuted, fontSize: 12 },
  form: { padding: spacing.md, gap: spacing.md },
});
