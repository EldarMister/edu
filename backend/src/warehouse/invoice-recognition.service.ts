import { BadRequestException, HttpException, Injectable } from '@nestjs/common';
import { Worker } from 'node:worker_threads';
import type { InvoicePreview } from './invoice-lines';
import type { InvoiceFile, InvoicePageImage } from './invoice-recognition.worker';

export interface RecognitionOptions {
  writeoff?: boolean;
  /** Отмена клиентом: распознавание останавливается, рабочий поток завершается. */
  signal?: AbortSignal;
  /** Сколько ждать, если уже читается другой документ. По умолчанию не ждём и отвечаем 429. */
  waitMs?: number;
  timeoutMs?: number;
}

const BUSY = 'Сейчас обрабатывается другой документ. Повторите через минуту.';

/**
 * Штатное распознавание накладных: текстовый слой PDF, OCR и таблицы в отдельном потоке.
 * Одно распознавание на сервер за раз — им пользуются и экран поставок, и EDU AI.
 */
@Injectable()
export class InvoiceRecognitionService {
  private busy = false;

  recognize(files: InvoiceFile[], options: RecognitionOptions = {}): Promise<InvoicePreview> {
    return this.run<InvoicePreview>({ invoiceFiles: this.plain(files), writeoff: options.writeoff === true }, options);
  }

  /** Изображения страниц (нумерация с 1) и число страниц документа. */
  pageImages(files: InvoiceFile[], pages: number[], options: RecognitionOptions = {}) {
    return this.run<{ pageCount: number; images: InvoicePageImage[] }>({ pageImages: { files: this.plain(files), pages } }, options);
  }

  private plain(files: InvoiceFile[]) {
    if (!files?.length) throw new BadRequestException('Выберите файл документа.');
    return files.map(({ buffer, originalname }) => ({ buffer, originalname }));
  }

  private async acquire(waitMs = 0) {
    const deadline = Date.now() + waitMs;
    while (this.busy) {
      if (Date.now() >= deadline) throw new HttpException(BUSY, 429);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    this.busy = true;
  }

  private async run<T>(workerData: Record<string, unknown>, { signal, waitMs, timeoutMs = 120_000 }: RecognitionOptions): Promise<T> {
    await this.acquire(waitMs);
    let worker: Worker | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abort: (() => void) | undefined;
    try {
      // PDF decoding, OCR and workbook parsing must not block the API event loop.
      worker = new Worker(require.resolve('./invoice-recognition.worker'), { workerData, resourceLimits: { maxOldGenerationSizeMb: 192 } });
      const running = worker;
      return await new Promise<T>((resolve, reject) => {
        const fail = (message: string) => reject(new BadRequestException(message));
        abort = () => fail('Распознавание отменено.');
        if (signal?.aborted) abort();
        signal?.addEventListener('abort', abort, { once: true });
        timer = setTimeout(() => fail('Распознавание заняло слишком много времени. Разделите документ или загрузите таблицу.'), timeoutMs);
        running.once('message', (message: { error?: string; result?: T }) => {
          if (message.result) resolve(message.result);
          else fail(message.error && /^[А-ЯЁа-яё]/u.test(message.error) ? message.error : 'Не удалось прочитать документ. Проверьте формат и качество изображения.');
        });
        running.once('error', () => fail('Не удалось прочитать документ. Попробуйте файл меньшего размера.'));
        running.once('exit', () => fail('Распознавание прервалось. Попробуйте ещё раз.'));
      });
    } finally {
      if (timer) clearTimeout(timer);
      if (abort) signal?.removeEventListener('abort', abort);
      try { await worker?.terminate(); } finally { this.busy = false; }
    }
  }
}
