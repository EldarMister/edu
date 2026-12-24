import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useAtlasHandover, type AtlasHandover } from '@/services/api/waiter';
import { colors, fontSize, radius, spacing } from '@/theme';
import { useThemeColors } from '@/theme/runtime';
import { displayOrderNumber, money } from '@/utils/format';

const LENGTH = 4;
const KEYS = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['clear', '0', 'back']] as const;
type Key = (typeof KEYS)[number][number];

/**
 * Выдача заказа курьеру Atlas. Запрос живёт у экрана, а не в окне: выданный заказ уходит из списка, экран на миг
 * меняется, и окно с итогом монтируется заново — итог берётся из запроса.
 */
export function useAtlasHandoverDialog() {
  const handover = useAtlasHandover();
  const [open, setOpen] = useState(false);
  return {
    show: () => { handover.reset(); setOpen(true); },
    node: open ? <AtlasHandoverDialog handover={handover} onClose={() => setOpen(false)} /> : null,
  };
}

/**
 * PWA AtlasHandoverDialog: курьер называет четырёхзначный код, кассир вводит его. Atlas проверяет код и отдаёт заказ
 * курьеру этого заказа; с оплатой курьеру его наличные в том же шаге идут в ящик этой кассы.
 */
export function AtlasHandoverDialog({ handover, onClose }: { handover: AtlasHandover; onClose: () => void }) {
  const t = useT();
  const [code, setCode] = useState('');
  const result = handover.data ?? null;
  const ready = code.length === LENGTH && !handover.isPending;

  const press = (key: Key) => {
    if (handover.isError) handover.reset();
    if (key === 'clear') setCode('');
    else if (key === 'back') setCode((value) => value.slice(0, -1));
    else setCode((value) => (value.length < LENGTH ? value + key : value));
  };
  const submit = () => {
    if (ready) handover.mutate(code, { onError: () => setCode('') });
  };

  if (result) return <BottomSheet visible modal={384} title="Заказ выдан курьеру" onClose={onClose}
    footer={<Button title="Готово" fontWeight="600" onPress={onClose} />}>
    <SheetScrollView contentContainerStyle={styles.result}>
      <Text style={styles.orderNumber}>{t('Заказ')} {displayOrderNumber(result.order.kitchen?.orderNumber ?? result.order.number)}</Text>
      {result.cash !== null
        ? <Text style={styles.text}>{t('Курьер оплатил')}: <Text style={styles.cash}>{money(result.cash)}</Text> {t('наличными')}</Text>
        : !result.paymentError ? <Text translate style={styles.text}>{result.order.paymentMethod === 'ONLINE' ? 'Оплачен онлайн' : 'Курьер Atlas везёт заказ'}</Text> : null}
      {result.paymentError ? <View style={styles.warning}>
        <Text style={styles.warningText}>{t('Деньги не приняты')}: {result.paymentError}. {t('Примите их кнопкой «Курьер оплатил» в заказе.')}</Text>
      </View> : null}
    </SheetScrollView>
  </BottomSheet>;

  return <BottomSheet visible modal={384} title="Выдать по коду" onClose={onClose}
    footer={<Button title="Выдать заказ" fontWeight="600" loading={handover.isPending} disabled={!ready} onPress={submit} />}>
    <SheetScrollView contentContainerStyle={styles.body}>
      <Text translate style={styles.hint}>Курьер Atlas называет код выдачи из своего приложения</Text>
      <View style={styles.code} accessible accessibilityLabel={`${t('Код выдачи')}: ${[...code].join(' ')}`} accessibilityLiveRegion="polite">
        {Array.from({ length: LENGTH }, (_, index) => <View key={index} style={[styles.digit, index === code.length && styles.digitNext]}>
          <Text style={styles.digitText}>{code[index] ?? ''}</Text>
        </View>)}
      </View>
      {handover.isError ? <Text accessibilityRole="alert" style={styles.error}>{t(apiError(handover.error))}</Text> : null}
      <View style={styles.keys}>
        {KEYS.map((row) => <View key={row[0]} style={styles.keyRow}>
          {row.map((key) => <FastPressable key={key} accessibilityRole="button" disabled={handover.isPending}
            accessibilityLabel={key === 'clear' ? t('Очистить') : key === 'back' ? t('Стереть') : key} onPress={() => press(key)}
            style={({ pressed }) => [styles.key, pressed && styles.keyPressed, handover.isPending && styles.keyOff]}>
            {key === 'back' ? <EraseIcon />
              : <Text style={styles.keyText}>{key === 'clear' ? t('Сброс') : key}</Text>}
          </FastPressable>)}
        </View>)}
      </View>
    </SheetScrollView>
  </BottomSheet>;
}

/** The «⌫» of the PWA, drawn: not every phone has it in its font. */
function EraseIcon() {
  return <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={useThemeColors().textPrimary} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M8.5 5.5H20a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H8.5L2.5 12Zm3.5 4 5 5m0-5-5 5" />
  </Svg>;
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg },
  hint: { fontSize: fontSize.sm, lineHeight: 20, textAlign: 'center', color: colors.textSecondary },
  code: { flexDirection: 'row', justifyContent: 'center', gap: 12 },
  // PWA: size-14 rounded-xl border-2 text-2xl.
  digit: { width: 56, height: 56, borderRadius: radius.md, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  digitNext: { borderColor: colors.primary },
  digitText: { fontSize: 24, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  error: { fontSize: fontSize.sm, lineHeight: 20, textAlign: 'center', color: colors.danger },
  keys: { gap: spacing.sm },
  keyRow: { flexDirection: 'row', gap: spacing.sm },
  key: { flex: 1, height: 56, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  keyPressed: { backgroundColor: colors.background },
  keyOff: { opacity: 0.4 },
  keyText: { fontSize: 20, fontWeight: '500', color: colors.textPrimary },
  result: { gap: 12 },
  orderNumber: { fontSize: 18, fontWeight: '600', textAlign: 'center', color: colors.textPrimary },
  text: { fontSize: fontSize.base, lineHeight: 24, textAlign: 'center', color: colors.textSecondary },
  cash: { fontSize: fontSize.base, fontWeight: '600', color: colors.success },
  warning: { borderRadius: radius.md, backgroundColor: 'rgba(245, 158, 11, 0.1)', paddingHorizontal: 12, paddingVertical: 8 },
  warningText: { fontSize: fontSize.sm, lineHeight: 20, textAlign: 'center', color: colors.warning },
});
