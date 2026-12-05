import { cashFlowRows, type FlowColumn, type FlowLine } from './cash-flow-table';
import type { FinanceAccount } from './api';
import { financeWorkbook } from './finance-workbook';

export function cashFlowWorkbook(lines: FlowLine[], columns: FlowColumn[], accounts: Map<string, FinanceAccount>): Blob {
  return financeWorkbook('Движение денег', [
    { label: 'Статья', width: 42 },
    ...columns.map(({ label, percent }) => ({ label, width: Math.max(15, label.length + 2), format: percent ? '0.00%' : '#,##0.00' })),
  ], cashFlowRows(lines, columns, accounts));
}
