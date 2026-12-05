import { financeDay } from './finance-format';
import { financeWorkbook } from './finance-workbook';
import type { RegisterColumn } from './FinanceRegister';
import { transactionReport } from './transaction-report';

export function transactionWorkbook(data: Parameters<typeof transactionReport>[0] & { canViewAll: boolean },
  filters: Parameters<typeof transactionReport>[1], columns: RegisterColumn[]) {
  const report = transactionReport(data, filters);
  const visible = columns.filter(({ key }) => key !== 'balance' || data.canViewAll);
  const rows = report.entries.map((entry) => {
    const cells = { ...report.values(entry), date: financeDay(new Date(entry.occurredAt)) };
    return visible.map(({ key }) => cells[key as keyof typeof cells]);
  });
  return financeWorkbook('Транзакции', visible.map(({ label, key, width }) => ({
    label, width: typeof width === 'number' ? Math.ceil(width / 7) : 20,
    format: key === 'amount' || key === 'balance' ? '#,##0.00' : undefined,
  })), rows);
}
