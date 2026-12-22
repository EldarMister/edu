import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Select } from '@/components/Select';
import { ScrollView, View } from '@/components/themed';
import { Alert, Text } from '@/components/typography';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { Button, Card, EmptyState, Field } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useWarehouseLocationMutations, type WarehouseLocation, type WarehouseLocations } from '@/services/api/warehouse';
import { colors, radius, spacing } from '@/theme';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { WarehouseRowIconButton } from './WarehouseUiKit';
import { useWarehouseLocationValuation } from '@/services/api/warehousePurchasing';
import { balanceMoney } from '@/utils/warehouseBalance';
import {
  WarehouseDirectoryAlert, WarehouseDirectoryField, WarehouseDirectoryLink, WarehouseDirectorySearch, WarehouseDirectorySection,
  WarehouseDirectorySort, WarehouseDirectoryTable, WarehouseDirectoryUnavailable, WarehouseDirectoryValue, type DirectoryColumn,
} from './WarehouseDirectoryTable';
import { FastPressable } from '@/components/FastPressable';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { useDirectoryColumns, useDirectoryConditions, type DirectoryField } from './WarehouseDirectoryConditions';

export { WarehouseTransferSheet } from './WarehouseTransferForm';

export function WarehouseLocationsPage({ data }: { data: WarehouseLocations }) {
  const { route } = useWarehouseLocationMutations();
  const { canAction, canEditSection } = usePermissions();
  const editable = canEditSection('warehouse') && canAction('warehouseSettings');
  const canReadCosts = canAction('warehouseCosts');
  const valuation = useWarehouseLocationValuation(canReadCosts);
  const valuationByWarehouse = new Map(valuation.data?.map((row) => [row.warehouseId, row]));
  const wide = useWindowDimensions().width >= 640;
  const [editing, setEditing] = useState<{ id?: string } | null>(null);
  const editingLocation = editing?.id ? data.locations.find((location) => location.id === editing.id) : undefined;
  const [search, setSearch] = useState('');
  // PWA LocationsPage: sorted by number by default; «#» and «Название» toggle their own order.
  const [sort, setSort] = useState<'numberAsc' | 'numberDesc' | 'asc' | 'desc'>('numberAsc');
  const sortByName = sort === 'asc' || sort === 'desc';
  const descending = sort === 'desc' || sort === 'numberDesc';
  const [showRoutes, setShowRoutes] = useState(false);
  const [error, setError] = useState('');
  const options = [
    { value: '', label: 'Склад по умолчанию' },
    ...data.locations.map((location) => ({ value: location.id, label: location.name, translate: false })),
  ];
  const hasInputVat = valuation.data?.some((row) => row.inputVatKnown !== undefined) ?? false;
  const conditionFields: DirectoryField<WarehouseLocation>[] = [
    { key: 'locationNumber', label: '#', kind: 'number', read: (row) => row.number },
    { key: 'locationName', label: 'Название', kind: 'text', read: (row) => row.name },
    { key: 'address', label: 'Адрес', kind: 'text', read: (row) => row.address },
    ...(canReadCosts ? [{ key: 'locationTotal', label: 'Сумма', kind: 'number' as const, read: (row: WarehouseLocation) => {
      const value = valuationByWarehouse.get(row.id);
      return hasInputVat ? value?.stockValueWithVat : value?.unknownCount ? null : value?.stockValue;
    } }] : []),
    ...(canReadCosts && hasInputVat ? [{ key: 'locationNet', label: 'Сумма без НДС', kind: 'number' as const,
      read: (row: WarehouseLocation) => valuationByWarehouse.get(row.id)?.stockValueWithoutVat }] : []),
  ];
  const conditions = useDirectoryConditions(conditionFields);
  const searchText = search.trim().toLocaleLowerCase('ru');
  const rows = data.locations
    .filter((location) => conditions.accepts(location) && `${location.name} ${location.address ?? ''}`.toLocaleLowerCase('ru').includes(searchText))
    .sort((a, b) => {
      const order = sortByName ? a.name.localeCompare(b.name, 'ru') : (a.number ?? Infinity) - (b.number ?? Infinity);
      return descending ? -order : order;
    });
  const register = useDirectoryColumns('locations', [
    { key: 'number', label: '#' }, { key: 'address', label: 'Адрес' }, { key: 'gross', label: 'Сумма', cost: true },
    { key: 'net', label: 'Сумма без НДС', cost: true, extra: true },
  ], rows.map(({ id }) => id));

  const visibleValuations = rows.flatMap(({ id }) => valuationByWarehouse.get(id) ?? []);
  const stockValue = visibleValuations.reduce((value, row) => value + (hasInputVat ? row.knownStockValueWithVat ?? 0 : row.stockValue), 0);
  const incompleteVat = visibleValuations.filter((row) => row.inputVatKnown === false).length;
  const unknownCount = visibleValuations.reduce((count, row) => count + row.unknownCount, 0);
  const net = (id: string) => {
    const value = valuationByWarehouse.get(id);
    if (value && 'stockValueWithoutVat' in value) return typeof value.stockValueWithoutVat === 'number' ? value.stockValueWithoutVat : null;
    return value && !value.unknownCount ? value.stockValue : null;
  };
  const nets = rows.map((row) => net(row.id));
  const unknownNote = (count: number) => count ? <Text style={styles.muted}>Без оценки: {count}</Text> : null;

  async function changeRoute(stationId: string, warehouseId: string) {
    if (!editable || route.isPending) return;
    setError('');
    try {
      await route.mutateAsync({ stationId, warehouseId: warehouseId || null });
    } catch (cause) {
      setError(apiError(cause));
    }
  }

  const allColumns: DirectoryColumn<WarehouseLocation>[] = [
    { key: 'number', width: 68, title: <FastPressable accessibilityRole="button" accessibilityLabel="Сортировать по номеру склада"
      onPress={() => setSort(!sortByName && !descending ? 'numberDesc' : 'numberAsc')} style={styles.sortNumber}>
      <Text style={styles.muted}># {!sortByName ? descending ? '↓' : '↑' : ''}</Text></FastPressable>,
      cell: (location) => <WarehouseDirectoryValue>{location.number ?? '—'}</WarehouseDirectoryValue> },
    { key: 'name', title: <WarehouseDirectorySort ascending={!(sortByName && descending)} onToggle={() => setSort(sort === 'asc' ? 'desc' : 'asc')} />, width: 215,
      cell: (location) => <View style={styles.nameCell}>
        <WarehouseDirectoryLink label={location.name} onPress={() => setEditing({ id: location.id })} />
        {location.isDefault ? <Text style={styles.muted} translate>По умолчанию</Text> : null}
      </View> },
    { key: 'address', title: 'Адрес', width: 202, cell: (location) => <WarehouseDirectoryValue>{location.address || '—'}</WarehouseDirectoryValue> },
    ...(canReadCosts ? [{ key: 'gross', title: 'Сумма', width: 170,
      footer: <View><WarehouseDirectoryValue>{visibleValuations.length === rows.length ? balanceMoney(stockValue) : '—'}</WarehouseDirectoryValue>{unknownNote(unknownCount)}</View>,
      cell: (location: WarehouseLocation) => {
        const value = valuationByWarehouse.get(location.id);
        return <View><WarehouseDirectoryValue>{value ? balanceMoney(hasInputVat ? value.knownStockValueWithVat ?? 0 : value.stockValue) : '—'}</WarehouseDirectoryValue>
          {value?.inputVatKnown === false ? <Text style={styles.muted} translate>По сверенным остаткам</Text> : null}
          {unknownNote(value?.unknownCount ?? 0)}</View>;
      } },
    { key: 'net', title: 'Сумма без НДС', width: 150,
      footer: nets.every((value): value is number => value != null) ? balanceMoney(nets.reduce((a, b) => a + b, 0)) : '—',
      cell: (location: WarehouseLocation) => <WarehouseDirectoryValue>{net(location.id) == null ? '—' : balanceMoney(net(location.id)!)}</WarehouseDirectoryValue> }] : []),
    { key: 'actions', width: 80, cell: (location) => editable
      ? <WarehouseRowIconButton icon="edit" label={`Редактировать: ${location.name}`} onPress={() => setEditing({ id: location.id })} />
      : <WarehouseRowIconButton icon="details" label={`Открыть: ${location.name}`} onPress={() => setEditing({ id: location.id })} /> },
  ];
  if (canReadCosts) allColumns[1].footer = unknownCount || incompleteVat ? 'Известная стоимость' : 'Итого';
  const columns = allColumns.filter(({ key }) => key === 'name' || key === 'actions' || register.selected.includes(key));

  return <View style={styles.surface}>
    <WorkspaceHeaderCount count={rows.length} />
    <WorkspaceHeaderActions>
      {register.tools}
      {editable ? <Button title="Добавить" size="md" onPress={() => setEditing({})} /> : null}
    </WorkspaceHeaderActions>
    <View style={styles.toolbar}>
      {conditions.controls}
      <WarehouseDirectorySearch label="Поиск склада" value={search} onChange={setSearch} />
    </View>
    {canReadCosts && valuation.isError ? <WarehouseDirectoryAlert message="Не удалось загрузить стоимость остатков." onRetry={() => void valuation.refetch()} /> : null}
    <WarehouseDirectoryTable rows={rows} columns={columns} />
    {rows.length === 0 ? <EmptyState text="Склады не найдены" /> : null}
    {data.stationRoutes.length > 0 ? <View style={styles.content}>
      <WarehouseDirectorySection label="Склады для цехов" expanded={showRoutes} onPress={() => setShowRoutes(!showRoutes)} />
      {showRoutes && data.stationRoutes.map((station) => <WarehouseDirectoryField key={station.stationId} wide={wide}
        label={station.stationName} translate={false}>
        <Select title={`Склад станции ${station.stationName}`} value={station.warehouseId ?? ''} options={options}
          disabled={!editable || route.isPending} onChange={(value) => void changeRoute(station.stationId, value)} />
      </WarehouseDirectoryField>)}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </View> : null}
    {editing ? editing.id && !editingLocation ? <WarehouseDirectoryUnavailable title="Склад" message="Склад не найден."
      onClose={() => setEditing(null)} />
      : <LocationEditor key={editing.id ?? 'new'} location={editingLocation} onClose={() => setEditing(null)} /> : null}
  </View>;
}

