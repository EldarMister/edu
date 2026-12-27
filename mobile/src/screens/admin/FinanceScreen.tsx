import { useState } from 'react';
import { View } from '@/components/themed';
import { EmptyState, Loading } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { CashFlowRegister } from '@/features/finance/CashFlow';
import { CashShiftRegister } from '@/features/finance/CashShifts';
import { CashHandoverRegister } from '@/features/finance/CashHandover';
import { FinancePeriod } from '@/features/finance/FinancePeriod';
import { PayrollRegister } from '@/features/finance/Payroll';
import { ProfitLossRegister } from '@/features/finance/ProfitLoss';
import { AccountDirectory, CategoryDirectory, TransactionRegister, emptyTransactionFilters, type TransactionScope } from '@/features/finance/Registers';
import { useFinance } from '@/features/finance/api';
import { FinanceQueryError, FinanceScroll, financeStyles } from '@/features/finance/components';
import { financeDay } from '@/features/finance/format';
import { WorkspaceHeaderActions } from '@/screens/admin/WorkspaceHeader';

import type { CashHandoverFilter, FinanceView } from '@/navigation/adminWorkspaceNavigation';

const ALL_TRANSACTIONS_FROM = '2000-01-01';

function cashFlowStart(today: string) {
  const start = new Date(today.slice(0, 7) + '-01T00:00:00Z');
  start.setUTCMonth(start.getUTCMonth() - 2);
  return start.toISOString().slice(0, 10);
}

export function FinanceScreen({ view, handover, initialAccountId, newTransaction, onOpenAccountCashFlow, onOpenPurchase, onOpenCashShiftSettings }: {
  view: FinanceView;
  handover?: CashHandoverFilter;
  initialAccountId?: string;
  /** «Добавить расход» of the statistics: the journal opens with the form of a new transaction. */
  newTransaction?: boolean;
  onOpenAccountCashFlow?: (accountId: string) => void;
  onOpenPurchase?: (purchaseId: string) => void;
  onOpenCashShiftSettings?: () => void;
}) {
  const { canAction, canSection, canEditSection, officeLevel } = usePermissions();
  const canViewShifts = canSection('finance') || canAction('financeCashShifts');
  // In the cash desk's back office the shifts are read-only below the full level.
  const canManageShifts = canSection('finance') ? canEditSection('finance')
    : canAction('financeCashShifts') && officeLevel('cashShifts') === 'full';
  // Every page owns its scroll: an editor takes the place of the register with its own header and footer.
  return <View style={financeStyles.page} key={view}>
    {view === 'profitLoss' ? <ProfitLossRegister />
      : view === 'cashShifts' ? (
        canViewShifts ? <CashShiftRegister canManage={canManageShifts} onOpenSettings={onOpenCashShiftSettings} /> : <EmptyState text="Нет доступа к кассовым сменам" />
      ) : view === 'cashHandover' ? (
        <CashHandoverRegister key={handover ? handover.date + ':' + handover.employeeId : 'all'} initialFilter={handover} />
      ) : <FinanceOverview key={view === 'cashFlow' ? initialAccountId : undefined} view={view}
        initialAccountId={view === 'cashFlow' ? initialAccountId : undefined} newTransaction={newTransaction}
        onOpenAccountCashFlow={onOpenAccountCashFlow} onOpenPurchase={onOpenPurchase} />}
  </View>;
}

function FinanceOverview({ view, initialAccountId, newTransaction = false, onOpenAccountCashFlow, onOpenPurchase }: {
  view: Exclude<FinanceView, 'cashShifts' | 'cashHandover' | 'profitLoss'>;
  initialAccountId?: string;
  newTransaction?: boolean;
  onOpenAccountCashFlow?: (accountId: string) => void;
  onOpenPurchase?: (purchaseId: string) => void;
}) {
  const today = financeDay();
  const [transactionPeriod, setTransactionPeriod] = useState({ from: '', to: '' });
  const [transactionFilters, setTransactionFilters] = useState<TransactionScope>(emptyTransactionFilters);
  const [creating, setCreating] = useState(newTransaction);
  const [flowPeriod, setFlowPeriod] = useState({ from: cashFlowStart(today), to: today });
  const [flowAccounts, setFlowAccounts] = useState(() => initialAccountId ? [initialAccountId] : []);
  // The first day the journal can start with: PWA «За всё время» of the transactions.
  const transactionRange = { from: transactionPeriod.from || ALL_TRANSACTIONS_FROM, to: transactionPeriod.to || today };
  const finance = useFinance({
    from: view === 'transactions' ? transactionRange.from : view === 'cashFlow' ? flowPeriod.from : undefined,
    to: view === 'transactions' ? transactionRange.to : view === 'cashFlow' ? flowPeriod.to : undefined,
    accountIds: view === 'cashFlow' && flowAccounts.length ? flowAccounts.join(',') : undefined,
  }, true);
  const period = view === 'transactions'
    ? <FinancePeriod allFrom={ALL_TRANSACTIONS_FROM} from={transactionRange.from} to={transactionRange.to}
      onApply={(next) => setTransactionPeriod(next.from === ALL_TRANSACTIONS_FROM && next.to === today ? { from: '', to: '' } : next)} />
    : view === 'cashFlow' ? <FinancePeriod from={flowPeriod.from} to={flowPeriod.to}
      allFrom={finance.data?.flow?.firstFinancialDay} onApply={setFlowPeriod} /> : null;
  if (finance.isPending || finance.isError || (view === 'cashFlow' && !finance.data.flow)) return <FinanceScroll>
    {period ? <WorkspaceHeaderActions>{period}</WorkspaceHeaderActions> : null}
    {finance.isPending ? <Loading /> : finance.isError ? <FinanceQueryError error={finance.error} retry={() => void finance.refetch()} />
      : <EmptyState text="Отчёт недоступен." />}
  </FinanceScroll>;
  return view === 'payroll' ? <PayrollRegister data={finance.data} />
    : view === 'accounts' ? <AccountDirectory data={finance.data} onOpenCashFlow={onOpenAccountCashFlow} />
    : view === 'categories' ? <CategoryDirectory data={finance.data} />
    : view === 'cashFlow' ? finance.data.flow ? <CashFlowRegister data={finance.data} flow={finance.data.flow} from={flowPeriod.from} to={flowPeriod.to}
      accounts={flowAccounts} onAccounts={setFlowAccounts} period={period} /> : null
    : <FinanceScroll><TransactionRegister data={finance.data} period={period} range={transactionRange} periodActive={!!transactionPeriod.from}
      onResetPeriod={() => setTransactionPeriod({ from: '', to: '' })} filters={transactionFilters}
      creating={creating} onCreating={setCreating}
      onFilters={(next) => setTransactionFilters((current) => ({ ...current, ...next }))} onOpenPurchase={onOpenPurchase} /></FinanceScroll>;
}
