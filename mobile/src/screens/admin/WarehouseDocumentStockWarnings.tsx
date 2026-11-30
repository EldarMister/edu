import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { useWarehousePolicy } from '@/services/api/warehouse';
import { colors, fontSize, spacing } from '@/theme';
import type { documentStockShortages } from '@/utils/warehouseStockShortages';

const format = (value: number, unit: string) => value.toLocaleString('ru-RU', { maximumFractionDigits: 6 }) + ' ' + unit;

export function WarehouseDocumentStockWarnings({ shortages, isTransfer = false }: {
  shortages: ReturnType<typeof documentStockShortages>;
  isTransfer?: boolean;
}) {
  const t = useT();
  const policy = useWarehousePolicy(shortages.length > 0 && !isTransfer);
  if (!shortages.length) return null;
  const allowNegative = isTransfer || policy.data?.allowNegativeIngredientStock;
  return <View accessibilityLiveRegion="polite" style={styles.warning}>
    <Text accessibilityRole="header" style={styles.heading} translate>Недостаточно на складе</Text>
    {shortages.map(({ ingredientId, name, unit, available, requested, deficit }) => <View key={ingredientId} style={styles.line}>
      <Text style={styles.name}>{name}</Text>
      <Text style={styles.details}>{t('На складе')} {format(available, unit)} · {t('в документе')} {format(requested, unit)} · {t('не хватает')} {format(deficit, unit)}</Text>
    </View>)}
    {allowNegative != null ? <Text style={styles.details} translate>{allowNegative
      ? isTransfer ? 'Перемещение можно провести. Остаток на складе-отправителе станет отрицательным.'
        : 'По настройкам заведения документ можно провести. Остаток станет отрицательным.'
      : 'При таком остатке документ можно сохранить как черновик. Для проведения пополните склад или уменьшите количество.'}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  warning: { gap: spacing.sm, padding: spacing.md, borderWidth: 1, borderColor: colors.warning,
    borderRadius: 8, backgroundColor: colors.warningSoft },
  heading: { color: colors.warning, fontSize: fontSize.md, fontWeight: '600' },
  line: { gap: 2 },
  name: { color: colors.textPrimary, fontSize: fontSize.sm, fontWeight: '600' },
  details: { color: colors.textSecondary, fontSize: fontSize.sm },
});
