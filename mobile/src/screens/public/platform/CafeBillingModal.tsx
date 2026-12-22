// Port of PWA features/platform/CafeBillingModal.tsx: «Оплата и тариф» of one cafe.
import { ActivityIndicator, View } from '@/components/themed';
import React from 'react';
import { StyleSheet } from 'react-native';
import * as Print from 'expo-print';
import { DateField } from '@/components/DateField';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { BillingBadge } from '@/features/settings/billing/BillingPage';
import {
  OWNERSHIP_LABEL, billingInvoiceHtml, dateInputValue, endOfDayIso, fill, invoiceStatus, monthlyPrice, monthsLabel, periodLabel,
  planState, productState, shortDate,
} from '@/features/settings/billing/billing-format';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { waitForNativePrintReturn } from '@/screens/admin/nativePrintLifecycle';
import type { BillingInvoice, BillingProduct, Ownership } from '@/services/api/billing';
import { useCafeBilling, useCafeBillingActions, type PlatformCafe, type PlatformCafeBilling } from '@/services/api/platform';
import { colors, fontSize, radius, spacing } from '@/theme';
import { money } from '@/utils/format';
import { Dialog, ErrorBox, FormField, GhostButton, PlatformInput, RadioRow, TextLink, act, decimalText, notify, platformStyles } from './ui';

const inDays = (days: number) => dateInputValue(new Date(Date.now() + days * 86_400_000).toISOString());
/** PWA offers these invoice periods. */
const MONTHS = [1, 2, 3, 6, 12].map((value) => ({ value: String(value), label: monthsLabel(value) }));

/** «Оплата и тариф» кафе: вид владения, тариф, доп. продукты и счета. Онлайн-оплаты нет — счёт отмечают вручную. */
export function CafeBillingModal({ cafe, onClose }: { cafe: PlatformCafe; onClose: () => void }) {
  const billing = useCafeBilling(cafe.id);
  const data = billing.data;
  return <Dialog onClose={onClose} maxWidth={768}>
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}><Text translate>Оплата и тариф</Text> · {cafe.name}</Text>
      <FastPressable hitSlop={12} accessibilityRole="button" accessibilityLabel="Закрыть" onPress={onClose}><Text style={styles.close}>✕</Text></FastPressable>
    </View>
    {data ? <AnchoredSelectScope>
      <PlanSection key={`${data.ownership}|${data.plan.name}|${data.plan.price}|${data.plan.trialEndsAt}`} cafeId={cafe.id} data={data} />
      <ProductsSection cafeId={cafe.id} data={data} />
      <InvoicesSection cafeId={cafe.id} data={data} />
    </AnchoredSelectScope> : billing.isError ? <View style={{ marginTop: spacing.lg }}><ErrorBox error={billing.error} /></View>
      : <View style={styles.spinner}><ActivityIndicator color={colors.primary} /></View>}
  </Dialog>;
}

function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return <View style={styles.section}>
    <View style={styles.sectionHead}><Text style={styles.sectionTitle} translate>{title}</Text>{aside}</View>
    {children}
  </View>;
}

function SomInput({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder?: string }) {
  return <PlatformInput compact suffix="с/мес" keyboardType="decimal-pad" value={value} placeholder={placeholder}
    onChangeText={(next) => onChange(decimalText(next))} />;
}

function DateInput({ value, onChange, onValid, label }: { value: string; onChange: (value: string) => void; onValid: (valid: boolean) => void; label: string }) {
  return <DateField value={value} onChangeText={onChange} onValidityChange={onValid} accessibilityLabel={label} style={styles.dateInput} />;
}

