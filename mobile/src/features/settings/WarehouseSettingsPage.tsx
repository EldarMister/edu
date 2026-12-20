import React, { useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useWarehousePolicy, useUpdateWarehousePolicy, type WarehousePolicyInput } from '@/services/api/warehouse';
import { AdminLoadingSkeleton } from '@/screens/admin/AdminLoadingSkeleton';
import { builtinWriteoffReasons } from '@/screens/admin/WarehouseWriteoffReasonField';
import {
  SettingsCheck, SettingsChecks, SettingsForm, SettingsSwitch, SettingsHint, SettingsRow, SettingsSection, settingsStyles,
} from './SettingsLayout';

/** PWA WarehouseSettingsPage: «Склад» → «Складской учёт». Every option saves at once, so there is no save bar. */
export function WarehouseSettingsPage() {
  const { canEditSection } = usePermissions();
  const query = useWarehousePolicy();
  if (query.isPending) return <AdminLoadingSkeleton layout="form" />;
  return <SettingsForm editable={canEditSection('settings')}><WarehouseAccountingSettings /></SettingsForm>;
}

/** PWA AccountingSettings: warehouse operations, write-offs in P&L and negative stock. */
function WarehouseAccountingSettings() {
  const query = useWarehousePolicy();
  const mutation = useUpdateWarehousePolicy();
  const inFlight = useRef(false);
  const [error, setError] = useState('');
  async function change(body: WarehousePolicyInput) {
    if (inFlight.current) return;
    inFlight.current = true;
    setError('');
    try {
      await mutation.mutateAsync(body);
    } catch (cause) {
      setError(apiError(cause));
    } finally {
      inFlight.current = false;
    }
  }

  const data = query.data;
  const expenses = data?.expenseWriteoffReasons ?? [];
  return <>
    {data ? <>
      <SettingsSection title="Операции склада">
        <SettingsRow>
          <SettingsChecks>
            {([
              { key: 'warehouseProductionEnabled' as const, label: 'Производство полуфабрикатов', inUse: data.productionInUse },
              { key: 'warehouseProcessingEnabled' as const, label: 'Переработки и разделка', inUse: data.processingInUse },
            ]).map((option) => <SettingsSwitch key={option.key} label={option.label}
              checked={data[option.key] || option.inUse} disabled={mutation.isPending || option.inUse}
              hint={option.inUse ? 'Раздел доступен для существующих рецептур и документов.' : undefined}
              onChange={(checked) => void change({ [option.key]: checked })} />)}
          </SettingsChecks>
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title="Списания в отчёте о прибылях и убытках"
        intro="Выберите причины, которые нужно включить в расходы. Остальные списания войдут в себестоимость.">
        <SettingsRow>
          <SettingsChecks>
            {builtinWriteoffReasons.map(({ value, label }) => <SettingsCheck key={value} label={label}
              checked={expenses.includes(value)} disabled={mutation.isPending}
              onChange={(checked) => void change({
                expenseWriteoffReasons: checked ? [...expenses, value] : expenses.filter((reason) => reason !== value),
              })} />)}
          </SettingsChecks>
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title="Отрицательные остатки">
        <SettingsRow>
          <SettingsChecks>
            <SettingsSwitch label="Разрешить продажи при нехватке товара" checked={data.allowNegativeIngredientStock}
              disabled={mutation.isPending}
              hint={data.allowNegativeIngredientStock
                ? 'При отрицательном остатке себестоимость будет предварительной. Оформляйте поставки вовремя.' : undefined}
              onChange={(checked) => void change({ allowNegativeIngredientStock: checked })} />
          </SettingsChecks>
        </SettingsRow>
      </SettingsSection>
    </> : null}
    {error || query.isError ? <SettingsHint tone="danger" alert>{error || apiError(query.error)}</SettingsHint> : null}
    {query.isError ? <Button title="Повторить" size="md" variant="secondary" style={{ ...settingsStyles.button, alignSelf: 'flex-start', marginTop: 8 }}
      onPress={() => void query.refetch()} /> : null}
  </>;
}
