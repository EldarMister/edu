/** Text of a register's files: PWA FinanceRegister downloadRegister / printRegister and lib/report-output printReport. */
export type RegisterOutput = (string | number | null)[][];

const money = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character] ?? character);

/** Numbers with a comma, so that Excel reads them; a text that looks like a formula is quoted. */
export function registerCsv(output: RegisterOutput) {
  return output.map((row) => row.map((value) => {
    if (typeof value === 'number') return value.toFixed(2).replace('.', ',');
    const text = value ?? '';
    const safe = /^[=+\-@]/.test(text.trimStart()) ? "'" + text : text;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(';')).join('\r\n');
}

/** The first row is the header. `caption` is the line under the title: the period and the filters. */
export function registerHtml(title: string, output: RegisterOutput, { caption = '', landscape = false } = {}) {
  const row = (values: RegisterOutput[number], tag: 'th' | 'td') => '<tr>' + values.map((value) => {
    const text = typeof value === 'number' ? money.format(value) : value ?? '';
    return `<${tag}${typeof value === 'number' ? ' class="number"' : ''}>${escapeHtml(text)}</${tag}>`;
  }).join('') + '</tr>';
  const [head = [], ...body] = output;
  return '<!doctype html><html lang="ru"><meta charset="utf-8"><style>'
    + `@page{margin:10mm${landscape ? ';size:landscape' : ''}}body{font:13px system-ui,sans-serif;color:#000;background:#fff}`
    + 'table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:8px;border-bottom:1px solid #aaa}'
    + 'th{font-weight:600}tr{break-inside:avoid}.number{white-space:nowrap}td{white-space:pre-wrap}</style>'
    + `<h1>${escapeHtml(title)}</h1>` + (caption ? `<p>${escapeHtml(caption)}</p>` : '')
    + `<table><thead>${row(head, 'th')}</thead><tbody>${body.map((values) => row(values, 'td')).join('')}</tbody></table></html>`;
}
