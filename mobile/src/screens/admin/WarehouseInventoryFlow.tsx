import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { ActivityIndicator, View } from '@/components/themed';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useInventoryContext, type StockDocumentItem } from '@/services/api/stockDocuments';
import { useWarehouseLocations } from '@/services/api/warehouse';
import { colors, spacing } from '@/theme';
import { formatDocumentListDate } from './WarehouseDocumentRegister';
import { MovementSourceLink, MovementSourcePage } from './WarehouseMovementSource';

const movementLabels: Record<string, string> = {
  purchase: 'Поставка', order: 'Чек', inventory: 'Инвентаризация', writeoff: 'Списание', transfer: 'Перемещение',
  production: 'Производство', processing: 'Обработка', supplier_return: 'Возврат поставщику', manual: 'Ручная корректировка',
};

/** Keep small real discrepancies visible, while suppressing floating-point noise and negative zero. */
export function inventoryQuantity(value: number, unit: string, signed = false) {
  const rounded = Math.round(Math.abs(value) * 1_000_000) / 1_000_000;
  const sign = rounded === 0 ? '' : value < 0 ? '−' : signed ? '+' : '';
  return `${sign}${rounded.toLocaleString('ru-RU', { maximumFractionDigits: 6 })} ${unit}`;
}

/** PWA InventoryFlowDetails: how the planned balance of one position was formed before the count. */
export function WarehouseInventoryFlow({ documentId, item }: { documentId: string; item: StockDocumentItem }) {
  const query = useInventoryContext(documentId, item.ingredientId);
  const locations = useWarehouseLocations();
  const [source, setSource] = useState<{ sourceType: string; sourceId: string } | null>(null);
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const context = query.data?.inventoryContext;
  const flow = context?.rows.find(({ ingredientId }) => ingredientId === item.ingredientId);
  const planned = query.data?.items?.find(({ ingredientId }) => ingredientId === item.ingredientId)?.expected;
  if (query.isPending) return <ActivityIndicator color={colors.primary} />;
  if (query.isError) return <View style={styles.box}>
    <Text accessibilityRole="alert" style={styles.error}>{apiError(query.error)}</Text>
    <Button title="Повторить" size="md" variant="secondary" onPress={() => void query.refetch()} />
  </View>;
  if (!context || !flow || planned == null) return <Text style={styles.muted} translate>Расшифровка для этой позиции недоступна.</Text>;
  const values = [
    { label: 'Начальный остаток', amount: flow.openingQuantity },
    { label: 'Поступления', amount: flow.incomingQuantity, signed: true },
    { label: 'Расход по продажам', amount: flow.consumptionQuantity, signed: true },
    { label: 'Ручные списания', amount: flow.writeoffQuantity, signed: true },
    ...(flow.otherQuantity !== 0 ? [{ label: 'Другие движения', amount: flow.otherQuantity, signed: true }] : []),
    { label: 'Плановый остаток', amount: planned },
  ];
  return <View style={styles.box} accessibilityLabel={`Движение к плановому остатку: ${item.name}`}>
    <View style={styles.dates}>
      {flow.lastCountAt && flow.lastCountId
        ? <MovementSourceLink movement={{ sourceType: 'inventory' as never, sourceId: flow.lastCountId, documentLabel: null }}
          fallback={`Предыдущая проверка ${formatDocumentListDate(flow.lastCountAt)}`}
          onOpen={() => setSource({ sourceType: 'inventory', sourceId: flow.lastCountId! })} />
        : <Text style={styles.muted}>{flow.lastCountAt ? `Предыдущая проверка ${formatDocumentListDate(flow.lastCountAt)}` : 'Первая проверка позиции'}</Text>}
      <Text style={styles.muted}>Движения по {formatDocumentListDate(context.cutoffAt)}</Text>
    </View>
    <View style={styles.grid}>
      {values.map(({ label, amount, signed }) => <View key={label} style={styles.cell}>
        <Text style={styles.muted} translate>{label}</Text>
        <Text style={styles.value}>{inventoryQuantity(amount, item.unit, signed)}</Text>
      </View>)}
    </View>
    {flow.movements?.length ? <>
      <FastPressable accessibilityRole="button" accessibilityState={{ expanded: documentsOpen }} onPress={() => setDocumentsOpen(!documentsOpen)}>
        <Text style={styles.link} translate>Документы за период</Text>
      </FastPressable>
      {documentsOpen ? <View style={styles.list}>
        {(flow.movementCount ?? 0) > flow.movements.length ? <Text style={styles.muted}>Показано последних {flow.movements.length} из {flow.movementCount}</Text> : null}
        {flow.movements.map((movement) => <View key={movement.id} style={styles.movement}>
          <View style={styles.flex}>
            <MovementSourceLink movement={{ sourceType: movement.sourceType as never, sourceId: movement.sourceId, documentLabel: null }}
              fallback={movementLabels[movement.sourceType] ?? (movement.sourceId ? 'Документ' : 'Движение')}
              onOpen={() => movement.sourceId && setSource({ sourceType: movement.sourceType, sourceId: movement.sourceId })} />
            <Text style={styles.muted}>{formatDocumentListDate(movement.createdAt)}{movement.actorName ? ` · ${movement.actorName}` : ''}</Text>
            {movement.comment ? <Text style={styles.muted}>{movement.comment}</Text> : null}
          </View>
          <Text style={styles.value}>{inventoryQuantity(movement.change, item.unit, true)}</Text>
        </View>)}
      </View> : null}
    </> : null}
    {source ? <MovementSourcePage movement={{ sourceType: source.sourceType as never, sourceId: source.sourceId, documentLabel: null }}
      locations={locations.data?.locations ?? []} onClose={() => setSource(null)} /> : null}
  </View>;
}

const styles = StyleSheet.create({
  box: { gap: spacing.sm, padding: 10, borderRadius: 8, backgroundColor: colors.background },
  dates: { gap: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
  cell: { width: '50%', paddingRight: 8, gap: 2 },
  list: { gap: 8 },
  movement: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  flex: { flex: 1, minWidth: 0 },
  value: { fontSize: 14, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  muted: { fontSize: 12, color: colors.textMuted },
  link: { fontSize: 13, color: colors.primary },
  error: { fontSize: 13, color: colors.danger },
});
