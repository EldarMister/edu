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
  WarehouseDirectoryField, WarehouseDirectoryLink, WarehouseDirectorySearch, WarehouseDirectorySection,
  WarehouseDirectorySort, WarehouseDirectoryTable, WarehouseDirectoryUnavailable, WarehouseDirectoryValue, type DirectoryColumn,
} from './WarehouseDirectoryTable';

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
  const [ascending, setAscending] = useState(true);
  const [showRoutes, setShowRoutes] = useState(false);
  const [error, setError] = useState('');
  const options = [
    { value: '', label: 'Склад по умолчанию' },
    ...data.locations.map((location) => ({ value: location.id, label: location.name, translate: false })),
  ];
  const searchText = search.trim().toLocaleLowerCase();
  const rows = data.locations
    .filter((location) => [location.name, location.address].some((value) => value?.toLocaleLowerCase().includes(searchText)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru') * (ascending ? 1 : -1));

  const visibleValuations = rows.flatMap(({ id }) => valuationByWarehouse.get(id) ?? []);
  const stockValue = visibleValuations.reduce((value, row) => value + row.stockValue, 0);
  const unknownCount = visibleValuations.reduce((count, row) => count + row.unknownCount, 0);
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

  const columns: DirectoryColumn<WarehouseLocation>[] = [
    { key: 'number', title: '№', width: 68,
      cell: (location) => <WarehouseDirectoryValue>{data.locations.indexOf(location) + 1}</WarehouseDirectoryValue> },
    { key: 'name', title: <WarehouseDirectorySort ascending={ascending} onToggle={() => setAscending(!ascending)} />, width: 215,
      cell: (location) => <View style={styles.nameCell}>
        <WarehouseDirectoryLink label={location.name} onPress={() => setEditing({ id: location.id })} />
        {location.isDefault ? <Text style={styles.muted} translate>По умолчанию</Text> : null}
      </View> },
    { key: 'address', title: 'Адрес', width: 202, cell: (location) => <WarehouseDirectoryValue>{location.address || '—'}</WarehouseDirectoryValue> },
    ...(canReadCosts ? [{ key: 'value', title: 'Сумма остатков', width: 160,
      footer: <View><WarehouseDirectoryValue>{visibleValuations.length === rows.length ? balanceMoney(stockValue) : '—'}</WarehouseDirectoryValue>{unknownNote(unknownCount)}</View>,
      cell: (location: WarehouseLocation) => {
        const value = valuationByWarehouse.get(location.id);
        return <View><WarehouseDirectoryValue>{value ? balanceMoney(value.stockValue) : '—'}</WarehouseDirectoryValue>{unknownNote(value?.unknownCount ?? 0)}</View>;
      } }] : []),
    { key: 'actions', width: 80, cell: (location) => editable
      ? <WarehouseRowIconButton icon="edit" label={`Редактировать: ${location.name}`} onPress={() => setEditing({ id: location.id })} />
      : <WarehouseDirectoryLink label="Открыть" accessibilityLabel={`Открыть: ${location.name}`} onPress={() => setEditing({ id: location.id })} translate /> },
  ];
  if (canReadCosts) columns[0].footer = unknownCount ? 'Известная стоимость' : 'Итого';

  return <View style={styles.surface}>
    <View style={[styles.content, styles.toolbar]}>
      <View style={styles.search}><WarehouseDirectorySearch label="Поиск склада" value={search} onChange={setSearch} /></View>
      {editable ? <Button title="Добавить" size="md" onPress={() => setEditing({})} /> : null}
    </View>
    {canReadCosts && valuation.isError ? <View style={styles.content}>
      <Text accessibilityRole="alert" style={styles.error}>Не удалось загрузить стоимость остатков.</Text>
      <Button title="Повторить" size="md" variant="secondary" onPress={() => void valuation.refetch()} />
    </View> : null}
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
    {editing ? editing.id && !editingLocation ? <WarehouseDirectoryUnavailable title="Склад недоступен" message="Склад не найден."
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
    footer={editable ? <Button title="Сохранить" loading={save.isPending} disabled={!name.trim()} onPress={() => void submit()} /> : undefined}>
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
  surface: { borderRadius: radius.lg, backgroundColor: colors.card },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  stack: { gap: spacing.md },
  search: { flexGrow: 1, flexBasis: 160, maxWidth: 300 },
  nameCell: { alignSelf: 'stretch', paddingVertical: 3 },
  multiline: { height: 68, paddingTop: spacing.sm, textAlignVertical: 'top' },
  muted: { marginTop: -3, fontSize: 12, color: colors.textMuted },
  error: { color: colors.danger },
});
