import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { parentPort, workerData } from 'node:worker_threads';
import { extname, join } from 'node:path';
import { PDFiumLibrary, type PDFiumPage } from '@hyzyla/pdfium';
import { PNG } from 'pngjs';
import { imageSize } from 'image-size';
import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import { readImportSpreadsheet } from './read-import-spreadsheet';
import { addInvoiceLayout, addSheet, newInvoicePreview, tsvWords, type InvoiceLayout, type InvoicePreview, type LayoutWord } from './invoice-lines';
import { betterInvoice, finishInvoice } from './invoice-validation';

export interface InvoiceFile { originalname: string; buffer: Uint8Array }
const tableExtensions = new Set(['.csv', '.xls', '.xlsx']);
const photoExtensions = new Set(['.jpg', '.jpeg', '.png']);
const documentLimit = 12;
const lineLimit = 300;

type Reading = { text: string; words: LayoutWord[] };
/** Страница документа: готовый текстовый слой, если он есть, и изображение для распознавания. */
type Page = { layer?: Reading; image: () => Promise<Buffer> };

async function ocrWorker(): Promise<Worker> {
  const langPath = await mkdtemp(join(tmpdir(), 'edu-invoice-ocr-'));
  try {
    await Promise.all(['rus', 'eng'].map(code => copyFile(
      require.resolve('@tesseract.js-data/' + code + '/4.0.0_best_int/' + code + '.traineddata.gz'),
      join(langPath, code + '.traineddata.gz'))));
    const worker = await createWorker('rus+eng', OEM.LSTM_ONLY, { langPath, cacheMethod: 'none', errorHandler: () => {} });
    await worker.setParameters({ preserve_interword_spaces: '1' });
    return worker;
  } finally { await rm(langPath, { recursive: true, force: true }); }
}

type PdfText = {
  _FPDFText_LoadPage(page: number): number; _FPDFText_ClosePage(text: number): void; _FPDFText_CountChars(text: number): number;
  _FPDFText_GetUnicode(text: number, index: number): number; _FPDFText_GetFontSize(text: number, index: number): number;
  _FPDFText_GetCharBox(text: number, index: number, left: number, right: number, bottom: number, top: number): number;
  _FPDFText_GetCharOrigin(text: number, index: number, x: number, y: number): number;
  _FPDFText_HasUnicodeMapError(text: number, index: number): number; _FPDFPage_GetRotation(page: number): number;
  wasmExports: { malloc(size: number): number; free(pointer: number): void }; HEAPU8: Uint8Array;
};

/**
 * Слова текстового слоя PDF с координатами. В таком PDF буквы и цифры уже точные,
 * поэтому распознавать картинку страницы не нужно — достаточно восстановить таблицу по положению слов.
 */
