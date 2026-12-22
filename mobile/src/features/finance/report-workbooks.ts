import type { FinanceAccount } from './api';
import { cashFlowRows, type FlowColumn, type FlowLine } from './cash-flow-table';
import type { RegisterColumn } from './FinanceRegister';
import { financeDay } from './format';
import { transactionReport, type TransactionFilters, type TransactionReportData } from './transaction-report';
import { financeWorkbook } from './workbook';

/** PWA transaction-workbook.ts and cash-flow-workbook.ts: the reports as .xlsx, in base64. */
export function transactionWorkbook(data: TransactionReportData & { canViewAll: boolean }, filters: TransactionFilters, columns: RegisterColumn[]) {
  const report = transactionReport(data, filters);
  const visible = columns.filter(({ key }) => key !== 'balance' || data.canViewAll);
  const rows = report.entries.map((entry) => {
    const cells = { ...report.values(entry), date: financeDay(new Date(entry.occurredAt)) };
    return visible.map(({ key }) => cells[key as keyof typeof cells]);
  });
  return financeWorkbook('Транзакции', visible.map(({ label, key, width }) => ({
    label, width: width ? Math.ceil(width / 7) : 20, format: key === 'amount' || key === 'balance' ? '#,##0.00' : undefined,
  })), rows);
}

export function cashFlowWorkbook(lines: FlowLine[], columns: FlowColumn[], accounts: Map<string, FinanceAccount>) {
  return financeWorkbook('Движение денег', [
    { label: 'Статья', width: 42 },
    ...columns.map(({ label, percent }) => ({ label, width: Math.max(15, label.length + 2), format: percent ? '0.00%' : '#,##0.00' })),
  ], cashFlowRows(lines, columns, accounts));
}
