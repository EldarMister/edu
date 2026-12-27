import { useState } from 'react';
import { StyleSheet } from 'react-native';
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
  // The three columns always fit: nothing is scrolled sideways, and a wide screen is filled in the PWA's proportions.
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
            <View>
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
          </View> : <EmptyState text="Нет данных за выбранный период" />}
          <Text style={financeStyles.muted} translate>
            Продажи учтены по дате закрытия чека, доходы и расходы — по дате сделки. Оплаты поставщикам относятся к дате поставки. Их включение в расходы задаёт категория «Поставки».
          </Text>
          {rows.some((row) => row.label === 'Пересчёт стоимости склада' && row.value) ? <Text style={financeStyles.muted} translate>
            Пересчёт стоимости склада — разница в цене: поставка закрыла минус дороже или дешевле, чем товар был продан, либо товар вернули поставщику не по средней цене.
          </Text> : null}
          {rows.some((row) => row.partial) ? <Text style={financeStyles.muted} translate>
            * Предварительный итог. У части товара нет подтверждённой цены: он посчитан по последней известной.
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
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.border },
  head: { backgroundColor: colors.card },
  headText: { color: colors.textMuted, fontWeight: '600', fontSize: 13 },
  total: { backgroundColor: colors.background },
  label: { flex: 1, minWidth: 0, paddingHorizontal: 16, paddingVertical: spacing.sm, fontSize: 15 },
  indent: { paddingLeft: spacing.lg + spacing.sm },
  labelFit: { paddingHorizontal: spacing.md, fontSize: fontSize.sm },
  amountFit: { width: 112, paddingHorizontal: spacing.sm, fontSize: fontSize.sm },
  percentFit: { width: 72, paddingLeft: 0, paddingRight: spacing.md, fontSize: fontSize.sm },
  amount: { width: '22%', paddingHorizontal: 16, textAlign: 'right', fontSize: 15, fontVariant: ['tabular-nums'] },
  percent: { width: '23%', paddingHorizontal: 16, textAlign: 'right', fontSize: 15, fontVariant: ['tabular-nums'] },
  detail: { color: colors.textSecondary },
  strong: { color: colors.textPrimary, fontWeight: '600' },
  partial: { color: colors.warning },
});
