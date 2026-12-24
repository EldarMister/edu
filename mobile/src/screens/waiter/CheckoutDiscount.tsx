import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useQuery } from '@tanstack/react-query';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { Button } from '@/components/ui';
import { PwaIcon } from '@/components/PwaIcon';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, fontSize, radius, spacing } from '@/theme';
import { usePosPalette } from '@/theme/pos';
import { useThemeColor } from '@/theme/runtime';
import { displayOrderNumber, money } from '@/utils/format';
import type { Order } from '@/types';
import { DialogList, PosCheckbox, PosDialog, PosRow, Tile } from './pos/PosParts';

interface Offer {
  id: string;
  name: string;
  type: 'percent' | 'fixed';
  value: number;
  birthday: boolean;
  automatic: boolean;
  amount: number;
  finalAmount: number;
  /** Why this employee may not take payment with it, or null. */
  restricted: string | null;
}
interface Offers { baseAmount: number; blocked: string | null; offers: Offer[]; /** The cafe has ordo + connected. */ loyalty?: boolean }

/**
 * Promotions for the payment screen (PWA CheckoutDiscount). The best automatic one the employee may use is chosen at
 * once; the employee may pick another or none. The server works the discount out again when the payment is taken.
 */
export function useCheckoutDiscount(order: Order | null, open: boolean) {
  const query = useQuery({
    queryKey: ['checkout-offers', order?.id, order?.updatedAt],
    queryFn: async () => (await api.get<Offers>(`/payments/${order!.id}/promotions`)).data,
    enabled: open && !!order, retry: 1, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const [choice, setChoice] = useState<string>();
  const [confirmed, setConfirmed] = useState(false);
  // The payment sheet stays mounted: another order or a closed sheet starts with the automatic choice again.
  React.useEffect(() => {
    setChoice(undefined);
    setConfirmed(false);
  }, [order?.id, open]);
  const offers = query.data?.offers ?? [];
  const selected = offers.find((offer) => !offer.restricted && (choice === undefined ? offer.automatic && !offer.birthday : offer.id === choice));
  const changed = query.data && query.data.baseAmount !== Number(order?.finalAmount);
  const blocked = changed ? 'Сумма изменилась. Откройте заказ заново.' : query.data?.blocked ?? null;
  // Without the list (no connection, an older server) the check is paid at its full price: payment never waits for it.
  const loaded = query.isError || (query.isSuccess && !query.isFetching);
  return {
    selected, offers, confirmed, blocked, query, orderNumber: order?.orderNumber ?? '',
    /** The choice made in the panel: a promotion (with the birthday confirmation, if it asks for one) or none. */
    apply(id: string, birthdayConfirmed = false) { setChoice(id); setConfirmed(birthdayConfirmed); },
    ready: open && loaded && !blocked && (!selected?.birthday || confirmed),
    payload: { promotionId: selected?.id, birthdayConfirmed: selected?.birthday ? confirmed : undefined },
  };
}

export type CheckoutDiscountState = ReturnType<typeof useCheckoutDiscount>;

function PercentIcon({ color: own }: { color: string }) {
  const color = useThemeColor()(own);
  return <Svg width={18} height={18} viewBox="0 0 20 20" fill="none">
    <Path d="m5.5 14.5 9-9" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    <Circle cx={6.5} cy={6.5} r={1.8} stroke={color} strokeWidth={1.6} />
    <Circle cx={13.5} cy={13.5} r={1.8} stroke={color} strokeWidth={1.6} />
  </Svg>;
}

/**
 * The promotion on the payment screen. Without one there is a «Скидки и акции» row that opens the panel; a chosen
 * promotion replaces the row with a line under the amount: its name, the discount and a cross that takes it off.
 */
export function CheckoutDiscount({ discount, busy, onChange }: {
  discount: CheckoutDiscountState;
  busy: boolean;
  onChange: () => void;
}) {
  const { query, selected, offers, blocked } = discount;
  const t = useT();
  const [panel, setPanel] = useState(false);
  if (query.isError) return <Text style={styles.muted} accessibilityRole="text">
    {t('Скидки не загрузились')}: {apiError(query.error)}{' '}
    <Text style={styles.retry} onPress={() => void query.refetch()}>{t('Повторить')}</Text>
  </Text>;
  if (query.isPending) return <Text style={styles.checking}>{t('Проверяем скидки…')}</Text>;
  if (blocked) return <Text style={styles.blocked} accessibilityRole="alert">{t(blocked)}</Text>;
  if (!offers.length) return null;
  const apply = (id: string, confirmed = false) => {
    discount.apply(id, confirmed);
    onChange();
    setPanel(false);
  };
  return <View>
    {selected ? <View style={styles.chipRow}>
      <View style={[styles.chip, busy && styles.disabled]}>
        <FastPressable disabled={busy} accessibilityRole="button" accessibilityLabel={t('Скидки и акции')}
          onPress={() => setPanel(true)} style={styles.chipMain}>
          <PercentIcon color={colors.primary} />
          <Text style={styles.chipName}>{selected.name}</Text>
          <Text style={styles.chipAmount}>· −{money(selected.amount)}</Text>
        </FastPressable>
        <FastPressable disabled={busy} accessibilityRole="button" accessibilityLabel={t('Убрать скидку')}
          onPress={() => apply('')} style={styles.chipClear}>
          <PwaIcon name="close" size={14} color={colors.textMuted} />
        </FastPressable>
      </View>
    </View> : <FastPressable disabled={busy} accessibilityRole="button" onPress={() => setPanel(true)}
      style={[styles.row, busy && styles.disabled]}>
      <PercentIcon color={colors.textMuted} />
      <Text style={styles.rowTitle}>{t('Скидки и акции')}</Text>
      <Text style={styles.rowValue}>{t('Не выбрана')}</Text>
      <PwaIcon name="chevronRight" size={14} color={colors.textMuted} />
    </FastPressable>}
    {panel ? <DiscountPanel discount={discount} onApply={apply} onClose={() => setPanel(false)} /> : null}
  </View>;
}

/**
 * The list of promotions for the check: the choice and the birthday confirmation take effect only on «Применить».
 * On the till it is a dialog in the middle of the screen made of the till's flat tiles; on a phone, a sheet.
 */
function DiscountPanel({ discount, onApply, onClose }: {
  discount: CheckoutDiscountState; onApply: (id: string, confirmed?: boolean) => void; onClose: () => void;
}) {
  const t = useT();
  const { offers, query } = discount;
  const [choice, setChoice] = useState(discount.selected?.id ?? '');
  const [confirmed, setConfirmed] = useState(discount.selected ? discount.confirmed : false);
  const chosen = offers.find((offer) => offer.id === choice && !offer.restricted);
  const base = query.data?.baseAmount ?? 0;
  const needsConfirmation = !!chosen?.birthday;
  const describe = (offer: Offer) => offer.restricted ? t(offer.restricted)
    : [offer.type === 'percent' ? `${t('Скидка')} ${offer.value}%` : t('Скидка'), offer.birthday && t('Для именинников')].filter(Boolean).join(' · ');
  const apply = () => onApply(chosen?.id ?? '', needsConfirmation && confirmed);
  const till = usePosPalette();
  const applyLabel = chosen ? 'Применить скидку' : 'Применить';
  const confirmLabel = t('Подтверждаю, что сегодня день рождения гостя');
  if (till) {
    const row = (label: string, value: string, saving = false) => <View style={styles.totalRow}>
      <Text translate style={[styles.tillText, { color: till.muted }]}>{label}</Text>
      <Text style={[styles.tillText, styles.numbers, { color: saving ? till.green : till.ink }]}>{value}</Text>
    </View>;
    return <PosDialog flat title="Скидки и акции" width={576} onClose={onClose} footer={<PosRow>
      <Tile grow onPress={onClose} textStyle={styles.tillText}>Отмена</Tile>
      <Tile grow kind="accent" disabled={needsConfirmation && !confirmed} onPress={apply} textStyle={styles.tillText}>{applyLabel}</Tile>
    </PosRow>}>
      <Text style={[styles.tillHint, { color: till.soft }]}>{t('Доступные акции для заказа')} {displayOrderNumber(discount.orderNumber)}</Text>
      <DialogList>
        {[null, ...offers].map((offer) => {
          const id = offer?.id ?? '';
          const active = (chosen?.id ?? '') === id;
          const off = !!offer?.restricted;
          return <Tile key={id || 'none'} square minHeight={68} kind={active ? 'accent' : 'plain'} pressed={active} disabled={off} style={styles.option}
            onPress={() => { if (!active) { setChoice(id); setConfirmed(false); } }}>
            {(ink) => <>
              <View style={styles.cardText}>
                <Text style={[styles.optionName, { color: ink }]}>{offer ? offer.name : t('Без скидки')}</Text>
                {offer ? <Text style={[styles.optionMeta, { color: active ? 'rgba(255, 255, 255, 0.78)' : off ? till.off : till.muted }]}>{describe(offer)}</Text> : null}
              </View>
              {offer ? <Text style={[styles.optionAmount, styles.numbers, { color: active ? till.onColor : off ? till.off : till.green }]}>−{money(offer.amount)}</Text> : null}
            </>}
          </Tile>;
        })}
      </DialogList>
      {needsConfirmation ? <PosCheckbox checked={confirmed} onChange={setConfirmed}
        style={[styles.tillConfirm, { backgroundColor: till.tile, borderColor: confirmed ? till.accent : till.tile }]}>
        <Text style={[styles.confirmText, styles.tillText, { color: till.ink }]}>{confirmLabel}</Text>
      </PosCheckbox> : null}
      <View style={[styles.tillTotals, { backgroundColor: till.bg }]}>
        {row('Сумма заказа', money(base))}
        {row('Скидка', chosen ? '−' + money(chosen.amount) : money(0), true)}
        <View style={styles.totalRow}><Text translate style={[styles.tillText, styles.tillTotal, { color: till.ink }]}>Итого</Text>
          <Text style={[styles.tillTotalValue, styles.tillTotal, styles.numbers, { color: till.ink }]}>{money(chosen?.finalAmount ?? base)}</Text></View>
      </View>
    </PosDialog>;
  }
  const mark = (active: boolean) => <View style={[styles.mark, active && styles.markActive]}>
    {active ? <PwaIcon name="check" size={12} color={colors.primary} /> : null}
  </View>;
  return <BottomSheet visible modal={448} onClose={onClose} title="Скидки и акции"
    footer={<Button title={applyLabel} disabled={needsConfirmation && !confirmed} onPress={apply} />}>
    <SheetScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.panel}>
      <Text style={styles.muted}>{t('Доступные акции для заказа')} {displayOrderNumber(discount.orderNumber)}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('Скидки и акции')} style={styles.cards}>
        <FastPressable accessibilityRole="radio" accessibilityState={{ checked: !chosen }}
          onPress={() => { setChoice(''); setConfirmed(false); }} style={[styles.card, !chosen && styles.cardActive]}>
          {mark(!chosen)}<Text style={styles.cardNone}>{t('Без скидки')}</Text>
        </FastPressable>
        {offers.map((offer) => {
          const active = chosen?.id === offer.id;
          return <FastPressable key={offer.id} accessibilityRole="radio" accessibilityState={{ checked: active, disabled: !!offer.restricted }}
            disabled={!!offer.restricted} onPress={() => { if (choice !== offer.id) { setChoice(offer.id); setConfirmed(false); } }}
            style={[styles.card, active && styles.cardActive, !!offer.restricted && styles.cardRestricted]}>
            {mark(active)}
            <View style={styles.cardText}>
              <Text style={styles.cardName}>{offer.name}</Text>
              <Text style={styles.cardMeta}>{describe(offer)}</Text>
            </View>
            <Text style={styles.cardAmount}>−{money(offer.amount)}</Text>
          </FastPressable>;
        })}
      </View>
      {needsConfirmation ? <FastPressable accessibilityRole="checkbox" accessibilityState={{ checked: confirmed }}
        onPress={() => setConfirmed((value) => !value)} style={styles.confirm}>
        <View style={[styles.checkBox, confirmed && styles.checked]}>
          {confirmed ? <PwaIcon name="check" size={14} color={colors.white} /> : null}
        </View>
        <Text style={styles.confirmText}>{confirmLabel}</Text>
      </FastPressable> : null}
      <View style={styles.totals}>
        <View style={styles.totalRow}><Text style={styles.totalLabel}>{t('Сумма заказа')}</Text><Text style={styles.totalValue}>{money(base)}</Text></View>
        <View style={styles.totalRow}><Text style={styles.totalLabel}>{t('Скидка')}</Text>
          <Text style={[styles.totalValue, styles.saving]}>{chosen ? '−' + money(chosen.amount) : money(0)}</Text></View>
        <View style={styles.totalRow}><Text style={styles.totalStrong}>{t('Итого')}</Text>
          <Text style={styles.totalBig}>{money(chosen?.finalAmount ?? base)}</Text></View>
      </View>
    </SheetScrollView>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  muted: { fontSize: fontSize.sm, color: colors.textMuted },
  retry: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primary },
  // PWA: min-h-10 py-2.5 text-sm text-text-muted.
  checking: { minHeight: 40, paddingVertical: 10, fontSize: fontSize.sm, color: colors.textMuted },
  blocked: { fontSize: fontSize.sm, fontWeight: '500', color: colors.danger },
  disabled: { opacity: 0.6 },
  chipRow: { alignItems: 'center' },
  // PWA: rounded-full border-primary/40 bg-primary/10 pl-3, min-h-10.
  chip: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%', minHeight: 40, gap: 4, paddingLeft: 12,
    borderRadius: 999, borderWidth: 1, borderColor: 'rgba(0, 91, 255, 0.4)', backgroundColor: colors.primarySoft },
  chipMain: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 40, flexShrink: 1 },
  chipName: { flexShrink: 1, fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  chipAmount: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  chipClear: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  // PWA: min-h-14 rounded-xl border px-4, gap-3.
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  rowTitle: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  rowValue: { fontSize: fontSize.sm, color: colors.textMuted },
  panel: { gap: 12 },
  cards: { gap: spacing.sm },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 10,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  cardActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  cardRestricted: { opacity: 0.6 },
  mark: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  markActive: { borderColor: colors.primary },
  cardNone: { fontSize: 15, color: colors.textPrimary },
  cardText: { flex: 1, minWidth: 0 },
  cardName: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  cardMeta: { fontSize: 12, color: colors.textMuted },
  cardAmount: { fontSize: fontSize.sm, fontWeight: '600', color: colors.success, fontVariant: ['tabular-nums'] },
  confirm: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  checkBox: { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  checked: { backgroundColor: colors.primary, borderColor: colors.primary },
  confirmText: { flex: 1, fontSize: 15, color: colors.textPrimary },
  totals: { gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 },
  totalRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  totalLabel: { fontSize: 15, color: colors.textSecondary },
  totalValue: { fontSize: 15, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  saving: { color: colors.success },
  totalStrong: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  // pos.css .pos-discount-*.
  tillHint: { fontSize: 15, lineHeight: 20 },
  tillText: { fontSize: 16 },
  numbers: { fontVariant: ['tabular-nums'] },
  option: { justifyContent: 'flex-start', gap: 16, paddingVertical: 8, paddingHorizontal: 16 },
  optionName: { fontSize: 17, fontWeight: '500' },
  optionMeta: { marginTop: 2, fontSize: 14 },
  optionAmount: { flexShrink: 0, fontSize: 18, fontWeight: '500' },
  tillConfirm: { minHeight: 60, gap: 12, paddingHorizontal: 16, borderRadius: 6, borderWidth: 2 },
  tillTotals: { gap: 8, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 6 },
  tillTotal: { fontWeight: '500' },
  tillTotalValue: { fontSize: 28 },
  totalBig: { fontSize: 24, fontWeight: '700', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
});
