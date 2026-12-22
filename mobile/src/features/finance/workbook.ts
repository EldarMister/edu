/**
 * A one-sheet .xlsx without a library: PWA finance-workbook.ts builds the same sheet with SheetJS. The package is a
 * plain (stored) zip of the five parts Excel needs; the result is base64, as expo-file-system writes it.
 */
export type WorkbookColumn = { label: string; width: number; format?: string };
export type WorkbookValue = string | number | null;

const encoder = new TextEncoder();
const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelations = 'http://schemas.openxmlformats.org/package/2006/relationships';

// Control characters are not allowed in XML at all.
const xml = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
})[character] ?? character);

/** 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number) {
  let name = '';
  for (let rest = index + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) name = String.fromCharCode(65 + (rest - 1) % 26) + name;
  return name;
}

const crcTable = Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

export function crc32(bytes: Uint8Array) {
  let value = 0xffffffff;
  for (let index = 0; index < bytes.length; index++) value = crcTable[(value ^ bytes[index]) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function zip(files: { name: string; content: string }[]) {
  const chunks: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  const record = (size: number, fields: [number, number, 2 | 4][]) => {
    const view = new DataView(new ArrayBuffer(size));
    for (const [at, value, bytes] of fields) {
      if (bytes === 2) view.setUint16(at, value, true);
      else view.setUint32(at, value, true);
    }
    return new Uint8Array(view.buffer);
  };
  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.content);
    const crc = crc32(data);
    // 0x21: 1 January 1980, the first date a zip can hold; 0x800: names in UTF-8.
    const local = record(30, [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x800, 2], [12, 0x21, 2], [14, crc, 4],
      [18, data.length, 4], [22, data.length, 4], [26, name.length, 2]]);
    directory.push(record(46, [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x800, 2], [14, 0x21, 2], [16, crc, 4],
      [20, data.length, 4], [24, data.length, 4], [28, name.length, 2], [42, offset, 4]]), name);
    chunks.push(local, name, data);
    offset += local.length + name.length + data.length;
  }
  const directorySize = directory.reduce((size, part) => size + part.length, 0);
  const end = record(22, [[0, 0x06054b50, 4], [8, files.length, 2], [10, files.length, 2], [12, directorySize, 4], [16, offset, 4]]);
  const parts = [...chunks, ...directory, end];
  const bytes = new Uint8Array(offset + directorySize + end.length);
  let position = 0;
  for (const part of parts) {
    bytes.set(part, position);
    position += part.length;
  }
  return bytes;
}

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array) {
  const chunks: string[] = [];
  let chunk = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const value = (bytes[index] << 16) | ((bytes[index + 1] ?? 0) << 8) | (bytes[index + 2] ?? 0);
    chunk += alphabet[value >>> 18] + alphabet[(value >>> 12) & 63]
      + (index + 1 < bytes.length ? alphabet[(value >>> 6) & 63] : '=')
      + (index + 2 < bytes.length ? alphabet[value & 63] : '=');
    if (chunk.length >= 8192) { chunks.push(chunk); chunk = ''; }
  }
  return chunks.join('') + chunk;
}

export function financeWorkbook(title: string, columns: WorkbookColumn[], rows: WorkbookValue[][]) {
  const formats = [...new Set(columns.flatMap(({ format }) => format ? [format] : []))];
  const cell = (value: WorkbookValue, row: number, column: number) => {
    const reference = columnName(column) + row;
    if (value == null || value === '') return '';
    if (typeof value === 'number') {
      const format = row > 1 ? columns[column]?.format : undefined;
      return `<c r="${reference}"${format ? ` s="${formats.indexOf(format) + 1}"` : ''}><v>${Number.isFinite(value) ? value : 0}</v></c>`;
    }
    return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
  };
  const sheetRows = [columns.map(({ label }): WorkbookValue => label), ...rows].map((values, index) =>
    `<row r="${index + 1}">${values.map((value, column) => cell(value, index + 1, column)).join('')}</row>`).join('');
  const sheet = header + `<worksheet xmlns="${main}"><cols>${columns.map(({ width }, index) =>
    `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>${sheetRows}</sheetData></worksheet>`;
  // 164 is the first number a workbook's own format may take.
  const styles = header + `<styleSheet xmlns="${main}">`
    + (formats.length ? `<numFmts count="${formats.length}">${formats.map((format, index) =>
      `<numFmt numFmtId="${164 + index}" formatCode="${xml(format)}"/>`).join('')}</numFmts>` : '')
    + '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>'
    + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${formats.length + 1}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>`
    + formats.map((_, index) => `<xf numFmtId="${164 + index}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join('')
    + '</cellXfs></styleSheet>';
  // A sheet name is at most 31 characters without []:*?/\.
  const sheetName = title.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31);
  return bytesToBase64(zip([
    { name: '[Content_Types].xml', content: header + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
    { name: '_rels/.rels', content: header + `<Relationships xmlns="${packageRelations}">`
      + `<Relationship Id="rId1" Type="${relations}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', content: header + `<workbook xmlns="${main}" xmlns:r="${relations}"><sheets>`
      + `<sheet name="${xml(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', content: header + `<Relationships xmlns="${packageRelations}">`
      + `<Relationship Id="rId1" Type="${relations}/worksheet" Target="worksheets/sheet1.xml"/>`
      + `<Relationship Id="rId2" Type="${relations}/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/worksheets/sheet1.xml', content: sheet },
    { name: 'xl/styles.xml', content: styles },
  ]));
}