function PlanSection({ cafeId, data }: { cafeId: string; data: PlatformCafeBilling }) {
  const t = useT();
  const { plan } = useCafeBillingActions(cafeId);
  const initial = {
    ownership: data.ownership,
    planName: data.plan.name,
    planPrice: data.plan.price ? String(Number(data.plan.price)) : '',
    trialEndsAt: dateInputValue(data.plan.trialEndsAt),
  };
  const [form, setForm] = React.useState(initial);
  const [dateValid, setDateValid] = React.useState(true);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const lifetime = form.ownership === 'lifetime';
  const state = planState(data.plan.state);
  const save = () => act(() => plan.mutateAsync({
    ownership: form.ownership,
    planName: form.planName,
    ...(lifetime ? {} : { planPrice: Number(form.planPrice || 0) }),
    trialEndsAt: form.trialEndsAt ? endOfDayIso(form.trialEndsAt) : null,
  }), 'Тариф сохранён');
  return <Section title="Тариф" aside={<BillingBadge tone={state.tone}>{state.label}</BillingBadge>}>
    <View accessibilityRole="radiogroup" style={{ gap: 4 }}>
      {(['subscription', 'lifetime'] as Ownership[]).map((ownership) => <RadioRow key={ownership} checked={form.ownership === ownership}
        onPress={() => setForm({ ...form, ownership })} title={OWNERSHIP_LABEL[ownership]}
        text={ownership === 'subscription'
          ? 'Платит каждый месяц за основной тариф и платные дополнительные продукты'
          : 'Основной тариф выкуплен и не оплачивается; платные дополнительные продукты — каждый месяц'} />)}
    </View>
    <View style={styles.fields}>
      <FormField label="Тариф" style={styles.name}>
        <PlatformInput compact value={form.planName} maxLength={80} placeholder="Стандарт" onChangeText={(planName) => setForm({ ...form, planName })} />
      </FormField>
      {!lifetime ? <FormField label="Цена в месяц" style={styles.price}>
        <SomInput value={form.planPrice} placeholder="0" onChange={(planPrice) => setForm({ ...form, planPrice })} />
      </FormField> : null}
      {!lifetime ? <FormField label="Пробный период до" style={styles.price}>
        <DateInput label="Пробный период до" value={form.trialEndsAt} onChange={(trialEndsAt) => setForm((current) => ({ ...current, trialEndsAt }))} onValid={setDateValid} />
      </FormField> : null}
      <Button size="md" title={plan.isPending ? 'Сохраняем…' : 'Сохранить'} style={styles.button} disabled={!dirty || !dateValid || plan.isPending} onPress={() => void save()} />
    </View>
    <Text style={[platformStyles.small, { marginTop: spacing.sm }]}>
      {lifetime ? t('В кабинете кафе: «Лицензия навсегда» без суммы. Авто-приостановка по «оплачено до» не действует.')
        : fill(t('Оплачено до: {date}. Дату продлевает оплаченный счёт с тарифом.'), { date: shortDate(data.plan.paidUntil) })}
    </Text>
  </Section>;
}

function ProductsSection({ cafeId, data }: { cafeId: string; data: PlatformCafeBilling }) {
  const t = useT();
  const [editing, setEditing] = React.useState<string | null>(null);
  return <Section title="Дополнительные продукты">
    <View style={styles.list}>
      {data.products.map((product, index) => {
        const state = productState(product.state);
        const open = editing === product.id;
        return <View key={product.id} style={[styles.product, index > 0 && styles.divider]}>
          <View style={styles.wrapRow}>
            <View style={styles.labels}>
              <Text style={styles.strong}>{product.name}</Text>
              <BillingBadge tone={state.tone}>{state.label}</BillingBadge>
              {product.state === 'trial' ? <Text style={platformStyles.small}>{fill(t('до {date}'), { date: shortDate(product.trialEndsAt) })}</Text> : null}
              {product.customPrice != null ? <Text style={platformStyles.small} translate>своя цена</Text> : null}
            </View>
            <View style={styles.inline}>
              <Text style={styles.value} translate>{monthlyPrice(product.price)}</Text>
              <TextLink title={open ? 'Свернуть' : 'Изменить'} onPress={() => setEditing(open ? null : product.id)} />
            </View>
          </View>
          {open ? <ProductEditor cafeId={cafeId} product={product} onDone={() => setEditing(null)} /> : null}
        </View>;
      })}
    </View>
    <Text style={[platformStyles.small, { marginTop: spacing.sm }]} translate>
      {'Приложения (QR-меню, онлайн-меню, Atlas, табло) подключаются у кафе сами — здесь только статус для счёта и своя цена. Цены каталога меняются во вкладке «Оплата».'}
    </Text>
  </Section>;
}

type ProductMode = 'auto' | 'active' | 'trial' | 'disabled';

