// Port of PWA features/admin/pages/qr/QrCodesPage.tsx.
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import * as Print from 'expo-print';
import QRCodeData from 'qrcode';
import QRCode from 'react-native-qrcode-svg';
import { PaperView, ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { FastPressable } from '@/components/FastPressable';
import { SettingsGate } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import type { AdminTableItem } from '@/services/api/admin';
import { tableMenuUrl, useQrCodeTables, type QrCodeHall } from '@/services/api/qrMenu';
import { waitForNativePrintReturn } from '../nativePrintLifecycle';
import { TableQrModal } from '../TableQrModal';
import { QrEmpty } from './qrUi';
import { useQrNotify } from './useQrSettingsDraft';

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);
}

/** The code as inline SVG for the print sheet (margin of two modules, level M — as the PWA's PNG). */
function qrSvg(value: string): string {
  const { modules } = QRCodeData.create(value, { errorCorrectionLevel: 'M' });
  const path: string[] = [];
  for (let row = 0; row < modules.size; row += 1) {
    for (let column = 0; column < modules.size; column += 1) {
      if (modules.get(row, column)) path.push(`M${column + 2},${row + 2}h1v1h-1z`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" class="code" viewBox="0 0 ${modules.size + 4} ${modules.size + 4}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="${path.join('')}" fill="black"/></svg>`;
}

/** Лист со всеми кодами зала — чтобы распечатать и разрезать. */
async function printAll(halls: QrCodeHall[]) {
  const cards: string[] = [];
  for (const hall of halls) {
    for (const table of hall.tables) {
      if (!table.qrToken) continue;
      cards.push(`<div class="card"><h2>Стол ${table.number}</h2><div class="hall">${escapeHtml(hall.name)}</div>${qrSvg(tableMenuUrl(table))}<div class="hint">Отсканируйте — меню стола</div></div>`);
    }
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>QR-коды столов</title>
    <style>
      @page { margin: 10mm; }
      body { margin: 0; font-family: 'Inter', sans-serif; color: #0F172A; }
      .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6mm; }
      .card { break-inside: avoid; padding: 6mm 4mm; border: 1px dashed #94A3B8; border-radius: 4mm; text-align: center; }
      h2 { margin: 0; font-size: 18px; }
      .hall { margin-bottom: 3mm; color: #64748B; font-size: 11px; }
      .code { width: 44mm; height: 44mm; }
      .hint { margin-top: 2mm; font-size: 11px; font-weight: 600; }
    </style></head><body><div class="grid">${cards.join('')}</div></body></html>`;
  await waitForNativePrintReturn(() => Print.printAsync({ html }));
}

/** «QR-код»: коды всех столов — открыть, скачать, распечатать по одному или все сразу. */
export function QrCodesPage() {
  const t = useT();
  const query = useQrCodeTables();
  const notify = useQrNotify();
  const [printing, setPrinting] = useState(false);
  const [selected, setSelected] = useState<{ table: AdminTableItem; hall: string } | null>(null);
  async function print(halls: QrCodeHall[]) {
    setPrinting(true);
    try { await printAll(halls); } catch (failure) { notify.error(failure); } finally { setPrinting(false); }
  }
  return (
    <SettingsGate query={query}>
      {() => {
        const halls = (query.data ?? []).filter((hall) => hall.tables.some((table) => table.qrToken));
        if (halls.length === 0) {
          return <View style={styles.page}>
            <QrEmpty title="Столов пока нет" text="Добавьте столы в разделе «Столы» — у каждого появится свой QR-код." />
          </View>;
        }
        return (
          <ScrollView style={styles.page} contentContainerStyle={styles.content}>
            <View style={styles.head}>
              <Text style={styles.intro} translate>
                У каждого стола свой код: гости одного стола видят общий заказ. Распечатайте коды и поставьте на столы.
              </Text>
              <Button icon="adminPrinter" title="Печать всех" size="md" disabled={printing} onPress={() => void print(halls)} style={styles.print} />
            </View>
            {halls.map((hall) => (
              <View key={hall.id} style={styles.hall}>
                <Text accessibilityRole="header" style={styles.hallName}>{hall.name}</Text>
                <View style={styles.codes}>
                  {hall.tables.filter((table) => table.qrToken).map((table) => (
                    <FastPressable key={table.id} accessibilityRole="button" accessibilityLabel={`${t('Стол')} ${table.number}`} style={styles.code}
                      onPress={() => setSelected({ table, hall: hall.name })}>
                      <PaperView style={styles.thumb}><QRCode value={tableMenuUrl(table)} size={104} quietZone={4} ecl="M" /></PaperView>
                      <Text style={styles.codeName}>{`${t('Стол')} ${table.number}`}</Text>
                    </FastPressable>
                  ))}
                </View>
              </View>
            ))}
            {selected ? <TableQrModal table={selected.table} hallName={selected.hall} onClose={() => setSelected(null)} /> : null}
          </ScrollView>
        );
      }}
    </SettingsGate>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  content: { padding: 16, paddingBottom: 32, gap: 24 },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  intro: { flexGrow: 1, flexShrink: 1, flexBasis: 260, color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  print: { height: 36, borderRadius: 8 },
  hall: { gap: 12 },
  hallName: { color: colors.textPrimary, fontSize: 16, fontWeight: '600' },
  codes: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  code: { width: 150, flexGrow: 1, maxWidth: 220, alignItems: 'center', gap: 8, paddingTop: 14, paddingHorizontal: 10, paddingBottom: 12,
    borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card },
  thumb: { width: 112, height: 112, borderRadius: 6, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  codeName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', lineHeight: 20 },
});