function pdfLayer(page: PDFiumPage): Reading | undefined {
  const { module, pageIdx } = page as unknown as { module: PdfText; pageIdx: number };
  if (typeof module?._FPDFText_GetCharBox !== 'function' || typeof pageIdx !== 'number') return undefined;
  // Coordinates of a rotated page are not in reading order; the rendered image is.
  if (module._FPDFPage_GetRotation?.(pageIdx)) return undefined;
  const textPage = module._FPDFText_LoadPage(pageIdx);
  if (!textPage) return undefined;
  const memory = module.wasmExports.malloc(48);
  try {
    const count = module._FPDFText_CountChars(textPage);
    if (!(count > 0) || count > 60_000) return undefined;
    const pageHeight = page.getOriginalSize().originalHeight;
    const words: (LayoutWord & { baseline: number })[] = [];
    const lines: string[] = [];
    let word: (LayoutWord & { baseline: number }) | undefined;
    let line = '';
    let unreadable = 0;
    const close = () => { if (word) { words.push(word); line += (line ? ' ' : '') + word.value; word = undefined; } };
    for (let i = 0; i < count; i++) {
      const code = module._FPDFText_GetUnicode(textPage, i);
      const char = code ? String.fromCodePoint(code) : '';
      if (char === '\n' || char === '\r') { close(); if (line) lines.push(line); line = ''; continue; }
      if (!char.trim() || code === 0xfffe || code === 0xffff) { close(); continue; }
      if (module._FPDFText_HasUnicodeMapError(textPage, i)) unreadable++;
      if (!module._FPDFText_GetCharBox(textPage, i, memory, memory + 8, memory + 16, memory + 24)) continue;
      module._FPDFText_GetCharOrigin(textPage, i, memory + 32, memory + 40);
      const [left, right, bottom, top, , baseline] = new Float64Array(module.HEAPU8.buffer.slice(memory, memory + 48));
      const fontSize = module._FPDFText_GetFontSize(textPage, i);
      const height = fontSize > 0 ? fontSize : Math.max(1, top - bottom);
      // Words of one printed line share the baseline even when their letters differ in height.
      const origin = Number.isFinite(baseline) ? baseline : bottom;
      if (word && (Math.abs(origin - word.baseline) > height * 0.3 || left - word.right > height * 0.6 || left < word.x - height)) close();
      if (!word) word = { x: left, right, baseline: origin, centerY: pageHeight - origin - height * 0.35, height, value: char };
      else { word.value += char; word.right = Math.max(word.right, right); word.x = Math.min(word.x, left); }
    }
    close();
    if (line) lines.push(line);
    const letters = words.reduce((sum, entry) => sum + entry.value.length, 0);
    // A scan with a few stray characters or a font without a Unicode map is read as an image instead.
    if (words.length < 5 || unreadable > letters * 0.1 || !words.some(entry => /\p{L}{3}/u.test(entry.value))) return undefined;
    return { text: lines.join('\n'), words: words.map(({ baseline: _baseline, ...entry }) => entry) };
  } catch { return undefined; }
  finally { module.wasmExports.free(memory); module._FPDFText_ClosePage(textPage); }
}

function assemble(readings: Reading[], writeoff: boolean, fromOcr: boolean) {
  const preview = newInvoicePreview();
  let layout: InvoiceLayout | undefined;
  readings.forEach((reading, index) => {
    const before = preview.lines.length;
    layout = addInvoiceLayout(preview, reading.words, reading.text, writeoff, layout) ?? layout;
    for (const line of preview.lines.slice(before)) line.page = index + 1;
    if (preview.lines.length === before) {
      preview.warnings.push('На одной из страниц не найдены позиции. Сверьте состав с оригиналом.');
      (preview.emptyPages ??= []).push(index + 1);
    }
  });
  preview.pageCount = readings.length;
  preview.method = fromOcr ? 'ocr' : 'pdf-text';
  return writeoff ? preview : finishInvoice(preview, fromOcr);
}
/** A text layer is exact, so only contradictions send it to OCR; an OCR reading is repeated on any doubt. */
const needsAnotherLook = (preview: InvoicePreview, writeoff: boolean) => !preview.lines.length
  || (!writeoff && preview.issues.some(issue => preview.method === 'ocr' || issue.severity === 'critical'));

/** Adds the words that only the second reading found (single digits and letters in table cells). */
function mergeReadings(base: Reading[], extra: Reading[]): Reading[] {
  const overlaps = (a: LayoutWord, b: LayoutWord) => a.x < b.right && b.x < a.right && Math.abs(a.centerY - b.centerY) < (a.height + b.height) / 2;
  return base.map((reading, page) => {
    const found = extra[page]?.words ?? [];
    const heights = reading.words.map(word => word.height).sort((a, b) => a - b);
    const usual = heights[heights.length >> 1] ?? 0;
    // A box much taller than a text line swallowed the line under it; the other reading has both lines apart.
    const kept = reading.words.filter(word => !(word.height > usual * 1.7 && found.some(other => other.height <= usual * 1.7 && overlaps(word, other))));
    return { text: reading.text, words: [...kept, ...found.filter(word => !kept.some(known => overlaps(word, known)))] };
  });
}

