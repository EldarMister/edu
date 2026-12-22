import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { SheetScrollView } from '@/components/BottomSheet';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { EmptyState, Loading } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { WarehouseWorkbook } from '@/screens/admin/WarehouseWorkbook';
import { colors, fontSize, spacing } from '@/theme';
import { useRecordCards } from '@/screens/admin/RecordCards';
import { WorkspaceHeaderActions } from '@/screens/admin/WorkspaceHeader';
import { profitLossEndpoint, useProfitLoss } from './api';
import { FinanceQueryError, FinanceScroll, financeStyles } from './components';
import { FinancePeriod } from './FinancePeriod';
import { financeDay, financeMoney } from './format';

const percentFormat = new Intl.NumberFormat('ru-RU');

/** PWA ProfitLossPage: «Прибыли и убытки (P&L)». */
export function ProfitLossRegister() {
  const { canAction } = usePermissions();
  const t = useT();
  const today = financeDay();
  const [period, setPeriod] = useState({ from: today.slice(0, 7) + '-01', to: today });
  const query = useProfitLoss(period);
  const params = 'from=' + encodeURIComponent(period.from) + '&to=' + encodeURIComponent(period.to);
  const rows = query.data?.rows ?? [];
  // Phones: the three columns fit the screen, nothing is scrolled sideways.
  const cards = useRecordCards();
  return (
    <FinanceScroll>
      <WorkspaceHeaderActions>
        {canAction('exportReports') ? <WarehouseWorkbook iconOnly url={profitLossEndpoint + '.xlsx?' + params}
          filename={`Прибыли и убытки ${period.from} — ${period.to}.xlsx`} disabled={!query.data} /> : null}
        <FinancePeriod from={period.from} to={period.to} onApply={setPeriod} />
      </WorkspaceHeaderActions>
      {query.isPending ? <Loading /> : query.isError ? <FinanceQueryError error={query.error} retry={() => void query.refetch()} /> : (
        <>
          {rows.length ? <View accessibilityLabel="Отчёт о прибылях и убытках" style={[financeStyles.card, styles.table]}>
            <SheetScrollView horizontal={!cards} scrollEnabled={!cards}>
              <View style={styles.content}>
                <View style={[styles.row, styles.head]}>
                  <Text style={[styles.label, cards && styles.labelFit, styles.headText]} translate>Статья</Text>
                  <Text style={[styles.amount, cards && styles.amountFit, styles.headText]} translate>Сумма</Text>
                  <Text style={[styles.percent, cards && styles.percentFit, styles.headText]} translate>Доля дохода</Text>
                </View>
                {rows.map((row, index) => (
                  <View key={index} style={[styles.row, !row.detail && styles.total]}>
                    <Text style={[styles.label, cards && styles.labelFit, row.detail ? styles.detail : styles.strong, row.detail && styles.indent]}>{row.label}</Text>
                    <Text style={[styles.amount, cards && styles.amountFit, row.detail ? styles.detail : styles.strong]}>
                      {financeMoney(row.value)}{row.partial ? <Text style={styles.partial} accessibilityLabel={t('Предварительный итог')}> *</Text> : null}
                    </Text>
                    <Text style={[styles.percent, cards && styles.percentFit, row.detail ? styles.detail : styles.strong]}>
                      {row.percent == null ? '—' : percentFormat.format(row.percent) + (row.partial ? '% *' : '%')}
                    </Text>
                  </View>
                ))}
              </View>
            </SheetScrollView>
          </View> : <EmptyState text="Нет данных за выбранный период" />}
          <Text style={financeStyles.muted} translate>
            Продажи учтены по дате закрытия чека, доходы и расходы — по дате сделки. Оплаты поставщикам относятся к дате поставки. Их включение в расходы задаёт категория «Поставки».
          </Text>
          {rows.some((row) => row.partial) ? <Text style={financeStyles.muted} translate>
            * Предварительный итог. У части продаж или складских операций нет подтверждённой себестоимости. В расчёт вошли только известные затраты.
          </Text> : null}
          {rows.some((row) => row.value == null) ? <Text style={financeStyles.muted} translate>
            Для части позиций неизвестна себестоимость. Зависящие от неё итоги отмечены прочерком.
          </Text> : null}
        </>
      )}
    </FinanceScroll>
  );
}

const styles = StyleSheet.create({
  table: { padding: 0, overflow: 'hidden' },
  content: { minWidth: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44, borderBottomWidth: 1, borderBottomColor: colors.border },
  head: { backgroundColor: colors.card },
  headText: { color: colors.textMuted, fontWeight: '600', fontSize: 13 },
  total: { backgroundColor: colors.background },
  label: { width: 240, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: fontSize.sm },
  indent: { paddingLeft: spacing.lg + spacing.sm },
  labelFit: { width: undefined, flex: 1 },
  amountFit: { width: 112, paddingHorizontal: spacing.sm },
  percentFit: { width: 72, paddingLeft: 0, paddingRight: spacing.md },
  amount: { width: 132, paddingHorizontal: spacing.md, textAlign: 'right', fontSize: fontSize.sm, fontVariant: ['tabular-nums'] },
  percent: { width: 112, paddingHorizontal: spacing.md, textAlign: 'right', fontSize: fontSize.sm, fontVariant: ['tabular-nums'] },
  detail: { color: colors.textSecondary },
  strong: { color: colors.textPrimary, fontWeight: '600' },
  partial: { color: colors.warning },
});
