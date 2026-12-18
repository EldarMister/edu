/** If the browser never reports the end of printing, the job is closed anyway so the queue does not stall. */
const AFTER_PRINT_FALLBACK_MS = 20_000;

/**
 * Prints into an invisible frame instead of a popup: a popup without a click is blocked by the browser.
 * A browser started with `--kiosk-printing` sends it to the default printer without the print dialog.
 * `run` writes the document into the frame and starts printing; it calls `onAfterPrint` once the printer has it.
 */
export function printInHiddenFrame(
  run: (target: Window, onAfterPrint: () => void) => Promise<void>,
): Promise<void> {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;';
  document.body.appendChild(frame);
  const target = frame.contentWindow;
  if (!target) {
    frame.remove();
    return Promise.reject(new Error('Не удалось подготовить печать'));
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let fallback = 0;
    const cleanup = () => window.setTimeout(() => frame.remove(), 1000);
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(fallback);
      cleanup();
      resolve();
    };
    // The document is ready and printing has started once `run` resolves; fetching and the fiscal register come before.
    run(target, done).then(() => {
      if (!settled) fallback = window.setTimeout(done, AFTER_PRINT_FALLBACK_MS);
    }, (error: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(fallback);
      cleanup();
      reject(error);
    });
  });
}

/** A short slip that shows the station reaches the printer: the same width and font as a receipt. */
export function printTestSlip(
  target: Window,
  onAfterPrint: () => void,
  { cafeName, register, employee }: { cafeName: string; register: string; employee: string },
): Promise<void> {
  const when = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Asia/Bishkek', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date());
  const line = (text: string) => text ? `<div>${escapeHtml(text)}</div>` : '';
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Пробная печать</title>
  <style>
    @page { size: auto; margin: 0; }
    * { box-sizing: border-box; }
    body { width: 80mm; max-width: 100%; margin: 0 auto; padding: 6mm 3mm 7mm; color: #000; background: #fff; font-family: Arial, sans-serif; font-size: 13px; line-height: 1.3; text-align: center; }
    h1 { font-size: 19px; margin: 0 0 4px; }
    .dash { border-top: 1px dashed #111; margin: 9px 0; }
    .big { font-size: 15px; font-weight: 700; }
  </style></head><body>
    <h1>Пробная печать</h1>
    ${line(cafeName)}
    <div>${when}</div>
    <div class="dash"></div>
    <div class="big">Станция печати работает</div>
    <div>Чеки и счета по заявкам официантов будут печататься здесь сами.</div>
    <div class="dash"></div>
    ${line(register)}
    ${line(employee)}
  </body></html>`;

  target.document.open();
  target.document.write(html);
  target.document.close();
  target.addEventListener('afterprint', onAfterPrint, { once: true });
  return new Promise((resolve) => {
    window.setTimeout(() => {
      target.print();
      resolve();
    }, 300);
  });
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
