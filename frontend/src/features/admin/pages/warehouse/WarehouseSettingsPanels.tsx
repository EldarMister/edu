import { useState } from 'react';
import { WorkspacePending } from '../../components/WorkspacePending';
import { apiError } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import {
  SettingsCheck, SettingsChecks, SettingsForm, SettingsRow, SettingsSection, SettingsSwitch,
} from '@/features/settings/SettingsLayout';
import { useWarehousePolicy, useUpdateWarehousePolicy } from './settings-api';
import { WRITEOFF_REASONS } from './stock-document-format';

/** Настройки → «Склад»: каждая настройка сохраняется сразу, поэтому у страницы нет кнопки «Сохранить». */
export function WarehouseSettingsPage() {
  const { canEditSection } = usePermissions();
  return <SettingsForm editable={canEditSection('settings')}><AccountingSettings /></SettingsForm>;
}

export function AccountingSettings() {
  const query = useWarehousePolicy();
  const update = useUpdateWarehousePolicy();
  const [error, setError] = useState('');
  const expenses = query.data?.expenseWriteoffReasons ?? [];
  async function change(patch: Parameters<typeof update.mutateAsync>[0]) {
    setError('');
    try {
      await update.mutateAsync(patch);
    } catch (err) {
      setError(apiError(err));
    }
  }
  if (query.isPending) return <WorkspacePending />;
  const data = query.data;
  return (
    <>
      {data && <>
        <SettingsSection title="Операции склада">
          <SettingsRow>
            <SettingsChecks>
              {([
                { key: 'warehouseProductionEnabled' as const, label: 'Производство полуфабрикатов', inUse: data.productionInUse },
                { key: 'warehouseProcessingEnabled' as const, label: 'Переработки и разделка', inUse: data.processingInUse },
              ]).map((option) => <SettingsSwitch key={option.key} label={option.label}
                checked={data[option.key] || option.inUse} disabled={update.isPending || option.inUse}
                hint={option.inUse ? 'Раздел доступен для существующих рецептур и документов.' : undefined}
                onChange={(checked) => void change({ [option.key]: checked })} />)}
            </SettingsChecks>
          </SettingsRow>
        </SettingsSection>
        <SettingsSection title="Списания в отчёте о прибылях и убытках"
          intro="Выберите причины, которые нужно включить в расходы. Остальные списания войдут в себестоимость.">
          <SettingsRow>
            <SettingsChecks>
              {WRITEOFF_REASONS.map(({ value, label }) => <SettingsCheck key={value} label={label}
                checked={expenses.includes(value)} disabled={update.isPending}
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
                disabled={update.isPending}
                hint={data.allowNegativeIngredientStock
                  ? 'При отрицательном остатке себестоимость будет предварительной. Оформляйте поставки вовремя.' : undefined}
                onChange={(checked) => void change({ allowNegativeIngredientStock: checked })} />
            </SettingsChecks>
          </SettingsRow>
        </SettingsSection>
      </>}
      {(error || query.isError) && (
        <p role="alert" className="settings-hint" data-tone="danger">
          {error || apiError(query.error)}
        </p>
      )}
    </>
  );
}
