import { useState } from 'react';
import { Text } from '@/components/typography';
import { SheetScrollView } from '@/components/BottomSheet';
import { EmptyState, Loading } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { CashFlowRegister } from '@/features/finance/CashFlow';
import { CashShiftRegister } from '@/features/finance/CashShifts';
import { CashHandoverRegister } from '@/features/finance/CashHandover';
import { FinancePeriod } from '@/features/finance/FinancePeriod';
import { PayrollRegister } from '@/features/finance/Payroll';
import { ProfitLossRegister } from '@/features/finance/ProfitLoss';
import { AccountDirectory, CategoryDirectory, TransactionRegister } from '@/features/finance/Registers';
import { useFinance } from '@/features/finance/api';
import { FinanceQueryError, financeStyles } from '@/features/finance/components';
import { financeDay } from '@/features/finance/format';
import { spacing } from '@/theme';

import type { CashHandoverFilter, FinanceView } from '@/navigation/adminWorkspaceNavigation';

function cashFlowStart(today: string) {
  const start = new Date(today.slice(0, 7) + '-01T00:00:00Z');
  start.setUTCMonth(start.getUTCMonth() - 2);
  return start.toISOString().slice(0, 10);
}

export function FinanceScreen({ view, handover, initialAccountId, onOpenAccountCashFlow, onOpenPurchase, onOpenCashShiftSettings }: {
  view: FinanceView;
  handover?: CashHandoverFilter;
  initialAccountId?: string;
  onOpenAccountCashFlow?: (accountId: string) => void;
  onOpenPurchase?: (purchaseId: string) => void;
  onOpenCashShiftSettings?: () => void;
}) {
  const { canAction, canSection, canEditSection, officeLevel } = usePermissions();
  const canViewShifts = canSection('finance') || canAction('financeCashShifts');
  // In the cash desk's back office the shifts are read-only below the full level.
  const canManageShifts = canSection('finance') ? canEditSection('finance')
    : canAction('financeCashShifts') && officeLevel('cashShifts') === 'full';
  return (
    <SheetScrollView key={view} style={financeStyles.page} contentContainerStyle={[financeStyles.body, { padding: spacing.md }]}
      keyboardShouldPersistTaps="handled">
      {view === 'profitLoss' ? <ProfitLossRegister />
        : view === 'cashShifts' ? (
          canViewShifts ? <CashShiftRegister canManage={canManageShifts} onOpenSettings={onOpenCashShiftSettings} /> : <EmptyState text="Нет доступа к кассовым сменам" />
        ) : view === 'cashHandover' ? (
          <CashHandoverRegister key={handover ? handover.date + ':' + handover.employeeId : 'all'} initialFilter={handover}
            allowExport={canAction('exportReports') || canEditSection('finance')} />
        ) : <FinanceOverview key={view === 'cashFlow' ? initialAccountId : undefined} view={view}
           initialAccountId={view === 'cashFlow' ? initialAccountId : undefined}
           onOpenAccountCashFlow={onOpenAccountCashFlow} onOpenPurchase={onOpenPurchase}
           allowExport={canAction('exportReports') || canEditSection('finance')} />}
    </SheetScrollView>
  );
}

function FinanceOverview({ view, allowExport, initialAccountId, onOpenAccountCashFlow, onOpenPurchase }: {
  view: Exclude<FinanceView, 'cashShifts' | 'cashHandover' | 'profitLoss'>;
  allowExport: boolean;
  initialAccountId?: string;
  onOpenAccountCashFlow?: (accountId: string) => void;
  onOpenPurchase?: (purchaseId: string) => void;
}) {
  const today = financeDay();
  const [transactionPeriod, setTransactionPeriod] = useState({ from: '', to: '' });
  const [flowPeriod, setFlowPeriod] = useState({ from: cashFlowStart(today), to: today });
  const [flowAccounts, setFlowAccounts] = useState(() => initialAccountId ? [initialAccountId] : []);
  const rangeValid = view !== 'cashFlow' || (!!flowPeriod.from && !!flowPeriod.to && flowPeriod.from <= flowPeriod.to);
  const finance = useFinance({
    from: view === 'transactions' ? transactionPeriod.from || '2000-01-01' : view === 'cashFlow' ? flowPeriod.from : undefined,
    to: view === 'transactions' ? transactionPeriod.to || today : view === 'cashFlow' ? flowPeriod.to : undefined,
    accountIds: view === 'cashFlow' && flowAccounts.length ? flowAccounts.join(',') : undefined,
  }, rangeValid);
  const period = view === 'transactions'
    ? <FinancePeriod includeAll from={transactionPeriod.from} to={transactionPeriod.to} onApply={setTransactionPeriod} />
    : view === 'cashFlow' ? <FinancePeriod from={flowPeriod.from} to={flowPeriod.to}
      allFrom={finance.data?.flow?.firstFinancialDay} onApply={setFlowPeriod} /> : null;
  return (
    <>
      {period}
      {!rangeValid ? <Text style={financeStyles.error} translate>Укажите начало и конец периода.</Text>
        : finance.isPending ? <Loading />
        : finance.isError ? <FinanceQueryError error={finance.error} retry={() => void finance.refetch()} />
        : view === 'payroll' ? <PayrollRegister data={finance.data} />
        : view === 'accounts' ? <AccountDirectory data={finance.data} onOpenCashFlow={onOpenAccountCashFlow} />
        : view === 'categories' ? <CategoryDirectory data={finance.data} />
        : view === 'cashFlow' ? finance.data.flow ? (
          <CashFlowRegister data={finance.data} flow={finance.data.flow} from={flowPeriod.from} to={flowPeriod.to} accounts={flowAccounts}
            onAccounts={setFlowAccounts} allowExport={allowExport} />
        ) : <EmptyState text="Отчёт недоступен." />
        : <TransactionRegister data={finance.data} allowExport={allowExport} filtered={!!transactionPeriod.from}
          onResetPeriod={() => setTransactionPeriod({ from: '', to: '' })} onOpenPurchase={onOpenPurchase} />}
    </>
  );
}
