/** Pure helpers of the «EDU AI» section: PWA pages/ai/ai-api.ts, EduAiPage, AiComposer, AiRichText and AiReportView. */
import type { AiCapability, AiMessage, AiMode, AiReport, AiStatus } from '@/services/api/ai';

export type AiUnit = 'g' | 'kg' | 'ml' | 'l' | 'pcs';
export type AiCellKind = 'text' | 'money' | 'number' | 'percent' | 'date';

export const UNIT_LABEL: Record<AiUnit, string> = { g: 'г', kg: 'кг', ml: 'мл', l: 'л', pcs: 'шт' };
export const UNITS_BY_TYPE: Record<'mass' | 'volume' | 'count', AiUnit[]> = { mass: ['g', 'kg'], volume: ['ml', 'l'], count: ['pcs'] };
export const ALL_UNITS: AiUnit[] = ['g', 'kg', 'ml', 'l', 'pcs'];
export const unitTypeOf = (unit: AiUnit) => (unit === 'g' || unit === 'kg' ? 'mass' : unit === 'ml' || unit === 'l' ? 'volume' : 'count');

/** «660.00» → «660», «1234.5» → «1 234,5». */
export function aiNumber(value: number | string | null | undefined, digits = 2) {
  if (value == null || value === '') return '—';
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return '—';
  return number.toLocaleString('ru-RU', { maximumFractionDigits: digits });
}

export function aiDate(iso: string | null | undefined) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/\s*г\.$/, '');
}

/** PWA EduAiPage fileSize: «1,4 МБ» or «12 КБ». */
export function aiFileSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

/** PWA AiReportView cell: an empty value is «no data», not zero. */
export function aiReportCell(value: string | number | null | undefined, kind: AiCellKind) {
  if (value == null || value === '') return '—';
  if (kind === 'money') return aiNumber(value);
  if (kind === 'number') return aiNumber(value, 3);
  if (kind === 'percent') return `${aiNumber(value, 1)}%`;
  if (kind === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10).split('-').reverse().join('.') + value.slice(10, 16);
  return String(value);
}

export type AiTextPart = { text: string; mark?: 'bold' | 'code' };
export type AiListItem = { parts: AiTextPart[]; nested: AiTextPart[][] };
export type AiTextBlock =
  | { type: 'p' | 'heading' | 'quote'; parts: AiTextPart[] }
  | { type: 'rule' }
  | { type: 'code'; text: string }
  /** «start» is there for a numbered list only. */
  | { type: 'list'; start?: number; items: AiListItem[] }
  | { type: 'table'; head: AiTextPart[][]; rows: AiTextPart[][][]; numeric: boolean[] };

const TOKENS = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;

/** **Bold**, `code` and links inside a line. Addresses of an answer are never opened: only the link's text stays. */
export function aiInline(text: string): AiTextPart[] {
  return text.split(TOKENS).map((part, index): AiTextPart => {
    if (index % 2 === 0) return { text: part };
    if (part.startsWith('**')) return { text: part.slice(2, -2), mark: 'bold' };
    if (part.startsWith('`')) return { text: part.slice(1, -1), mark: 'code' };
    return { text: /^\[([^\]]+)\]/.exec(part)?.[1] ?? '' };
  }).filter((part) => part.text !== '');
}

const tableCells = (line: string) => line.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
const isTableRule = (line: string | undefined) => !!line && line.includes('-') && /^\|?[\s:|-]+\|?$/.test(line.trim()) && line.includes('|');
/** «12 500», «−3,4%», «450 сом»: such cells are aligned to the right. */
const isNumberCell = (cell: string) => /^[+\-−]?\d[\d\s.,]*\s*(%|сом|шт|кг|г|л|мл)?$/.test(cell.replace(/\*\*/g, ''));

