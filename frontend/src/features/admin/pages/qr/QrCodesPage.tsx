import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { SettingsGate } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import type { AdminTableItem } from '../../api';
import { IconPrinter } from '../../components/icons';
import { TableQrModal } from '../../components/TableQrModal';
import { useQrCodeTables, type QrCodeHall } from './api';

const menuUrl = (table: AdminTableItem) => `${window.location.origin}/menu/${table.qrToken ?? ''}`;

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);
}

function QrThumb({ table }: { table: AdminTableItem }) {
  const [src, setSrc] = useState<string | null>(null);
  const url = menuUrl(table);
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(url, { width: 224, margin: 1, errorCorrectionLevel: 'M' }).then(
      (data) => { if (alive) setSrc(data); },
      () => { if (alive) setSrc(null); },
    );
    return () => { alive = false; };
  }, [url]);
  return src ? <img src={src} alt="" /> : <span className="qr-code-blank" />;
}

/** Лист со всеми кодами зала — чтобы распечатать и разрезать. */
async function printAll(halls: QrCodeHall[]) {
  const cards: string[] = [];
  for (const hall of halls) {
    for (const table of hall.tables) {
      if (!table.qrToken) continue;
      const code = await QRCode.toDataURL(menuUrl(table), { width: 480, margin: 2, errorCorrectionLevel: 'M' });
      cards.push(`<div class="card"><h2>Стол ${table.number}</h2><div class="hall">${escapeHtml(hall.name)}</div><img src="${code}" alt="QR" /><div class="hint">Отсканируйте — меню стола</div></div>`);
    }
  }
  const popup = window.open('', '_blank', 'width=900,height=700');
  if (!popup) return;
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>QR-коды столов</title>
    <style>
      @page { margin: 10mm; }
      body { margin: 0; font-family: 'Inter', sans-serif; color: #0F172A; }
      .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6mm; }
      .card { break-inside: avoid; padding: 6mm 4mm; border: 1px dashed #94A3B8; border-radius: 4mm; text-align: center; }
      h2 { margin: 0; font-size: 18px; }
      .hall { margin-bottom: 3mm; color: #64748B; font-size: 11px; }
      img { width: 44mm; height: 44mm; }
      .hint { margin-top: 2mm; font-size: 11px; font-weight: 600; }
    </style></head><body><div class="grid">${cards.join('')}</div></body></html>`);
  popup.document.close();
  popup.focus();
  setTimeout(() => popup.print(), 400);
}

/** «QR-код»: коды всех столов — открыть, скачать, распечатать по одному или все сразу. */
export function QrCodesPage() {
  const t = useT();
  const query = useQrCodeTables();
  const [selected, setSelected] = useState<{ table: AdminTableItem; hall: string } | null>(null);
  return (
    <SettingsGate query={query}>
      {() => {
        const halls = (query.data ?? []).filter((hall) => hall.tables.some((table) => table.qrToken));
        if (halls.length === 0) {
          return (
            <p className="qr-empty">
              <b>{t('Столов пока нет')}</b>
              {t('Добавьте столы в разделе «Столы» — у каждого появится свой QR-код.')}
            </p>
          );
        }
        return (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="settings-section-intro !m-0">
                {t('У каждого стола свой код: гости одного стола видят общий заказ. Распечатайте коды и поставьте на столы.')}
              </p>
              <button type="button" className="btn-primary btn-md" onClick={() => void printAll(halls)}>
                <IconPrinter />{t('Печать всех')}
              </button>
            </div>
            {halls.map((hall) => (
              <section key={hall.id}>
                <h2 className="mb-3 text-base font-semibold">{hall.name}</h2>
                <div className="qr-codes">
                  {hall.tables.filter((table) => table.qrToken).map((table) => (
                    <button key={table.id} type="button" className="qr-code" onClick={() => setSelected({ table, hall: hall.name })}>
                      <QrThumb table={table} />
                      <span className="qr-code-name">{`${t('Стол')} ${table.number}`}</span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
            {selected && <TableQrModal table={selected.table} hallName={selected.hall} onClose={() => setSelected(null)} />}
          </div>
        );
      }}
    </SettingsGate>
  );
}
