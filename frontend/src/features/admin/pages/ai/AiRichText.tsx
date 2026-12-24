import type { ReactNode } from 'react';

const TOKENS = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;

/** Выделение, код и ссылки внутри строки. Адреса из ответа не открываются: остаётся только текст ссылки. */
function inline(text: string): ReactNode[] {
  return text.split(TOKENS).map((part, index) => {
    if (index % 2 === 0) return part;
    if (part.startsWith('**')) return <b key={index}>{part.slice(2, -2)}</b>;
    if (part.startsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>;
    return <span key={index}>{/^\[([^\]]+)\]/.exec(part)?.[1]}</span>;
  });
}

const cells = (line: string) => line.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
const isRule = (line: string | undefined) => !!line && line.includes('-') && /^\|?[\s:|-]+\|?$/.test(line.trim()) && line.includes('|');
/** «12 500», «−3,4%», «450 сом» — такие ячейки выравниваются по правому краю. */
const isNumber = (cell: string) => /^[+\-−]?\d[\d\s.,]*\s*(%|сом|шт|кг|г|л|мл)?$/.test(cell.replace(/\*\*/g, ''));

/** Ответ помощника: абзацы, заголовки, списки, таблицы и код. HTML из ответа не исполняется. */
export function AiRichText({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const blocks: ReactNode[] = [];
  for (let at = 0; at < lines.length;) {
    const line = lines[at].trim();
    const key = blocks.length;
    if (!line) { at++; continue; }
    if (line.startsWith('```')) {
      const code: string[] = [];
      for (at++; at < lines.length && !lines[at].trim().startsWith('```'); at++) code.push(lines[at]);
      at++;
      blocks.push(<pre key={key}><code>{code.join('\n')}</code></pre>);
      continue;
    }
    if (line.includes('|') && isRule(lines[at + 1])) {
      const head = cells(line), rows: string[][] = [];
      for (at += 2; at < lines.length && lines[at].includes('|'); at++) rows.push(cells(lines[at].trim()));
      const numeric = head.map((_, column) => rows.length > 0 && rows.every((row) => !row[column] || row[column] === '—' || isNumber(row[column])));
      blocks.push(
        <div key={key} className="ai-table-wrap">
          <table className="ai-table">
            <thead><tr>{head.map((cell, index) => <th key={index} className={numeric[index] ? 'ai-col-num text-right' : undefined}>{inline(cell)}</th>)}</tr></thead>
            <tbody>{rows.map((row, index) => <tr key={index}>{head.map((_, column) => <td key={column} className={numeric[column] ? 'ai-col-num' : undefined}>{inline(row[column] ?? '')}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) { blocks.push(<h4 key={key}>{inline(heading[2].replace(/\*\*/g, ''))}</h4>); at++; continue; }
    if (/^([-*_])\1{2,}$/.test(line)) { blocks.push(<hr key={key} />); at++; continue; }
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
        // Пустая строка между пунктами не обрывает нумерацию.
        if (!current && /^\s*(?:[-•*]|\d+[.)])\s+/.test(lines[at + 1] ?? '')) continue;
        break;
      }
      const list = items.map((item, index) => (
        <li key={index}>{inline(item.text)}{item.nested.length > 0 && <ul>{item.nested.map((nested, place) => <li key={place}>{inline(nested)}</li>)}</ul>}</li>
      ));
      blocks.push(ordered ? <ol key={key} start={Number(marker[2])}>{list}</ol> : <ul key={key}>{list}</ul>);
      continue;
    }
    if (line.startsWith('>')) { blocks.push(<blockquote key={key}>{inline(line.replace(/^>\s*/, ''))}</blockquote>); at++; continue; }
    blocks.push(<p key={key}>{inline(line)}</p>);
    at++;
  }
  return <div className="ai-rich">{blocks}</div>;
}