function LocationEditor({ location, onClose }: { location?: WarehouseLocation; onClose: () => void }) {
  const { canAction, canEditSection } = usePermissions();
  const editable = canEditSection('warehouse') && canAction('warehouseSettings');
  const { save } = useWarehouseLocationMutations();
  const wide = useWindowDimensions().width >= 640;
  const [name, setName] = useState(location?.name ?? '');
  const [address, setAddress] = useState(location?.address ?? '');
  const [error, setError] = useState('');
  const saving = React.useRef(false);
  const dirty = editable && (name !== (location?.name ?? '') || address !== (location?.address ?? ''));
  const { markSaved } = useEditorDirty(dirty);
  function close() {
    if (saving.current) return;
    if (!dirty) return onClose();
    Alert.alert('Закрыть форму и отменить изменения?', '', [
      { text: 'Продолжить', style: 'cancel' },
      { text: 'Закрыть', style: 'destructive', onPress: () => { markSaved(); onClose(); } },
    ]);
  }
  async function submit() {
    if (!editable || !name.trim() || saving.current) return;
    saving.current = true;
    setError('');
    try {
      await save.mutateAsync({ id: location?.id, name: name.trim(), address: address.trim() || null });
      markSaved();
      onClose();
    } catch (cause) {
      setError(apiError(cause));
    } finally {
      saving.current = false;
    }
  }

  return <WarehouseWorkspace title={location ? editable ? 'Редактирование склада' : 'Склад' : 'Новый склад'} onClose={close}
    footer={editable ? <View style={styles.footer}>
      <Button title="Сохранить" size="md" loading={save.isPending} disabled={!name.trim()} onPress={() => void submit()} />
      <Button title="Отмена" size="md" variant="secondary" disabled={save.isPending} onPress={close} />
    </View> : undefined}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Card style={styles.stack}>
        <WarehouseDirectoryField label="Название" wide={wide}>
          <Field accessibilityLabel="Название" value={name} onChangeText={setName} maxLength={80} editable={editable && !save.isPending} />
        </WarehouseDirectoryField>
        <WarehouseDirectoryField label="Адрес" wide={wide}>
          <Field accessibilityLabel="Адрес" value={address} onChangeText={setAddress} maxLength={500} editable={editable && !save.isPending}
            multiline style={styles.multiline} />
        </WarehouseDirectoryField>
      </Card>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </ScrollView>
  </WarehouseWorkspace>;
}

const styles = StyleSheet.create({
  content: { padding: spacing.md, gap: spacing.md },
  sortNumber: { minHeight: 38, justifyContent: 'center' },
  surface: { borderRadius: radius.lg, backgroundColor: colors.card },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, padding: 12 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stack: { gap: spacing.md },
  nameCell: { alignSelf: 'stretch', paddingVertical: 3 },
  multiline: { height: 68, paddingTop: spacing.sm, textAlignVertical: 'top' },
  muted: { marginTop: -3, fontSize: 12, color: colors.textMuted },
  error: { color: colors.danger },
});
