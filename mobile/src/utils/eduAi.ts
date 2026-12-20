/** Pure helpers of the «EDU AI» section: PWA pages/ai/ai-api.ts, EduAiPage and AiReportView. */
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
  if (kind === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10).split('-').reverse().join('.');
  return String(value);
}

export type AiTextPart = { text: string; bold: boolean };
export type AiTextBlock = { type: 'p'; parts: AiTextPart[] } | { type: 'list'; items: AiTextPart[][] };

/** «**выделение**» inside a line. */
export function aiBoldParts(line: string): AiTextPart[] {
  return line.split('**').map((text, index) => ({ text, bold: index % 2 === 1 })).filter((part) => part.text !== '');
}

/** PWA RichText: paragraphs, «- …» / «1. …» lists and **bold**; headings lose their «#». Markup is never executed. */
export function aiRichText(text: string): AiTextBlock[] {
  const blocks: AiTextBlock[] = [];
  let list: string[] = [];
  const flush = () => {
    if (!list.length) return;
    blocks.push({ type: 'list', items: list.map(aiBoldParts) });
    list = [];
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const item = /^(?:[-•*]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) { list.push(item[1]); continue; }
    flush();
    if (line) blocks.push({ type: 'p', parts: aiBoldParts(line.replace(/^#+\s*/, '')) });
  }
  flush();
  return blocks;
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

/** The «Использовано N из M» meter: 0–100 %. */
export function aiUsageShare(used: number, limit: number) {
  return limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
}