function ProductEditor({ cafeId, product, onDone }: { cafeId: string; product: BillingProduct; onDone: () => void }) {
  const t = useT();
  const actions = useCafeBillingActions(cafeId);
  const [mode, setMode] = React.useState<ProductMode>(!product.overridden ? 'auto'
    : product.state === 'disabled' ? 'disabled' : product.state === 'trial' || product.state === 'trial_ended' ? 'trial' : 'active');
  const [price, setPrice] = React.useState(product.customPrice != null ? String(Number(product.customPrice)) : '');
  const [trialEnd, setTrialEnd] = React.useState(dateInputValue(product.trialEndsAt) || inDays(product.trialDays || 14));
  const [dateValid, setDateValid] = React.useState(true);
  const busy = actions.product.isPending || actions.resetProduct.isPending;
  const modes: { key: ProductMode; title: string; text: string }[] = [
    {
      key: 'auto',
      title: product.appKey ? 'По подключению приложения' : 'Не подключён',
      text: product.appKey ? 'Подключено в «Приложениях» — активен, по цене каталога' : 'Продукт у кафе не подключён',
    },
    { key: 'active', title: 'Активен', text: 'Подключён и попадает в счёт, если платный' },
    { key: 'trial', title: 'Пробный период', text: 'Не оплачивается до конца пробного периода' },
    { key: 'disabled', title: 'Отключён', text: 'В счёт не попадает' },
  ];
  async function save() {
    const ok = mode === 'auto'
      ? await act(() => actions.resetProduct.mutateAsync(product.id), 'Настройки продукта сброшены')
      : await act(() => actions.product.mutateAsync({
        productId: product.id,
        status: mode,
        priceMonthly: price === '' ? null : Number(price),
        trialEndsAt: mode === 'trial' ? endOfDayIso(trialEnd) : null,
      }), 'Продукт сохранён');
    if (ok) onDone();
  }
  return <View style={styles.editor}>
    <View accessibilityRole="radiogroup" style={styles.modes}>
      {modes.map((item) => <RadioRow key={item.key} style={styles.mode} checked={mode === item.key} onPress={() => setMode(item.key)} title={item.title} text={item.text} />)}
    </View>
    {mode !== 'auto' ? <View style={styles.fields}>
      <FormField label="Своя цена" style={styles.price} hint={fill(t('Пусто — цена каталога: {price}'), { price: t(monthlyPrice(product.catalogPrice)) })}>
        <SomInput value={price} onChange={setPrice} placeholder={String(Number(product.catalogPrice))} />
      </FormField>
      {mode === 'trial' ? <FormField label="Пробный период до" style={styles.price}>
        <DateInput label="Пробный период до" value={trialEnd} onChange={setTrialEnd} onValid={setDateValid} />
      </FormField> : null}
    </View> : null}
    <View style={[styles.inline, { marginTop: spacing.md, gap: spacing.sm }]}>
      <Button size="md" title={busy ? 'Сохраняем…' : 'Сохранить'} disabled={busy || (mode === 'trial' && (!trialEnd || !dateValid))} onPress={() => void save()} />
      <GhostButton title="Отмена" onPress={onDone} />
    </View>
  </View>;
}