/** PWA AiRichText: paragraphs, headings, lists, tables, quotes and code. Markup of an answer is never executed. */
export function aiRichText(text: string): AiTextBlock[] {
  const lines = text.replace(/\r/g, '').split('\n');
  const blocks: AiTextBlock[] = [];
  for (let at = 0; at < lines.length;) {
    const line = lines[at].trim();
    if (!line) { at++; continue; }
    if (line.startsWith('```')) {
      const code: string[] = [];
      for (at++; at < lines.length && !lines[at].trim().startsWith('```'); at++) code.push(lines[at]);
      at++;
      blocks.push({ type: 'code', text: code.join('\n') });
      continue;
    }
    if (line.includes('|') && isTableRule(lines[at + 1])) {
      const head = tableCells(line), rows: string[][] = [];
      for (at += 2; at < lines.length && lines[at].includes('|'); at++) rows.push(tableCells(lines[at].trim()));
      blocks.push({
        type: 'table', head: head.map(aiInline), rows: rows.map((row) => head.map((_, column) => aiInline(row[column] ?? ''))),
        numeric: head.map((_, column) => rows.length > 0 && rows.every((row) => !row[column] || row[column] === '—' || isNumberCell(row[column]))),
      });
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) { blocks.push({ type: 'heading', parts: aiInline(heading[2].replace(/\*\*/g, '')) }); at++; continue; }
    if (/^([-*_])\1{2,}$/.test(line)) { blocks.push({ type: 'rule' }); at++; continue; }
    const marker = /^(?:([-•*])|(\d+)[.)])\s+/.exec(line);
    if (marker) {
      const ordered = !!marker[2], items: { text: string; nested: string[] }[] = [];
      for (; at < lines.length; at++) {
        const raw = lines[at], current = raw.trim();
        const item = /^(?:([-•*])|(\d+)[.)])\s+(.*)$/.exec(current);
        const inner = /^\s{2,}/.test(raw);
        if (item && items.length && inner && (ordered ? !!item[1] : true)) { items[items.length - 1].nested.push(item[3]); continue; }
        if (item && !!item[2] === ordered) { items.push({ text: item[3], nested: [] }); continue; }
        if (current && inner && items.length && !item) { items[items.length - 1].text += ` ${current}`; continue; }
        // An empty line between the items does not restart the numbering.
        if (!current && /^\s*(?:[-•*]|\d+[.)])\s+/.test(lines[at + 1] ?? '')) continue;
        break;
      }
      blocks.push({ type: 'list', ...(ordered ? { start: Number(marker[2]) } : {}),
        items: items.map((item) => ({ parts: aiInline(item.text), nested: item.nested.map(aiInline) })) });
      continue;
    }
    if (line.startsWith('>')) { blocks.push({ type: 'quote', parts: aiInline(line.replace(/^>\s*/, '')) }); at++; continue; }
    blocks.push({ type: 'p', parts: aiInline(line) });
    at++;
  }
  return blocks;
}

/**
 * Column widths of a table in an answer. The browser measures its cells; here they are estimated from the text: a number
 * keeps one line, a text column asks for its longest word and takes more only while that stays reasonable.
 */
export function aiTableWidths(head: string[], rows: string[][], numeric: boolean[]) {
  return head.map((label, column) => {
    const cells = rows.map((row) => row[column] ?? '');
    const natural = Math.max(label.length * 7, ...cells.map((cell) => cell.length * 8));
    if (numeric[column]) return Math.ceil(natural) + 16;
    const word = Math.max(label.length * 7, ...cells.flatMap((cell) => cell.split(/\s+/)).map((part) => part.length * 8));
    return Math.ceil(Math.min(240, Math.max(word, Math.min(natural, 150)))) + 16;
  });
}

