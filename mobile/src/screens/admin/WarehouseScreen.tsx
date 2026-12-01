import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import type { WarehouseView } from '@/navigation/adminWorkspaceNavigation';
import type { WarehouseEditorTarget } from '@/navigation/types';
import { useWarehouseLocations } from '@/services/api/warehouse';
import { colors, spacing } from '@/theme';
import { WarehouseLocationsPage } from './WarehouseLocationsSheet';
import { WarehouseDocumentsTab } from './WarehouseDocumentsTab';
import { WarehouseMovementReport } from './WarehouseMovementReport';
import { WarehouseTransfersTab } from './WarehouseTransfersTab';
import { WarehouseSuppliersTab, WarehousePackagesTab } from './WarehouseDirectories';
import { WarehouseBalances } from './WarehouseBalances';
import { ProductionBatchPage, WarehouseProductionTab } from './WarehouseProductionTab';
import { PreparationBatchSheet } from './PreparationBatchEditor';
import { PreparationCardEditor } from './WarehousePreparationTab';
import { usePermissions } from '@/hooks/usePermissions';
import type { WarehouseLocation } from '@/services/api/warehouse';
import { WarehouseProcessingTab } from './WarehouseProcessingTab';
import { WarehouseSuppliesTab } from './WarehouseSuppliesTab';

export function WarehouseScreen({ view = 'balances', initialPurchaseId, initialEditor }: {
  view?: WarehouseView; initialPurchaseId?: string; initialEditor?: WarehouseEditorTarget;
}) {
  return <AnchoredSelectScope><WarehouseContent view={view} initialPurchaseId={initialPurchaseId} initialEditor={initialEditor} /></AnchoredSelectScope>;
}

function WarehouseContent({ view, initialPurchaseId, initialEditor }: { view: WarehouseView; initialPurchaseId?: string; initialEditor?: WarehouseEditorTarget }) {
  const importInvoice = initialEditor?.editor === 'purchase';
  const preparation = initialEditor?.editor === 'preparation' ? initialEditor : undefined;
  const [warehousesByView, setWarehousesByView] = useState<Partial<Record<WarehouseView, string>>>({});
  const locationsQuery = useWarehouseLocations();
  const locations = locationsQuery.data?.locations ?? [];
  const commonWarehouse = locations.find((location) => location.isDefault) ?? locations[0];
  const currentWarehouse = locations.find((location) => location.id === warehousesByView[view]);
  const selectedWarehouse = currentWarehouse;
  const warehouseId = selectedWarehouse?.id;
  const locationName = (id?: string | null) => locations.find((location) => location.id === id)?.name ?? commonWarehouse?.name ?? '—';
  const setWarehouse = (id: string) => setWarehousesByView((values) => ({ ...values, [view]: id }));
  // PWA: aggregate lists start with «Все склады» (balances and movement keep the plain «Склад» caption).
  const warehouseFilter = locations.length ? (
    <Select title="Склад" value={warehouseId ?? ''} options={[
      { value: '', label: view === 'balances' || view === 'movement' ? 'Склад' : 'Все склады' },
      ...locations.map((location) => ({ value: location.id, label: location.name, translate: false })),
    ]} onChange={setWarehouse} style={styles.compactFilter} />
  ) : null;

  const target = preparation ? <PreparationTargetEditor key={`${preparation.action}:${preparation.id}`} target={preparation}
    warehouseId={commonWarehouse?.id} locations={locations} /> : null;

  switch (view) {
    case 'suppliers': return <Surface key={view}><WarehouseSuppliersTab />{target}</Surface>;
    case 'packages': return <Surface key={view}><WarehousePackagesTab />{target}</Surface>;
  }
  if (locationsQuery.isPending) return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;
  if (!locationsQuery.data) return <View style={styles.center}>
    <Text accessibilityRole="alert" style={styles.error}>{apiError(locationsQuery.error)}</Text>
    <Button title="Повторить" variant="secondary" onPress={() => void locationsQuery.refetch()} />
  </View>;

  let content;
  switch (view) {
    case 'locations': content = <WarehouseLocationsPage data={locationsQuery.data} />; break;
    case 'balances': content = <WarehouseBalances warehouseId={warehouseId} warehouseFilter={warehouseFilter} locations={locations}
      onResetWarehouse={() => setWarehouse('')} />; break;
    case 'supplies': content = <WarehouseSuppliesTab key={initialPurchaseId ?? (importInvoice ? 'import' : undefined)}
      initialPurchaseId={initialPurchaseId} initialImport={importInvoice}
      warehouseId={warehouseId} warehouseFilter={warehouseFilter}
      defaultWarehouse={currentWarehouse ?? commonWarehouse} locationName={locationName} onResetWarehouse={() => setWarehouse('')} />; break;
    case 'transfers': content = <WarehouseTransfersTab warehouseId={warehouseId} locations={locations}
      warehouseFilter={warehouseFilter} onResetWarehouse={() => setWarehouse('')} />; break;
    case 'processing': content = <WarehouseProcessingTab warehouseId={warehouseId} locations={locations}
      warehouseFilter={warehouseFilter} onResetWarehouse={() => setWarehouse('')} />; break;
    case 'production': content = <WarehouseProductionTab warehouseId={warehouseId} warehouseFilter={warehouseFilter} locations={locations}
      onResetWarehouse={() => setWarehouse('')} />; break;
    case 'writeoffs':
    case 'inventory':
      content = <WarehouseDocumentsTab key={view} kind={view === 'inventory' ? 'inventory' : 'writeoff'} warehouseId={warehouseId} locations={locations}
        warehouseFilter={warehouseFilter} onResetWarehouse={() => setWarehouse('')} />;
      break;
    case 'movement': content = <WarehouseMovementReport locations={locations} />; break;
  }

  return <Surface key={view}>{content}{target}</Surface>;
}

/**
 * PWA WarehouseSection renders PreparationModal for ?editor=preparation whatever the open view is, so a role with
 * warehouse recipes but without the production journal still reaches the preparation card.
 */
function PreparationTargetEditor({ target, warehouseId, locations }: {
  target: { action: 'recipe' | 'produce'; id: string }; warehouseId?: string; locations: WarehouseLocation[];
}) {
  const canProduce = usePermissions().canAction('warehouseProduce');
  const [editor, setEditor] = useState<{ kind: 'recipe' | 'produce' | 'batch'; id: string } | null>(() =>
    target.action === 'recipe' || canProduce ? { kind: target.action, id: target.id } : null);
  const close = () => setEditor(null);
  const openBatch = (id: string) => setEditor({ kind: 'batch', id });
  if (editor?.kind === 'recipe') return <PreparationCardEditor id={editor.id} warehouseId={warehouseId} onClose={close} />;
  if (editor?.kind === 'produce') return <PreparationBatchSheet item={{ id: editor.id, name: 'Заготовка' }} warehouseId={warehouseId} fixedWarehouse
    locations={locations} onClose={close} onBatch={openBatch} onProduced={openBatch} />;
  if (editor?.kind === 'batch') return <ProductionBatchPage key={editor.id} id={editor.id} locations={locations} onClose={close} />;
  return null;
}

function Surface({ children }: React.PropsWithChildren) {
  return <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
    {children}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
  compactFilter: { height: 36, borderRadius: 6, paddingHorizontal: 9, minWidth: 176 },
  center: { minHeight: 140, alignItems: 'center', justifyContent: 'center', padding: spacing.md, gap: spacing.sm },
  error: { color: colors.danger },
});