function InvoicesSection({ cafeId, data }: { cafeId: string; data: PlatformCafeBilling }) {
  const { createInvoice } = useCafeBillingActions(cafeId);
  const [months, setMonths] = React.useState(1);
  const [dueDate, setDueDate] = React.useState(inDays(data.payment.dueDays));
  const [dueValid, setDueValid] = React.useState(true);
  const [customTitle, setCustomTitle] = React.useState('');
  const [customAmount, setCustomAmount] = React.useState('');
  const [comment, setComment] = React.useState('');
  const printing = React.useRef(false);
  const custom = customTitle.trim() && Number(customAmount) > 0 ? Number(customAmount) : 0;
  const total = Number(data.nextInvoice.total) * months + custom;

  async function create() {
    const ok = await act(() => createInvoice.mutateAsync({
      months,
      dueDate: dueDate ? endOfDayIso(dueDate) : undefined,
      comment: comment.trim() || undefined,
      ...(custom ? { customTitle: customTitle.trim(), customAmount: custom } : {}),
    }), 'Счёт выставлен');
    if (ok) {
      setCustomTitle('');
      setCustomAmount('');
      setComment('');
    }
  }

  // The system allows one print dialog at a time.
  function print(invoice: BillingInvoice) {
    if (printing.current) return;
    printing.current = true;
    const html = billingInvoiceHtml(invoice, { cafeName: data.cafe.name, payer: data.payer, payment: data.payment });
    void waitForNativePrintReturn(() => Print.printAsync({ html }))
      .catch((error) => notify(apiError(error), 'error'))
      .finally(() => { printing.current = false; });
  }

  return <Section title="Счета">
    <View style={styles.newInvoice}>
      <Text style={styles.strong} translate>Новый счёт</Text>
      {data.nextInvoice.lines.length ? <View style={{ marginTop: spacing.sm, gap: 4 }}>
        {data.nextInvoice.lines.map((line) => <View key={`${line.kind}-${line.title}`} style={styles.line}>
          <Text style={styles.lineTitle} translate>{line.title}</Text>
          <Text style={styles.lineValue}>{money(Number(line.unitPrice) * months)}</Text>
        </View>)}
      </View> : <Text style={[platformStyles.small, { marginTop: 4 }]} translate>
        {data.ownership === 'lifetime'
          ? 'У лицензии навсегда в счёт идут только платные доп. продукты — сейчас их нет.'
          : 'Цена тарифа 0 и платных доп. продуктов нет. Можно выставить разовую позицию.'}
      </Text>}
      <View style={styles.fields}>
        <FormField label="Период" style={styles.price}>
          <Select title="Период" value={String(months)} options={MONTHS} onChange={(value) => setMonths(Number(value))} style={styles.select} textStyle={styles.selectText} />
        </FormField>
        <FormField label="Оплатить до" style={styles.price}>
          <DateInput label="Оплатить до" value={dueDate} onChange={setDueDate} onValid={setDueValid} />
        </FormField>
        <FormField label="Разовая позиция" style={styles.name}>
          <PlatformInput compact value={customTitle} maxLength={200} placeholder="Установка и обучение" onChangeText={setCustomTitle} />
        </FormField>
        <FormField label="Сумма" style={styles.price}>
          <PlatformInput compact suffix="с" keyboardType="decimal-pad" value={customAmount} placeholder="0" onChangeText={(value) => setCustomAmount(decimalText(value))} />
        </FormField>
      </View>
      <FormField label="Комментарий в счёте" style={{ marginTop: spacing.md }}>
        <PlatformInput compact value={comment} maxLength={500} placeholder="Необязательно" onChangeText={setComment} />
      </FormField>
      <View style={[styles.wrapRow, { marginTop: spacing.md }]}>
        <Text style={styles.value}><Text translate>Итого:</Text> <Text style={styles.total}>{money(total)}</Text></Text>
        <Button size="md" title={createInvoice.isPending ? 'Выставляем…' : 'Выставить счёт'}
          disabled={total <= 0 || !dueValid || !dueDate || createInvoice.isPending} onPress={() => void create()} />
      </View>
    </View>
    <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
      {data.invoices.length === 0 ? <Text style={styles.empty} translate>Счетов пока нет.</Text> : null}
      {data.invoices.map((invoice) => <InvoiceRow key={invoice.id} cafeId={cafeId} invoice={invoice} onPrint={() => print(invoice)} />)}
    </View>
  </Section>;
}

