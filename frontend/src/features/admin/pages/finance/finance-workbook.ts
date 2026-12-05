import { utils, write } from 'xlsx';

type WorkbookColumn = { label: string; width: number; format?: string };
export type WorkbookValue = string | number | Date | null;

export function financeWorkbook(title: string, columns: WorkbookColumn[], rows: WorkbookValue[][]) {
  const sheet = utils.aoa_to_sheet([columns.map(({ label }) => label), ...rows]);
  columns.forEach(({ format }, column) => {
    if (!format) return;
    for (let row = 1; row <= rows.length; row++) {
      const cell = sheet[utils.encode_cell({ r: row, c: column })];
      if (cell?.t === 'n') cell.z = format;
    }
  });
  sheet['!cols'] = columns.map(({ width }) => ({ wch: width }));
  const book = utils.book_new();
  utils.book_append_sheet(book, sheet, title);
  const bytes: ArrayBuffer = write(book, { type: 'array', bookType: 'xlsx', compression: true });
  return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