export async function recognizeInvoice(files: InvoiceFile[], writeoff = false) {
  if (!files.length || files.length > 2) throw new Error('Выберите одну таблицу, PDF или до двух фотографий одного документа.');
  let preview = newInvoicePreview();
  const pages: Page[] = [];
  let table = false;
  let worker: Worker | undefined;
  const release: (() => void)[] = [];
  const readings = new Map<PSM, Reading[]>();
  async function ocr(mode: PSM): Promise<Reading[]> {
    const known = readings.get(mode);
    if (known) return known;
    worker ??= await ocrWorker();
    await worker.setParameters({ tessedit_pageseg_mode: mode });
    const read: Reading[] = [];
    for (const page of pages) {
      const { data } = await worker.recognize(await page.image(), { rotateAuto: true }, { text: true, tsv: true });
      read.push({ text: data.text, words: tsvWords(data.tsv) });
    }
    readings.set(mode, read);
    return read;
  }
  try {
    for (const file of files) {
      const ext = extname(file.originalname).toLowerCase();
      const bytes = Buffer.from(file.buffer);
      if (!bytes.length) throw new Error('Загружен пустой файл.');
      if (files.length > 1 && !photoExtensions.has(ext)) throw new Error('Несколько файлов можно загрузить только для фотографий одного документа.');
      if (tableExtensions.has(ext)) {
        const recognized = readImportSpreadsheet(bytes, ext, true).map(cells => addSheet(preview, cells, writeoff));
        if (!recognized.some(Boolean)) throw new Error(writeoff
          ? 'Не найдены заголовки таблицы. Укажите столбцы «Наименование» и «Количество».'
          : 'Не найдены заголовки таблицы. Укажите столбцы «Наименование», «Количество» и «Цена» или «Сумма».');
        table = true;
      }
      else if (ext === '.pdf') {
        if (!bytes.subarray(0, 8).toString().startsWith('%PDF-')) throw new Error('Проверьте формат PDF.');
        const library = await PDFiumLibrary.init();
        release.push(() => library.destroy());
        const document = await library.loadDocument(bytes);
        release.push(() => document.destroy());
        if (document.getPageCount() > documentLimit) throw new Error('Загрузите PDF до 12 страниц.');
        for (const page of document.pages()) {
          const { originalWidth, originalHeight } = page.getOriginalSize();
          const scale = Math.min(2.7, 2400 / Math.max(originalWidth, originalHeight));
          if (!(scale > 0 && Number.isFinite(scale))) throw new Error('Не удалось прочитать размер страницы.');
          // The page is rendered only when its text layer is missing or does not add up.
          pages.push({ layer: pdfLayer(page), image: async () => {
            const image = await page.render({ scale, render: async ({ data, width, height }) => {
              const png = new PNG({ width, height });
              png.data = Buffer.from(data);
              return PNG.sync.write(png);
            } });
            return Buffer.from(image.data);
          } });
        }
      } else if (photoExtensions.has(ext)) {
        if (!(bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' || bytes.subarray(0, 3).toString('hex') === 'ffd8ff'))
          throw new Error('Выберите фотографию JPEG или PNG.');
        const { width, height } = imageSize(bytes);
        if (!(width > 0 && height > 0) || width * height > 25_000_000) throw new Error('Уменьшите фото до 25 мегапикселей и загрузите снова.');
        pages.push({ image: async () => bytes });
      } else throw new Error('Поддерживаются JPEG, PNG, PDF, CSV, XLS и XLSX.');
    }
    if (table) {
      preview.method = 'table';
      preview.attempts = 1;
      if (!writeoff) finishInvoice(preview, false);
    } else {
      // The document is read as a whole. When the result does not add up, it is read again another way
      // and the reading with fewer contradictions is kept; nothing is ever filled in by guesswork.
      const layered = pages.length > 0 && pages.every(page => page.layer);
      // Ruled tables: «single column» keeps the rows together, «sparse text» finds the lone digits it misses.
      // «Single block» loses whole rows of a ruled table and is kept only as the last resort.
      const attempts: (() => Promise<InvoicePreview>)[] = [
        ...(layered ? [async () => assemble(pages.map(page => page.layer!), writeoff, false)] : []),
        async () => assemble(await ocr(PSM.SINGLE_COLUMN), writeoff, true),
        async () => assemble(mergeReadings(await ocr(PSM.SINGLE_COLUMN), await ocr(PSM.SPARSE_TEXT)), writeoff, true),
        async () => assemble(await ocr(PSM.SPARSE_TEXT), writeoff, true),
        async () => assemble(await ocr(PSM.SINGLE_BLOCK), writeoff, true),
      ];
      let tried = 0;
      for (const attempt of attempts) {
        // The last resort is for a page where nothing else found a single position.
        if (tried === attempts.length - 1 && preview.lines.length) break;
        const next = await attempt();
        preview = tried++ ? betterInvoice(preview, next) : next;
        if (!needsAnotherLook(preview, writeoff)) break;
      }
      preview.attempts = tried;
    }
  } finally {
    for (const close of release.reverse()) try { close(); } catch { /* the document is already closed */ }
    await worker?.terminate();
  }
  if (writeoff && preview.lines.length > 200) throw new Error('Разделите документ на файлы по 200 позиций.');
  if (preview.lines.length > lineLimit) throw new Error('Разделите накладную на файлы по 300 позиций.');
  if (!preview.lines.length) throw new Error(writeoff
    ? 'Не удалось выделить позиции. Загрузите более чёткое фото или таблицу с количеством.'
    : 'Не удалось выделить позиции. Загрузите более чёткое фото или таблицу с количеством и ценой.');
  preview.warnings = preview.warnings.slice(0, 25);
  return preview;
}

export interface InvoicePageImage { page: number; mime: 'image/png' | 'image/jpeg'; data: Uint8Array }

/**
 * Изображения выбранных страниц документа (нумерация с 1, как в InvoiceLine.page) и общее число страниц.
 * Страницы PDF отрисовываются, фотографии отдаются как есть.
 */
export async function invoicePageImages(files: InvoiceFile[], wanted: number[]): Promise<{ pageCount: number; images: InvoicePageImage[] }> {
  const images: InvoicePageImage[] = [];
  const release: (() => void)[] = [];
  let pageCount = 0;
  try {
    for (const file of files) {
      const ext = extname(file.originalname).toLowerCase();
      const bytes = Buffer.from(file.buffer);
      if (ext === '.pdf') {
        const library = await PDFiumLibrary.init();
        release.push(() => library.destroy());
        const document = await library.loadDocument(bytes);
        release.push(() => document.destroy());
        if (document.getPageCount() > documentLimit) throw new Error('Загрузите PDF до 12 страниц.');
        for (const page of document.pages()) {
          pageCount++;
          if (!wanted.includes(pageCount)) continue;
          const { originalWidth, originalHeight } = page.getOriginalSize();
          const scale = Math.min(2.2, 1800 / Math.max(originalWidth, originalHeight));
          if (!(scale > 0 && Number.isFinite(scale))) throw new Error('Не удалось прочитать размер страницы.');
          const image = await page.render({ scale, render: async ({ data, width, height }) => {
            const png = new PNG({ width, height });
            png.data = Buffer.from(data);
            return PNG.sync.write(png);
          } });
          images.push({ page: pageCount, mime: 'image/png', data: Buffer.from(image.data) });
        }
      } else if (photoExtensions.has(ext)) {
        pageCount++;
        if (wanted.includes(pageCount)) images.push({ page: pageCount, mime: ext === '.png' ? 'image/png' : 'image/jpeg', data: bytes });
      }
    }
  } finally {
    for (const close of release.reverse()) try { close(); } catch { /* the document is already closed */ }
  }
  return { pageCount, images };
}

if (parentPort && workerData?.pageImages) {
  invoicePageImages(workerData.pageImages.files, workerData.pageImages.pages).then(
    result => parentPort!.postMessage({ result }),
    error => parentPort!.postMessage({ error: error instanceof Error ? error.message : '' }),
  );
} else if (parentPort && workerData?.invoiceFiles) {
  recognizeInvoice(workerData.invoiceFiles, workerData.writeoff === true).then(
    result => parentPort!.postMessage({ result }),
    error => parentPort!.postMessage({ error: error instanceof Error ? error.message : '' }),
  );
}