function InvoiceRow({ cafeId, invoice, onPrint }: { cafeId: string; invoice: BillingInvoice; onPrint: () => void }) {
  const t = useT();
  const actions = useCafeBillingActions(cafeId);
  const [mode, setMode] = React.useState<'pay' | 'cancel' | null>(null);
  const [paidAt, setPaidAt] = React.useState(() => inDays(0));
  const [paidValid, setPaidValid] = React.useState(true);
  const [note, setNote] = React.useState('');
  const status = invoiceStatus(invoice);
  const pending = invoice.status === 'pending';
  const number = String(invoice.number);
  return <View style={styles.invoice}>
    <View style={styles.wrapRow}>
      <View style={styles.labels}>
        <Text style={styles.total}>№ {invoice.number}</Text>
        <BillingBadge tone={status.tone}>{status.label}</BillingBadge>
        <Text style={styles.empty}>{periodLabel(invoice.periodStart, invoice.periodEnd)}</Text>
      </View>
      <View style={styles.inline}>
        <Text style={styles.total}>{money(invoice.total)}</Text>
        <TextLink title="Печать" onPress={onPrint} />
      </View>
    </View>
    <Text style={[platformStyles.small, { marginTop: 4 }]}>
      {invoice.lines.map((line) => t(line.title)).join(', ')}{' · '}
      {invoice.status === 'paid' ? `${fill(t('оплачен {date}'), { date: shortDate(invoice.paidAt) })}${invoice.paymentNote ? ` (${invoice.paymentNote})` : ''}`
        : invoice.status === 'cancelled' ? fill(t('отменён {date}'), { date: shortDate(invoice.cancelledAt) })
          : fill(t('оплатить до {date}'), { date: shortDate(invoice.dueDate) })}
    </Text>
    {pending && !mode ? <View style={styles.actions}>
      <Button size="md" variant="secondary" title="Отметить оплаченным" style={styles.button} onPress={() => setMode('pay')} />
      <GhostButton danger title="Отменить счёт" onPress={() => setMode('cancel')} />
    </View> : null}
    {pending && mode === 'pay' ? <View style={[styles.editor, styles.payRow]}>
      <FormField label="Дата оплаты" style={styles.price}>
        <DateInput label="Дата оплаты" value={paidAt} onChange={setPaidAt} onValid={setPaidValid} />
      </FormField>
      <FormField label="Как оплачено" style={styles.name}>
        <PlatformInput compact value={note} maxLength={300} placeholder="Перевод на счёт, наличные…" onChangeText={setNote} />
      </FormField>
      <Button size="md" title={actions.pay.isPending ? 'Сохраняем…' : 'Оплачен'} style={styles.button} disabled={!paidAt || !paidValid || actions.pay.isPending}
        onPress={() => void act(() => actions.pay.mutateAsync({ invoiceId: invoice.id, paidAt: endOfDayIso(paidAt), note: note.trim() || undefined }),
          fill(t('Счёт № {number} оплачен'), { number }))} />
      <GhostButton title="Отмена" onPress={() => setMode(null)} />
    </View> : null}
    {pending && mode === 'cancel' ? <View style={[styles.editor, styles.payRow, styles.cancel]}>
      <Text style={styles.cancelText}>{fill(t('Отменить счёт № {number}? Кафе перестанет его видеть.'), { number })}</Text>
      <Button size="md" variant="danger" fontWeight="600" title="Отменить счёт" style={styles.button} disabled={actions.cancel.isPending}
        onPress={() => void act(() => actions.cancel.mutateAsync(invoice.id), fill(t('Счёт № {number} отменён'), { number }))} />
      <GhostButton title="Не отменять" onPress={() => setMode(null)} />
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  title: { flex: 1, minWidth: 0, fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  close: { fontSize: 15, lineHeight: 22, color: colors.textMuted },
  spinner: { alignItems: 'center', paddingVertical: 48 },
  section: { marginTop: 20, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.lg },
  sectionHead: { marginBottom: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  sectionTitle: { flexShrink: 1, fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  fields: { marginTop: spacing.md, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: spacing.md },
  // A phone fits two fields side by side; the wider names take the whole row there.
  name: { flexGrow: 1, flexBasis: 200, maxWidth: 260 },
  price: { flexGrow: 1, flexBasis: 128, maxWidth: 176 },
  button: { height: 36 },
  dateInput: { height: 36, paddingVertical: 0 },
  select: { height: 36 },
  selectText: { fontSize: 15 },
  list: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  product: { paddingHorizontal: spacing.md, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  labels: { flexShrink: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  inline: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  strong: { flexShrink: 1, fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  value: { fontSize: fontSize.sm, color: colors.textSecondary },
  total: { fontSize: fontSize.sm, fontWeight: '700', color: colors.textPrimary },
  empty: { fontSize: fontSize.sm, color: colors.textMuted },
  editor: { marginTop: spacing.sm, borderRadius: radius.sm, backgroundColor: colors.background, padding: spacing.md },
  modes: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 4 },
  mode: { flexGrow: 1, flexBasis: 240 },
  newInvoice: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: spacing.md },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  lineTitle: { flex: 1, minWidth: 0, fontSize: fontSize.sm, color: colors.textSecondary },
  lineValue: { fontSize: fontSize.sm, color: colors.textPrimary },
  invoice: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: 10 },
  actions: { marginTop: spacing.sm, flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  payRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: spacing.md },
  cancel: { alignItems: 'center', backgroundColor: 'rgba(239,68,68,0.05)' },
  cancelText: { fontSize: fontSize.sm, color: colors.danger },
});