/** An answer as text for «Скопировать» and «Поделиться»: tables are tab separated, so they paste into Excel. */
export function aiPlainText(message: Pick<AiMessage, 'text' | 'blocks'>, t: (key: string) => string) {
  const tables = message.blocks.flatMap((block) => {
    if (block.type !== 'report') return [];
    const { report } = block;
    return [[[t(report.title), report.period].filter(Boolean).join(' · '), report.columns.map((column) => t(column.label)).join('\t'),
      ...report.rows.map((row) => report.columns.map((column) => aiReportCell(row[column.key], column.kind)).join('\t'))].join('\n')];
  });
  return [message.text.replace(/\*\*/g, '').replace(/^#+\s*/gm, ''), ...tables].filter(Boolean).join('\n\n');
}

/** Rows of a report shown at once; two or three rows more are not worth folding. */
export const AI_REPORT_SHORT = 10;
export const aiReportRows = <T>(rows: T[], all: boolean) => (all || rows.length <= AI_REPORT_SHORT + 3 ? rows : rows.slice(0, AI_REPORT_SHORT));

export type AiChartPlan = { kind: 'trend' | 'rank' | 'columns'; label: string; valueKind: AiCellKind; points: { label: string; value: number }[] };

/** PWA ReportChart: a line for a trend (or negative values), rows for long labels, columns otherwise; no chart under two points. */
export function aiReportChart(report: Pick<AiReport, 'chart' | 'columns' | 'rows'>): AiChartPlan | null {
  const { chart, columns, rows } = report;
  const x = columns.find(({ key }) => key === chart?.x), y = columns.find(({ key }) => key === chart?.y);
  if (!chart || !x || !y) return null;
  const points = rows.map((row) => ({
    label: x.kind === 'date' ? aiReportCell(row[x.key], 'date').slice(0, 5) : aiReportCell(row[x.key], x.kind), value: Number(row[y.key]),
  })).filter(({ value }) => Number.isFinite(value));
  if (points.length < 2) return null;
  const kind = chart.type === 'line' || points.some(({ value }) => value < 0) ? 'trend'
    : points.length <= 12 && points.some(({ label }) => label.length > 6) ? 'rank' : 'columns';
  return { kind, label: y.label, valueKind: y.kind, points };
}

/** A link of the assistant: «?section=menu&view=recipes&editor=entry&id=…» opened in the current workspace. */
export type AiLinkTarget = { section: string | null; view: string | null; editor: string | null; id: string | null; params: Record<string, string> };

export function parseAiLink(href: string): AiLinkTarget {
  const params: Record<string, string> = {};
  const query = href.slice(href.indexOf('?') + 1).split('#')[0];
  for (const pair of query.split('&')) {
    if (!pair) continue;
    const at = pair.indexOf('=');
    const decode = (value: string) => {
      try { return decodeURIComponent(value.replace(/\+/g, ' ')); } catch { return value; }
    };
    params[decode(at < 0 ? pair : pair.slice(0, at))] = decode(at < 0 ? '' : pair.slice(at + 1));
  }
  return { section: params.section || null, view: params.view || null, editor: params.editor || null, id: params.id || null, params };
}

/** PWA NumberField: digits with «,» or «.»; an empty or unreadable entry is no value. */
export function aiParseNumber(text: string): { text: string; value: number | null } {
  const next = text.replace(/[^\d.,]/g, '');
  const number = Number(next.replace(',', '.'));
  return { text: next, value: next.trim() === '' || !Number.isFinite(number) ? null : number };
}

/** The spent part of the limit in percent; a server of the previous version reports the limit only as numbers. */
export const aiUsedPercent = (status: Pick<AiStatus, 'usedPercent' | 'used' | 'limit'>) =>
  status.usedPercent ?? (status.limit > 0 ? Math.min(100, status.used / status.limit * 100) : 0);
/** Whole percents: «100%» only when the limit is really spent. */
export const aiPercentText = (value: number) => (value > 0 && value < 1 ? '<1%' : `${Math.floor(value)}%`);
/** From here the meter turns to the warning colour (PWA data-high). */
export const AI_USED_HIGH = 80;

/** PWA AiComposer MODES: how the model picker names the modes. */
export const AI_MODE_TEXT: Record<AiMode, { name: string; about: string }> = {
  auto: { name: 'Авто', about: 'Сам решает: простое — быстро, сложное — умной моделью' },
  fast: { name: 'Быстрый', about: 'Короткие вопросы и простые действия' },
  smart: { name: 'Умный', about: 'Анализ, сравнения и расчёты' },
  deep: { name: 'Максимум', about: 'Прогнозы, поиск потерь и сложные задачи. Отвечает дольше и расходует больше лимита' },
};
export const aiModeName = (mode: AiMode) => AI_MODE_TEXT[mode]?.name ?? mode;

/** Examples of the home page: each is shown only when the person may see the data it needs. */
const EXAMPLES: { text: string; needs: AiCapability[] }[] = [
  { text: 'Покажи все транзакции за сегодня', needs: ['financeRead'] },
  { text: 'Почему изменилась выручка за неделю?', needs: ['reportSales', 'reportOrders'] },
  { text: 'Сколько сырья закупить на следующую неделю?', needs: ['reportStock', 'recipeContent'] },
  { text: 'Есть ли подозрительные отмены и возвраты?', needs: ['reportOrders'] },
  { text: 'Кто из официантов продаёт лучше?', needs: ['reportSales'] },
  { text: 'Какие остатки заканчиваются?', needs: ['reportStock'] },
];
export const aiExamples = (capabilities: Partial<Record<AiCapability, boolean>>) =>
  EXAMPLES.filter(({ needs }) => needs.every((need) => capabilities[need])).slice(0, 4).map(({ text }) => text);

export const aiGreeting = (hour: number) => (hour >= 5 && hour < 12 ? 'Доброе утро' : hour >= 12 && hour < 18 ? 'Добрый день' : 'Добрый вечер');

/** «Обработка заняла N с»: an answer never takes less than a second. */
export const aiTookSeconds = (durationMs: number | null | undefined) => (durationMs == null ? null : Math.max(1, Math.round(durationMs / 1000)));

/** The recording clock: «0:07», «2:00». */
export const aiClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** How bright a letter of the running status is (0–1): a light 1.8 s long runs along the text, as the PWA's gradient does. */
export const aiShimmer = (position: number, phase: number) => Math.max(0, 1 - Math.abs(position - (1.875 * phase - 0.25)) / 0.5);

/** A colour between two «#RRGGBB» ones. */
export function mixHex(from: string, to: string, share: number) {
  const part = (color: string, at: number) => parseInt(color.slice(at, at + 2), 16);
  return `#${[1, 3, 5].map((at) => Math.round(part(from, at) + (part(to, at) - part(from, at)) * share).toString(16).padStart(2, '0')).join('')}`;
}

/** Recognised speech goes on from what is already typed, within the message limit; it is not sent by itself. */
export function aiDictated(draft: string, text: string, max: number) {
  const before = draft.trimEnd();
  return (before ? `${before} ${text}` : text).slice(0, max);
}

/** The recorder's level in dBFS as the 0–1 height of a wave bar; PWA: the RMS of the samples × 5. */
export const aiVoiceLevel = (decibels: number | null | undefined, gain: number) =>
  (decibels == null || !Number.isFinite(decibels) ? 0 : Math.min(1, 10 ** (decibels / 20) * gain));
