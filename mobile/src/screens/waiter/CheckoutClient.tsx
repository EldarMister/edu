import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, type ViewStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { Button, Field } from '@/components/ui';
import { PwaIcon } from '@/components/PwaIcon';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, fontSize, radius, spacing } from '@/theme';
import { usePosPalette } from '@/theme/pos';
import { useThemeColor } from '@/theme/runtime';
import { money } from '@/utils/format';
import type { Order } from '@/types';
import type { CheckoutDiscountState } from './CheckoutDiscount';
import { CardScanner } from './CardScanner';
import { DialogList, PosDialog, PosRow, Tile } from './pos/PosParts';

/** A guest of ordo + as the till sees them. */
export interface TillClient {
  id: string; name: string; cardNumber: string; group: string; program: 'bonus' | 'discount'; percent: number; balance: number; birthdayToday: boolean;
}
interface Quote {
  baseAmount: number; promotionAmount: number; finalAmount: number;
  loyalty: { client: TillClient; program: 'bonus' | 'discount'; discount: number; spendable: number; spent: number; earned: number; balance: number } | null;
}
type Selection = CheckoutDiscountState['payload'] & { clientId?: string; bonuses?: number };

/** The check with the promotion and the guest, as the server will work it out when the payment is taken. */
function useQuote(order: Order | null, { promotionId, birthdayConfirmed, clientId, bonuses }: Selection, enabled: boolean) {
  return useQuery({
    queryKey: ['checkout-quote', order?.id, order?.updatedAt, promotionId ?? null, !!birthdayConfirmed, clientId, bonuses ?? 'all'],
    queryFn: async () => (await api.post<Quote>(`/payments/${order!.id}/quote`, { promotionId, birthdayConfirmed, clientId, bonuses })).data,
    enabled: enabled && !!order && !!clientId, placeholderData: keepPreviousData, retry: 1, gcTime: 30_000,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
}

/** Bonuses are never typed in: all that the cafe allows for this check, worked out by the server, or none. */
const bonusesOf = (spend: boolean) => spend ? undefined : 0;

/** The guest of ordo + on the payment screen (PWA CheckoutClient). Until one is chosen, the check is paid as before. */
export function useCheckoutClient(order: Order | null, open: boolean, discount: CheckoutDiscountState) {
  const [chosen, setChosen] = useState<{ client: TillClient; spend: boolean }>();
  // The payment sheet stays mounted: another order or a closed sheet starts without a guest again.
  useEffect(() => setChosen(undefined), [order?.id, open]);
  const selection = { ...discount.payload, clientId: chosen?.client.id, bonuses: bonusesOf(chosen?.spend ?? true) };
  const query = useQuote(order, selection, open);
  const quote = chosen && !query.isPlaceholderData ? query.data : undefined;
  return {
    order, client: chosen?.client, quote, query, promotion: discount.payload,
    offered: !!discount.query.data?.loyalty,
    choose: (client?: TillClient, spend = true) => setChosen(client && { client, spend }),
    ready: !chosen || (!!quote && !query.isError),
    /** What the guest pays; undefined — no guest, or their conditions are still loading. */
    total: quote?.finalAmount,
    payload: chosen && quote ? { clientId: chosen.client.id, bonuses: quote.loyalty?.spent ?? 0 } : {},
  };
}

export type CheckoutClientState = ReturnType<typeof useCheckoutClient>;

function PersonIcon({ color: own }: { color: string }) {
  const color = useThemeColor()(own);
  return <Svg width={18} height={18} viewBox="0 0 20 20" fill="none">
    <Circle cx={10} cy={6.75} r={3.25} stroke={color} strokeWidth={1.6} />
    <Path d="M3.75 16.5c.8-3 3.2-4.5 6.25-4.5s5.45 1.5 6.25 4.5" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
  </Svg>;
}

/** What went wrong, with «Повторить» in the same line. */
function Failed({ error, onRetry, center = false }: { error: unknown; onRetry: () => void; center?: boolean }) {
  const t = useT();
  return <Text accessibilityRole="alert" style={[styles.failed, center && styles.center]}>{t(apiError(error))}{' '}
    <Text style={styles.link} onPress={onRetry}>{t('Повторить')}</Text>
  </Text>;
}

/** Under the amount: a row that opens the search; a chosen guest replaces it with their name and what the visit gives them. */
export function CheckoutClient({ state, busy, onChange, style }: {
  state: CheckoutClientState; busy: boolean; onChange: () => void; style?: ViewStyle;
}) {
  const t = useT();
  const [panel, setPanel] = useState(false);
  if (!state.offered) return null;
  const { client, quote, query } = state;
  const choose = (next?: TillClient, spend?: boolean) => {
    state.choose(next, spend);
    onChange();
    setPanel(false);
  };
  const loyalty = quote?.loyalty;
  const effect = !loyalty ? null : loyalty.program === 'discount' ? loyalty.discount > 0 && `−${money(loyalty.discount)}`
    : [loyalty.spent > 0 && `−${money(loyalty.spent)}`, loyalty.earned > 0 && `+${money(loyalty.earned)}`].filter(Boolean).join(' · ');
  return <View style={style}>
    {client ? <>
      <View style={styles.chipRow}>
        <View style={[styles.chip, busy && styles.disabled]}>
          <FastPressable disabled={busy} accessibilityRole="button" accessibilityLabel={`${t('Клиент ordo +')}: ${client.name}`}
            onPress={() => setPanel(true)} style={styles.chipMain}>
            <PersonIcon color={colors.primary} />
            <Text style={styles.chipName}>{client.name}</Text>
            {effect ? <Text style={styles.chipAmount}>· {effect}</Text> : null}
          </FastPressable>
          <FastPressable disabled={busy} accessibilityRole="button" accessibilityLabel={t('Убрать клиента')} onPress={() => choose()} style={styles.chipClear}>
            <PwaIcon name="close" size={14} color={colors.textMuted} />
          </FastPressable>
        </View>
      </View>
      {query.isError ? <Failed center error={query.error} onRetry={() => void query.refetch()} /> : null}
    </> : <FastPressable disabled={busy} accessibilityRole="button" onPress={() => setPanel(true)} style={[styles.row, busy && styles.disabled]}>
      <PersonIcon color={colors.textMuted} />
      <Text style={styles.rowTitle}>{t('Клиент ordo +')}</Text>
      <Text style={styles.rowValue}>{t('Не выбран')}</Text>
      <PwaIcon name="chevronRight" size={14} color={colors.textMuted} />
    </FastPressable>}
    {panel ? <ClientPanel state={state} onApply={choose} onClose={() => setPanel(false)} /> : null}
  </View>;
}

const conditions = (client: TillClient, t: (text: string) => string) =>
  `${client.group} · ${t(client.program === 'bonus' ? 'Бонусы' : 'Скидка')} ${client.percent}%`;

/**
 * First the guest, then what the visit gives them. With bonuses to spend there are two buttons, each with what is left to
 * pay: spend all that the check allows, or none. On the till a dialog of the till's flat tiles; on a phone a sheet.
 */
function ClientPanel({ state, onApply, onClose }: {
  state: CheckoutClientState; onApply: (client: TillClient, spend: boolean) => void; onClose: () => void;
}) {
  const t = useT();
  const till = usePosPalette();
  const [client, setClient] = useState(state.client);
  const selection = { ...state.promotion, clientId: client?.id };
  const query = useQuote(state.order, { ...selection, bonuses: bonusesOf(true) }, true);
  const quote = client && !query.isPlaceholderData && !query.isError ? query.data : undefined;
  const loyalty = quote?.loyalty;
  const choice = !!loyalty && loyalty.spent > 0;
  const unspent = useQuote(state.order, { ...selection, bonuses: bonusesOf(false) }, choice);
  const kept = choice && !unspent.isPlaceholderData && !unspent.isError ? unspent.data : undefined;
  const failed = query.isError ? query : choice && unspent.isError ? unspent : undefined;

  const row = (label: string, value: string, saving = false) => <View style={styles.totalRow}>
    <Text translate style={[styles.totalLabel, till && [styles.tillText, { color: till.muted }]]}>{label}</Text>
    <Text style={[styles.totalValue, saving && styles.saving, till && [styles.tillText, { color: saving ? till.green : till.ink }]]}>{value}</Text>
  </View>;
  const answer = (primary: boolean, label: string, total: number, spend: boolean) => {
    const text = (ink: string) => <>
      <Text style={[styles.answerText, { color: ink }]}>{label}</Text>
      <Text style={[styles.answerNote, { color: ink }]}>{t('К оплате')} {money(total)}</Text>
    </>;
    const said = `${label}. ${t('К оплате')} ${money(total)}`;
    const press = () => onApply(client!, spend);
    return till ? <Tile grow kind={primary ? 'accent' : 'plain'} label={said} onPress={press} minHeight={64} style={styles.answerTile}>{text}</Tile>
      : <FastPressable accessibilityRole="button" accessibilityLabel={said} onPress={press} style={[styles.answer, primary ? styles.answerPrimary : styles.answerPlain]}>
        {text(primary ? colors.white : colors.textPrimary)}
      </FastPressable>;
  };
  const footer = !client || !loyalty ? undefined
    : !choice ? till ? <PosRow><Tile grow kind="accent" onPress={() => onApply(client, true)} textStyle={styles.tillText}>Применить</Tile></PosRow>
      : <Button title="Применить" onPress={() => onApply(client, true)} />
    : kept ? <View style={styles.answers}>
      {answer(false, t('Не списывать'), kept.finalAmount, false)}
      {answer(true, `${t('Списать')} ${money(loyalty.spent)}`, quote.finalAmount, true)}
    </View> : undefined;

  const content = !client ? <ClientSearch onPick={setClient} /> : <>
    <View style={[styles.guest, till && [styles.tillGuest, { backgroundColor: till.bg }]]}>
      <View style={styles.cardText}>
        <Text style={[styles.guestName, till && [styles.optionName, { color: till.ink }]]}>{client.name}</Text>
        <Text style={[styles.guestMeta, till && [styles.optionMeta, { color: till.muted }]]}>{conditions(client, t)}
          {client.birthdayToday ? ` · ${t('Сегодня день рождения')}` : ''}</Text>
      </View>
      <FastPressable accessibilityRole="button" onPress={() => setClient(undefined)} style={styles.another}>
        <Text translate style={[styles.link, till && [styles.tillText, { color: till.accent }]]}>Другой клиент</Text>
      </FastPressable>
    </View>
    {failed ? <Failed error={failed.error} onRetry={() => void failed.refetch()} />
      : quote && loyalty && (!choice || kept) ? <View style={till ? [styles.tillTotals, { backgroundColor: till.bg }] : styles.totals}>
        {row('Сумма заказа', money(quote.baseAmount))}
        {quote.promotionAmount > 0 ? row('Акция', `−${money(quote.promotionAmount)}`, true) : null}
        {loyalty.discount > 0 ? row('Скидка клиента', `−${money(loyalty.discount)}`, true) : null}
        {loyalty.program === 'bonus' ? row('Бонусов у клиента', money(Math.max(0, loyalty.balance))) : null}
        {choice ? row('Можно списать на этот чек', money(loyalty.spent)) : <>
          <View style={styles.totalRow}>
            <Text translate style={[styles.totalStrong, till && [styles.tillText, styles.tillTotal, { color: till.ink }]]}>Итого</Text>
            <Text style={[styles.totalBig, till && [styles.tillTotalValue, styles.tillTotal, { color: till.ink }]]}>{money(quote.finalAmount)}</Text>
          </View>
          {loyalty.program === 'bonus' ? row('Начислим бонусов', `+${money(loyalty.earned)}`) : null}
        </>}
      </View> : <View style={styles.loading}><ActivityIndicator color={till?.accent ?? colors.primary} /></View>}
  </>;

  return till ? <PosDialog flat title="Клиент ordo +" width={576} onClose={onClose} footer={footer}>{content}</PosDialog>
    : <BottomSheet visible modal={448} onClose={onClose} title="Клиент ordo +" footer={footer}>
      <SheetScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.panel}>{content}</SheetScrollView>
    </BottomSheet>;
}

function ClientSearch({ onPick }: { onPick: (client: TillClient) => void }) {
  const t = useT();
  const till = usePosPalette();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const identify = useMutation({
    mutationFn: async (code: string) => (await api.post<TillClient>('/loyalty-till/identify', { code })).data,
    onSuccess: onPick,
  });
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const found = useQuery({
    queryKey: ['till-clients', query],
    queryFn: async () => (await api.get<TillClient[]>('/loyalty-till/clients', { params: { q: query } })).data,
    enabled: query.length >= 2, placeholderData: keepPreviousData, gcTime: 0, retry: 1,
  });
  const clients = query.length >= 2 ? found.data ?? [] : [];
  const waiting = identify.isPending || text.trim().length < 2;
  /** A scanner types the card and presses Enter. */
  const submit = () => {
    if (waiting) return;
    const code = text.replace(/[\s-]/g, '');
    if (/^\d{8}$/.test(code)) identify.mutate(code);
    else if (clients.length === 1 && query === text.trim()) onPick(clients[0]);
    else if (/^\d{4,}$/.test(code) && !clients.length) identify.mutate(code);
  };
  const muted = [styles.muted, till && { color: till.muted }];
  return <>
    <View style={styles.search}>
      <Field autoFocus autoCorrect={false} returnKeyType="search" submitBehavior="submit" placeholder="Номер карты или имя" accessibilityLabel="Номер карты или имя"
        value={text} onChangeText={(value) => { setText(value); identify.reset(); }} onSubmitEditing={submit}
        containerStyle={styles.searchField} style={[styles.searchInput, till && styles.tillSearchInput]} />
      {till ? <Tile kind="accent" minHeight={48} busy={identify.isPending} disabled={waiting} onPress={submit} style={[styles.searchTile, waiting && styles.faded]} textStyle={styles.tillText}>Найти</Tile>
        : <Button title="Найти" loading={identify.isPending} disabled={waiting} onPress={submit} style={styles.searchButton} />}
    </View>
    {scanning ? <CardScanner onClose={() => setScanning(false)} onCode={(code) => {
      setScanning(false);
      setText(code);
      identify.mutate(code);
    }} /> : till ? <Tile minHeight={48} onPress={() => { identify.reset(); setScanning(true); }} textStyle={styles.tillText}>Сканировать QR</Tile>
      : <Button title="Сканировать QR" variant="secondary" onPress={() => { identify.reset(); setScanning(true); }} />}
    {identify.isError ? <Text accessibilityRole="alert" style={styles.failed}>{t(apiError(identify.error))}</Text> : null}
    {found.isError && query.length >= 2 ? <Text accessibilityRole="alert" style={styles.failed}>{t(apiError(found.error))}</Text> : null}
    {clients.length > 0 ? till ? <DialogList>
      {clients.map((client) => <Tile key={client.id} square minHeight={68} label={client.name} style={styles.option} onPress={() => onPick(client)}>
        {(ink) => <>
          <View style={styles.cardText}>
            <Text style={[styles.optionName, { color: ink }]}>{client.name}</Text>
            <Text style={[styles.optionMeta, { color: till.muted }]}>{conditions(client, t)}</Text>
          </View>
          {client.program === 'bonus' ? <Text style={[styles.optionAmount, { color: till.green }]}>{money(client.balance)}</Text> : null}
        </>}
      </Tile>)}
    </DialogList> : <View style={styles.cards}>
      {clients.map((client) => <FastPressable key={client.id} accessibilityRole="button" onPress={() => onPick(client)} style={styles.card}>
        <View style={styles.cardText}>
          <Text style={styles.guestName}>{client.name}</Text>
          <Text style={styles.guestMeta}>{conditions(client, t)}</Text>
        </View>
        {client.program === 'bonus' ? <Text style={styles.cardAmount}>{money(client.balance)}</Text> : null}
      </FastPressable>)}
    </View> : <Text translate style={muted}>{query.length >= 2 && found.isSuccess && !found.isFetching
      ? 'Никого не нашли. Если у гостя есть ordo +, введите номер под его QR-кодом.'
      : 'Попросите гостя открыть карту в ordo + и отсканируйте QR-код или введите номер под ним.'}</Text>}
  </>;
}

const styles = StyleSheet.create({
  muted: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textMuted },
  failed: { fontSize: fontSize.sm, lineHeight: 20, color: colors.danger },
  center: { marginTop: 4, textAlign: 'center' },
  link: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primary },
  disabled: { opacity: 0.6 },
  faded: { opacity: 0.55 },
  // The same chip and row as «Скидки и акции» (CheckoutDiscount).
  chipRow: { alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%', minHeight: 40, gap: 4, paddingLeft: 12,
    borderRadius: 999, borderWidth: 1, borderColor: 'rgba(0, 91, 255, 0.4)', backgroundColor: colors.primarySoft },
  chipMain: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 40, flexShrink: 1 },
  chipName: { flexShrink: 1, fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  chipAmount: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  chipClear: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  rowTitle: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  rowValue: { fontSize: fontSize.sm, color: colors.textMuted },
  panel: { gap: 12 },
  search: { flexDirection: 'row', gap: spacing.sm },
  searchField: { flex: 1, minWidth: 0 },
  searchInput: { height: 48, fontSize: fontSize.base },
  tillSearchInput: { borderRadius: 6 },
  searchButton: { paddingHorizontal: 24 },
  searchTile: { minWidth: 120, paddingHorizontal: 24 },
  cards: { gap: spacing.sm },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 10,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  cardText: { flex: 1, minWidth: 0 },
  cardAmount: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  // PWA: rounded-xl bg-background py-2 pl-4 pr-2.
  guest: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingLeft: 16, paddingRight: 8,
    borderRadius: radius.md, backgroundColor: colors.background },
  guestName: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  guestMeta: { fontSize: 12, color: colors.textMuted },
  another: { minHeight: 44, paddingHorizontal: spacing.sm, justifyContent: 'center' },
  loading: { minHeight: 96, alignItems: 'center', justifyContent: 'center' },
  totals: { gap: spacing.sm, paddingTop: 4 },
  totalRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  totalLabel: { flexShrink: 1, fontSize: 15, color: colors.textSecondary },
  totalValue: { fontSize: 15, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  saving: { color: colors.success },
  totalStrong: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  totalBig: { fontSize: 24, fontWeight: '700', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  // PWA: grid-cols-2 gap-2, min-h-16, the amount to pay in 13px under the label.
  answers: { flexDirection: 'row', gap: spacing.sm },
  answer: { flex: 1, minWidth: 0, minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 8, paddingVertical: 8, borderRadius: radius.md },
  answerPrimary: { backgroundColor: colors.primary },
  answerPlain: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  answerTile: { flexDirection: 'column', gap: 2, paddingHorizontal: 8, paddingVertical: 8 },
  answerText: { fontSize: fontSize.base, fontWeight: '500', textAlign: 'center', fontVariant: ['tabular-nums'] },
  answerNote: { fontSize: 13, opacity: 0.8, textAlign: 'center', fontVariant: ['tabular-nums'] },
  // pos.css .pos-client-card and .pos-discount-*.
  tillText: { fontSize: 16 },
  tillGuest: { paddingVertical: 14, paddingHorizontal: 16, paddingRight: 16, borderRadius: 6 },
  option: { justifyContent: 'flex-start', gap: 16, paddingVertical: 8, paddingHorizontal: 16 },
  optionName: { fontSize: 17, fontWeight: '500' },
  optionMeta: { marginTop: 2, fontSize: 14 },
  optionAmount: { flexShrink: 0, fontSize: 18, fontWeight: '500', fontVariant: ['tabular-nums'] },
  tillTotals: { gap: 8, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 6 },
  tillTotal: { fontWeight: '500' },
  tillTotalValue: { fontSize: 28 },
});
