// Port of PWA features/settings/billing/BillingPage.tsx (+ billing.css): «Настройки → Оплата подписки».
import React, { useRef, useState } from 'react';
import { Clipboard, Image, Linking, StyleSheet, useWindowDimensions } from 'react-native';
import * as Print from 'expo-print';
import Svg, { Path } from 'react-native-svg';
import { useNavigation } from '@react-navigation/native';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { money } from '@/utils/format';
import { colors, useThemeColor } from '@/theme';
import {
  useBillingInvoices, useBillingOverview, useUpdateBillingPayer,
  type BillingInvoice, type BillingOverview, type BillingPayer, type BillingProduct,
} from '@/services/api/billing';
import { waitForNativePrintReturn } from '@/screens/admin/nativePrintLifecycle';
import { RecordCard, RecordMetric, useRecordCards } from '@/screens/admin/RecordCards';
import { WorkspaceTabs } from '@/screens/admin/WorkspaceTabs';
import { QrEmpty } from '@/screens/admin/qr/qrUi';
import { SettingsForm, SettingsGate, SettingsHint, SettingsRow, SettingsSection, settingsStyles } from '../SettingsLayout';
import {
  OWNERSHIP_LABEL, billingInvoiceHtml, fill, invoiceStatus, longDate, monthlyPrice, paymentPurpose, periodLabel, planState,
  productState, shortDate, telLink, type BillingTone,
} from './billing-format';

export type BillingTab = 'overview' | 'subscriptions' | 'invoices' | 'settings';

export const BILLING_TABS: { key: BillingTab; label: string }[] = [
  { key: 'overview', label: 'Обзор' },
  { key: 'subscriptions', label: 'Подписки' },
  { key: 'invoices', label: 'Оплаченные счета' },
  { key: 'settings', label: 'Настройки' },
];

/** PWA `.billing-overview`: two columns from 1100 px of content, one column up to 760 px below that. */
const TWO_COLUMNS = 1100;

/**
 * «Настройки → Оплата подписки» (только владелец): счёт к оплате, тариф и доп. продукты, оплаченные счета
 * и плательщик в счетах. Онлайн-оплаты нет: «Оплатить» показывает реквизиты и QR, счёт отмечает менеджер.
 */
export function BillingPage({ initialTab = 'overview' }: { initialTab?: BillingTab }) {
  const [tab, setTab] = useState<BillingTab>(initialTab);
  const overview = useBillingOverview();
  return <View style={styles.page}>
    <View style={styles.tabs}>
      <WorkspaceTabs label="Разделы оплаты подписки" value={tab} onChange={setTab} items={BILLING_TABS} />
    </View>
    <View style={styles.body}>
      <SettingsGate query={overview}>
        {() => overview.data ? <>
          {tab === 'overview' && <BillingOverviewTab data={overview.data} onTab={setTab} />}
          {tab === 'subscriptions' && <BillingSubscriptionsTab data={overview.data} />}
          {tab === 'invoices' && <BillingInvoicesTab data={overview.data} />}
          {tab === 'settings' && <BillingSettingsTab key={JSON.stringify(overview.data.payer)} payer={overview.data.payer} />}
        </> : null}
      </SettingsGate>
    </View>
  </View>;
}

const BADGE_TONES: Record<BillingTone, { color: string; backgroundColor: string }> = {
  info: { color: colors.primary, backgroundColor: 'rgba(0, 91, 255, 0.14)' },
  success: { color: colors.success, backgroundColor: 'rgba(22, 163, 74, 0.13)' },
  warning: { color: colors.warning, backgroundColor: 'rgba(245, 158, 11, 0.14)' },
  danger: { color: colors.danger, backgroundColor: 'rgba(239, 68, 68, 0.12)' },
  muted: { color: colors.textSecondary, backgroundColor: 'rgba(100, 116, 139, 0.12)' },
};

export function BillingBadge({ tone, children }: { tone: BillingTone; children: string }) {
  const { color, backgroundColor } = BADGE_TONES[tone];
  return <View style={[styles.badge, { backgroundColor }]}>
    <Text style={[styles.badgeText, { color }]} numberOfLines={1} translate>{children}</Text>
  </View>;
}

function useNotify() {
  const push = useNotifications((state) => state.push);
  return (message: string, type: 'success' | 'error') => push({ message, type, at: new Date().toISOString() });
}

/** PWA printBillingInvoice: the system print dialog, where the invoice is also saved as PDF. */
function usePrintInvoice(data: BillingOverview) {
  const notify = useNotify();
  const printing = useRef(false);
  return (invoice: BillingInvoice) => {
    // One print dialog at a time: a second tap while it opens does nothing.
    if (printing.current) return;
    printing.current = true;
    const html = billingInvoiceHtml(invoice, { cafeName: data.cafe.name, payer: data.payer, payment: data.payment });
    void waitForNativePrintReturn(() => Print.printAsync({ html }))
      .catch((failure: unknown) => notify(apiError(failure), 'error'))
      .finally(() => { printing.current = false; });
  };
}

/** The scrolling area of a tab with the settings gutter (12 px on a phone, 20 px from 640). */
function TabScroll({ children, onWidth }: { children: React.ReactNode; onWidth?: (width: number) => void }) {
  const { width } = useWindowDimensions();
  const gutter = width < 640 ? 12 : 20;
  return <ScrollView style={styles.scroll} contentContainerStyle={[styles.scrollContent, { paddingHorizontal: gutter }]}
    showsVerticalScrollIndicator={false} onLayout={(event) => onWidth?.(event.nativeEvent.layout.width - gutter * 2)}>
    {children}
  </ScrollView>;
}

function Card({ children, style }: { children: React.ReactNode; style?: object }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

function CardHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return <View style={styles.cardHead}>
    <Text accessibilityRole="header" style={styles.cardTitle}>{title}</Text>
    {children}
  </View>;
}

function Link({ children, onPress, style }: { children: string; onPress: () => void; style?: object }) {
  return <Text accessibilityRole="link" style={[styles.link, style]} onPress={onPress} suppressHighlighting translate>{children}</Text>;
}

function Total({ label, value, pay = false }: { label: string; value: string; pay?: boolean }) {
  return <View style={[styles.total, pay && styles.totalPay]}>
    <Text style={[styles.totalText, styles.totalLabel, pay && styles.totalPayText]} translate>{label}</Text>
    <Text style={[styles.totalText, styles.totalValue, pay && styles.totalPayText]}>{value}</Text>
  </View>;
}

/** PWA `.billing-facts`: a grey label column and the value; `stacked` puts the label above (pay window ≤ 520 px). */
function Facts({ rows, labelWidth = 136, stacked = false, style }: {
  rows: ({ label: string; value: React.ReactNode } | false | null | undefined)[];
  labelWidth?: number;
  stacked?: boolean;
  style?: object;
}) {
  return <View style={[styles.facts, style]}>
    {rows.filter((row): row is { label: string; value: React.ReactNode } => !!row).map(({ label, value }) => (
      <View key={label} style={stacked ? undefined : styles.factRow}>
        <Text style={[styles.factLabel, !stacked && { width: labelWidth }]} translate>{label}</Text>
        <View style={styles.factValue}>{typeof value === 'string' ? <Text style={styles.factText}>{value}</Text> : value}</View>
      </View>
    ))}
  </View>;
}

// ---------- Обзор ----------

function BillingOverviewTab({ data, onTab }: { data: BillingOverview; onTab: (tab: BillingTab) => void }) {
  const [width, setWidth] = useState(0);
  const wide = width >= TWO_COLUMNS;
  return <TabScroll onWidth={setWidth}>
    <View style={wide ? styles.overviewWide : styles.overview}>
      <View style={wide ? styles.overviewMain : undefined}><InvoiceCard data={data} /></View>
      <View style={wide ? styles.overviewSide : undefined}><SubscriptionsCard data={data} onDetails={() => onTab('subscriptions')} /></View>
    </View>
  </TabScroll>;
}

function InvoiceCard({ data }: { data: BillingOverview }) {
  const t = useT();
  const map = useThemeColor();
  const invoice = data.currentInvoice;
  const [details, setDetails] = useState(false);
  const [paying, setPaying] = useState(false);
  const print = usePrintInvoice(data);

  if (!invoice) return <NoInvoiceCard data={data} />;
  const status = invoiceStatus(invoice);
  const pending = invoice.status === 'pending';
  return <Card>
    <CardHead title={`${t('Счёт')} ${invoice.number}`}><BillingBadge tone={status.tone}>{status.label}</BillingBadge></CardHead>
    <Text style={[styles.due, invoice.overdue && styles.dueDanger]}>
      {pending ? fill(t('Оплатить до {date}'), { date: longDate(invoice.dueDate) }) : fill(t('Оплачен {date}'), { date: longDate(invoice.paidAt) })}
    </Text>
    <FastPressable accessibilityRole="button" accessibilityState={{ expanded: details }} hitSlop={8}
      onPress={() => setDetails((open) => !open)} style={styles.detailsToggle}>
      <Text style={[styles.link, styles.detailsToggleText]} translate>Детали счёта</Text>
      <Svg width={12} height={12} viewBox="0 0 12 12" style={details ? styles.chevronOpen : undefined}>
        <Path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke={map(colors.primary)} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </FastPressable>
    {details ? <InvoiceDetails invoice={invoice} /> : null}
    <Total label={pending ? 'К оплате' : 'Оплачено'} value={money(invoice.total)} />
    <View style={styles.actions}>
      {pending ? <Button title="Оплатить" size="md" style={styles.actionButton} onPress={() => setPaying(true)} /> : null}
      <FastPressable accessibilityRole="button" accessibilityLabel={t('Скачать счёт')} onPress={() => print(invoice)}
        style={[styles.actionButton, styles.download]}>
        <PwaIcon name="import" size={16} color={colors.primary} />
        <Text style={styles.downloadText} translate>Скачать счёт</Text>
      </FastPressable>
    </View>
    {data.pendingCount > 1 ? <SettingsHint>
      {fill(t('Всего неоплаченных счетов: {count} на {total}'), { count: String(data.pendingCount), total: money(data.pendingTotal) })}
    </SettingsHint> : null}
    {paying ? <PayInvoiceModal invoice={invoice} data={data} onClose={() => setPaying(false)} onPrint={() => print(invoice)} /> : null}
  </Card>;
}

function InvoiceDetails({ invoice }: { invoice: BillingInvoice }) {
  const t = useT();
  return <View style={styles.details}>
    <Facts rows={[
      { label: 'Период', value: periodLabel(invoice.periodStart, invoice.periodEnd) },
      { label: 'Выставлен', value: longDate(invoice.issuedAt) },
      !!invoice.paymentNote && { label: 'Оплата', value: invoice.paymentNote },
    ]} />
    <View style={styles.lines}>
      {invoice.lines.map((line) => <View key={line.id} style={styles.line}>
        <View style={styles.lineName}>
          <Text style={styles.lineText}>{line.title}</Text>
          {line.kind !== 'custom' ? <Text style={styles.lineSub}>{`${line.months} ${t('мес.')} × ${money(line.unitPrice)}`}</Text> : null}
        </View>
        <Text style={[styles.lineText, styles.lineAmount]}>{money(line.amount)}</Text>
      </View>)}
    </View>
    {invoice.comment ? <SettingsHint>{invoice.comment}</SettingsHint> : null}
  </View>;
}

/** Счетов нет: что будет дальше — по виду владения и тарифу. */
function NoInvoiceCard({ data }: { data: BillingOverview }) {
  const t = useT();
  const lifetime = data.ownership === 'lifetime';
  const monthly = Number(data.monthlyTotal) > 0;
  let text: string;
  if (lifetime) {
    text = monthly
      ? `${t('Основной тариф выкуплен навсегда. Счёт за платные дополнительные продукты придёт перед новым периодом')}: ${money(data.monthlyTotal)} ${t('в месяц')}.`
      : t('Основной тариф выкуплен навсегда. Счета приходят только за платные дополнительные продукты, а все подключённые сейчас бесплатные.');
  } else if (data.plan.state === 'trial') {
    text = `${fill(t('Идёт пробный период до {date}.'), { date: longDate(data.plan.trialEndsAt) })} ${t('Счёт придёт перед его окончанием.')}`;
  } else if (!monthly) {
    text = t('Сейчас платить не за что: стоимость тарифа ещё не назначена, а подключённые продукты бесплатные.');
  } else if (data.plan.paidUntil) {
    text = `${fill(t('Подписка оплачена до {date}.'), { date: longDate(data.plan.paidUntil) })} ${t('Следующий счёт придёт перед этой датой')}: ${money(data.monthlyTotal)} ${t('в месяц')}.`;
  } else {
    text = `${t('Счёт придёт перед началом периода')}: ${money(data.monthlyTotal)} ${t('в месяц')}.`;
  }
  return <Card>
    <CardHead title={t('Счетов к оплате нет')}><BillingBadge tone="success">Нет долгов</BillingBadge></CardHead>
    <Text style={styles.due}>{text}</Text>
    <Total label="К оплате" value={money(0)} />
  </Card>;
}

function SubscriptionsCard({ data, onDetails }: { data: BillingOverview; onDetails: () => void }) {
  const t = useT();
  const navigation = useNavigation<{ navigate: (screen: 'Admin', params: object) => void }>();
  const lifetime = data.ownership === 'lifetime';
  const plan = planState(data.plan.state);
  const connected = data.products.filter((product) => product.connected || product.state === 'disabled');
  return <Card>
    <CardHead title={t('Подписки')}><Link style={styles.headLink} onPress={onDetails}>Детали</Link></CardHead>
    <View style={[styles.row, styles.rowMain]}>
      <View style={styles.rowName}>
        <Text style={[styles.rowText, styles.rowStrong]}>{data.plan.product}</Text>
        <BillingBadge tone={plan.tone}>{plan.label}</BillingBadge>
      </View>
      <Text style={[styles.rowText, styles.rowStrong, styles.rowPrice]} translate>{lifetime ? '' : monthlyPrice(data.plan.price)}</Text>
    </View>
    <View style={styles.row}>
      <View style={styles.rowName}>
        <Text style={styles.rowText}>{`${t('Тариф')} ${data.plan.name}`}</Text>
        <Text style={[styles.rowText, styles.muted, styles.rowMuted]} translate>1 заведение</Text>
      </View>
      <Text style={[styles.rowText, styles.rowPrice]}>{lifetime ? t('Навсегда') : money(data.plan.price ?? 0)}</Text>
    </View>
    <Text accessibilityRole="header" style={styles.subtitle} translate>Дополнительные продукты</Text>
    {connected.length ? connected.map((product, index) => <ProductRow key={product.id} product={product} first={index === 0} />) : (
      <Text style={[styles.muted, styles.empty]}>
        {`${t('Не подключены. Подключить можно в разделе')} `}
        <Text accessibilityRole="link" style={styles.emptyLink} suppressHighlighting
          onPress={() => navigation.navigate('Admin', { section: 'apps', view: 'all' })}>{t('«Приложения»')}</Text>.
      </Text>
    )}
  </Card>;
}

function ProductRow({ product, first }: { product: BillingProduct; first: boolean }) {
  const state = productState(product.state);
  return <View style={[styles.row, !first && styles.rowDivided]}>
    <View style={styles.rowName}>
      <Text style={styles.rowText}>{product.name}</Text>
      <BillingBadge tone={state.tone}>{state.label}</BillingBadge>
    </View>
    <Text style={[styles.rowText, styles.rowStrong, styles.rowPrice]} translate>{monthlyPrice(product.price)}</Text>
  </View>;
}

// ---------- Оплатить ----------

function PayInvoiceModal({ invoice, data, onClose, onPrint }: {
  invoice: BillingInvoice;
  data: BillingOverview;
  onClose: () => void;
  onPrint: () => void;
}) {
  const t = useT();
  const notify = useNotify();
  const narrow = useWindowDimensions().width <= 520;
  const { payment } = data;
  const purpose = paymentPurpose(invoice, data.cafe.name, t('Оплата по счёту №'));
  const requisites = [
    { label: 'Получатель', value: payment.recipientName },
    { label: 'ИНН', value: payment.recipientInn },
    { label: 'Банк', value: payment.bankName },
    { label: 'БИК', value: payment.bankBik },
    { label: 'Расчётный счёт', value: payment.bankAccount, copy: true },
  ].filter((item): item is { label: string; value: string; copy?: boolean } => !!item.value);
  const nothing = !requisites.length && !payment.qrImage && !payment.managerPhone;

  function copy(text: string) {
    try {
      Clipboard.setString(text);
      notify(t('Скопировано'), 'success');
    } catch {
      notify(t('Не удалось скопировать'), 'error');
    }
  }
  const copyable = (value: string) => <Text style={styles.factText}>
    {value}{'  '}<Text accessibilityRole="button" style={styles.copyLink} suppressHighlighting onPress={() => copy(value)}>{t('Копировать')}</Text>
  </Text>;
  const factsWidth = 150;

  return <BottomSheet modal={512} visible title={`${t('Оплата счёта')} ${invoice.number}`} onClose={onClose}
    footer={<View style={styles.payFooter}>
      <Button title="Скачать счёт" variant="secondary" size="md" style={styles.payGhost} onPress={onPrint} />
      <Button title="Понятно" size="md" onPress={onClose} />
    </View>}>
    <SheetScrollView contentContainerStyle={styles.pay}>
      <Total label="К оплате" value={money(invoice.total)} pay />
      <Text style={styles.muted}>{fill(t('Оплатить до {date}'), { date: longDate(invoice.dueDate) })}</Text>
      {nothing ? (
        <Text style={styles.payNote} translate>
          Реквизиты для оплаты ещё не заполнены. Свяжитесь с менеджером EDU POS — он подскажет, как оплатить.
        </Text>
      ) : (
        <View style={payment.qrImage && !narrow ? styles.payGridQr : styles.payGrid}>
          {payment.qrImage ? <View style={styles.payQr}>
            <Image accessibilityLabel={t('QR-код для оплаты')} source={{ uri: payment.qrImage }} resizeMode="contain" style={styles.payQrImage} />
            <Text style={styles.payQrCaption} translate>Отсканируйте в приложении банка</Text>
          </View> : null}
          {requisites.length > 0 ? <Facts stacked={narrow} labelWidth={factsWidth} style={styles.payFacts}
            rows={requisites.map((item) => ({ label: item.label, value: item.copy ? copyable(item.value) : item.value }))} /> : null}
        </View>
      )}
      <Facts stacked={narrow} labelWidth={factsWidth} rows={[
        { label: 'Назначение платежа', value: copyable(purpose) },
        !!payment.managerPhone && {
          label: 'Менеджер',
          value: <Text style={styles.factText}>
            {payment.managerName ? `${payment.managerName}, ` : ''}
            <Text accessibilityRole="link" style={styles.link} suppressHighlighting
              onPress={() => { void Linking.openURL(telLink(payment.managerPhone ?? '')).catch(() => undefined); }}>
              {payment.managerPhone}
            </Text>
          </Text>,
        },
      ]} />
      {payment.paymentNote ? <Text style={styles.payNote}>{payment.paymentNote}</Text> : null}
      <SettingsHint style={styles.flushHint}>
        Онлайн-оплаты пока нет. После перевода менеджер отметит счёт оплаченным, и статус обновится здесь.
      </SettingsHint>
    </SheetScrollView>
  </BottomSheet>;
}

// ---------- Подписки ----------

function BillingSubscriptionsTab({ data }: { data: BillingOverview }) {
  const t = useT();
  const cards = useRecordCards();
  const lifetime = data.ownership === 'lifetime';
  const plan = planState(data.plan.state);
  const term = (product: BillingProduct) => product.state === 'trial' || product.state === 'trial_ended'
    ? fill(t('Пробный до {date}'), { date: shortDate(product.trialEndsAt) })
    : product.paidUntil ? fill(t('Оплачено до {date}'), { date: shortDate(product.paidUntil) }) : '—';
  const price = (product: BillingProduct) => product.state === 'soon' ? '—' : t(monthlyPrice(product.price));
  return <TabScroll>
    <View style={styles.stack}>
      <Card>
        <CardHead title={t('Основной тариф')} />
        <Facts labelWidth={cards ? 130 : 220} style={styles.factsWide} rows={[
          { label: 'Продукт', value: `${data.plan.product} · ${t('Тариф')} ${data.plan.name} · ${t('1 заведение')}` },
          { label: 'Вид владения', value: t(OWNERSHIP_LABEL[data.ownership] ?? data.ownership) },
          { label: 'Статус', value: <View style={styles.factBadge}><BillingBadge tone={plan.tone}>{plan.label}</BillingBadge></View> },
          { label: 'Стоимость', value: lifetime ? t('Выкуплен навсегда, ежемесячно не оплачивается') : t(monthlyPrice(data.plan.price)) },
          !lifetime && !!data.plan.trialEndsAt && { label: 'Пробный период', value: fill(t('до {date}'), { date: longDate(data.plan.trialEndsAt) }) },
          !lifetime && !!data.plan.paidUntil && { label: 'Оплачено до', value: longDate(data.plan.paidUntil) },
        ]} />
        {lifetime ? <SettingsHint>При лицензии навсегда в счетах только платные дополнительные продукты.</SettingsHint> : null}
      </Card>
      <Card>
        <CardHead title={t('Дополнительные продукты')} />
        {cards ? <View style={styles.records}>
          {data.products.map((product, index) => {
            const state = productState(product.state);
            return <RecordCard key={product.id} first={index === 0} title={<View>
              <Text style={styles.recordTitle}>{product.name}</Text>
              {product.description ? <Text style={styles.tableSub}>{product.description}</Text> : null}
            </View>} trailing={<BillingBadge tone={state.tone}>{state.label}</BillingBadge>}>
              <RecordMetric label="Срок" value={term(product)} />
              <RecordMetric label="Стоимость" value={price(product)} />
            </RecordCard>;
          })}
        </View> : <View style={styles.table}>
          <View style={styles.tableHead}>
            <Text style={[styles.th, styles.colProduct]} translate>Продукт</Text>
            <Text style={[styles.th, styles.colStatus]} translate>Статус</Text>
            <Text style={[styles.th, styles.colTerm]} translate>Срок</Text>
            <Text style={[styles.th, styles.colPrice, styles.num]} translate>Стоимость</Text>
          </View>
          {data.products.map((product) => {
            const state = productState(product.state);
            return <View key={product.id} style={styles.tr}>
              <View style={[styles.td, styles.colProduct]}>
                <Text style={[styles.tdText, styles.rowStrong]}>{product.name}</Text>
                {product.description ? <Text style={styles.tableSub}>{product.description}</Text> : null}
              </View>
              <View style={[styles.td, styles.colStatus]}><View style={styles.factBadge}><BillingBadge tone={state.tone}>{state.label}</BillingBadge></View></View>
              <Text style={[styles.td, styles.tdText, styles.colTerm]}>{term(product)}</Text>
              <Text style={[styles.td, styles.tdText, styles.colPrice, styles.num]}>{price(product)}</Text>
            </View>;
          })}
        </View>}
        <Total label="Итого в месяц" value={money(data.monthlyTotal)} />
        <SettingsHint>Бесплатные продукты в счёт не попадают. Платные продукты в пробный период тоже не оплачиваются.</SettingsHint>
      </Card>
    </View>
  </TabScroll>;
}

// ---------- Оплаченные счета ----------

function BillingInvoicesTab({ data }: { data: BillingOverview }) {
  const t = useT();
  const cards = useRecordCards();
  const invoices = useBillingInvoices();
  const print = usePrintInvoice(data);
  return <SettingsGate query={invoices}>
    {() => {
      const paid = (invoices.data ?? []).filter((invoice) => invoice.status === 'paid');
      if (!paid.length) return <TabScroll>
        <QrEmpty title="Оплаченных счетов пока нет" text="Здесь появятся счета, которые менеджер отметил оплаченными." />
      </TabScroll>;
      const download = (invoice: BillingInvoice) => <Link onPress={() => print(invoice)}>Скачать</Link>;
      return <TabScroll>
        <View style={styles.stack}>
          <Card>
            {cards ? <View style={styles.records}>
              {paid.map((invoice, index) => <RecordCard key={invoice.id} first={index === 0} trailing={download(invoice)} title={<View>
                <Text style={styles.recordTitle}>{`№ ${invoice.number}`}</Text>
                <Text style={styles.tableSub}>{invoice.lines.map((line) => line.title).join(', ')}</Text>
              </View>}>
                <RecordMetric label="Период" value={periodLabel(invoice.periodStart, invoice.periodEnd)} wide />
                <RecordMetric label="Дата оплаты" value={shortDate(invoice.paidAt)} />
                <RecordMetric label="Сумма" value={money(invoice.total)} />
              </RecordCard>)}
            </View> : <View style={styles.table}>
              <View style={styles.tableHead}>
                <Text style={[styles.th, styles.colInvoice]} translate>Счёт</Text>
                <Text style={[styles.th, styles.colPeriod]} translate>Период</Text>
                <Text style={[styles.th, styles.colPaid]} translate>Дата оплаты</Text>
                <Text style={[styles.th, styles.colSum, styles.num]} translate>Сумма</Text>
                <Text accessibilityLabel={t('Действия')} style={[styles.th, styles.colAction]} />
              </View>
              {paid.map((invoice) => <View key={invoice.id} style={styles.tr}>
                <View style={[styles.td, styles.colInvoice]}>
                  <Text style={[styles.tdText, styles.rowStrong]}>{`№ ${invoice.number}`}</Text>
                  <Text style={styles.tableSub}>{invoice.lines.map((line) => line.title).join(', ')}</Text>
                </View>
                <Text style={[styles.td, styles.tdText, styles.colPeriod]}>{periodLabel(invoice.periodStart, invoice.periodEnd)}</Text>
                <Text style={[styles.td, styles.tdText, styles.colPaid]}>{shortDate(invoice.paidAt)}</Text>
                <Text style={[styles.td, styles.tdText, styles.colSum, styles.num]}>{money(invoice.total)}</Text>
                <View style={[styles.td, styles.colAction, styles.actionCell]}>{download(invoice)}</View>
              </View>)}
            </View>}
          </Card>
        </View>
      </TabScroll>;
    }}
  </SettingsGate>;
}

// ---------- Настройки ----------

const PAYER_FIELDS: {
  key: keyof BillingPayer;
  label: string;
  placeholder: string;
  hint?: string;
  type?: 'email' | 'tel';
}[] = [
  { key: 'name', label: 'Плательщик', placeholder: 'ОсОО «Ваше кафе» или ИП Асанов А.', hint: 'Название компании или ИП, как в документах. Пусто — в счёте будет название заведения.' },
  { key: 'inn', label: 'ИНН', placeholder: '01234567890123' },
  { key: 'address', label: 'Юридический адрес', placeholder: 'г. Бишкек, ул. Киевская 120' },
  { key: 'email', label: 'E-mail для счетов', placeholder: 'buh@example.kg', type: 'email' },
  { key: 'phone', label: 'Телефон', placeholder: '+996 500 123 456', type: 'tel' },
];

function BillingSettingsTab({ payer }: { payer: BillingPayer }) {
  const t = useT();
  const update = useUpdateBillingPayer();
  const notify = useNotify();
  const [form, setForm] = useState<BillingPayer>(payer);
  const [error, setError] = useState<string>();
  const dirty = PAYER_FIELDS.some(({ key }) => (form[key] ?? '') !== (payer[key] ?? ''));

  async function save() {
    setError(undefined);
    try {
      await update.mutateAsync(form);
      notify(t('Реквизиты сохранены'), 'success');
    } catch (failure) {
      setError(apiError(failure));
    }
  }

  return <SettingsForm editable dirty={dirty} saving={update.isPending} onSave={save} error={error}>
    <SettingsSection title="Реквизиты плательщика" intro="Эти данные печатаются в счетах на оплату подписки в графе «Покупатель».">
      {PAYER_FIELDS.map((field) => <SettingsRow key={field.key} label={field.label} hint={field.hint}>
        <TextInput accessibilityLabel={field.label} value={form[field.key] ?? ''} placeholder={field.placeholder}
          style={settingsStyles.input} autoCapitalize={field.type ? 'none' : undefined} autoCorrect={field.type ? false : undefined}
          keyboardType={field.type === 'email' ? 'email-address' : field.type === 'tel' ? 'phone-pad' : 'default'}
          onChangeText={(value) => setForm((current) => ({ ...current, [field.key]: value }))} />
      </SettingsRow>)}
    </SettingsSection>
  </SettingsForm>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  tabs: { paddingHorizontal: 16, paddingTop: 12, backgroundColor: colors.card },
  body: { flex: 1 },
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingTop: 16, paddingBottom: 24 },
  overview: { maxWidth: 760, gap: 24 },
  overviewWide: { maxWidth: 1590, flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  overviewMain: { flex: 1.45, minWidth: 0 },
  overviewSide: { flex: 1, minWidth: 0 },
  stack: { maxWidth: 1100, gap: 20 },
  card: {
    minWidth: 0, paddingTop: 20, paddingHorizontal: 20, paddingBottom: 18, borderWidth: 1, borderColor: colors.border, borderRadius: 14,
    backgroundColor: colors.card,
  },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  cardTitle: { flexShrink: 1, minWidth: 0, color: colors.textPrimary, fontSize: 22, lineHeight: 30, fontWeight: '600' },
  headLink: { paddingTop: 5 },
  badge: { height: 24, paddingHorizontal: 9, borderRadius: 8, justifyContent: 'center', alignSelf: 'flex-start', flexShrink: 0 },
  badgeText: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  due: { marginTop: 6, color: colors.textPrimary, fontSize: 16, lineHeight: 24 },
  dueDanger: { color: colors.danger },
  link: { color: colors.primary, fontSize: 15, lineHeight: 20 },
  detailsToggle: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, marginTop: 18 },
  detailsToggleText: { fontSize: 16 },
  chevronOpen: { transform: [{ rotate: '180deg' }] },
  details: { marginTop: 12 },
  lines: { marginTop: 10 },
  line: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  lineName: { flex: 1, minWidth: 0 },
  lineText: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  lineSub: { color: colors.textMuted, fontSize: 13, lineHeight: 20 },
  lineAmount: { paddingLeft: 16, textAlign: 'right', fontVariant: ['tabular-nums'] },
  facts: { gap: 6 },
  factsWide: { marginTop: 12, gap: 10 },
  factRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  factLabel: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  factValue: { flex: 1, minWidth: 0 },
  factText: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  factBadge: { flexDirection: 'row' },
  total: {
    flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginTop: 18, paddingTop: 18,
    borderTopWidth: 1, borderTopColor: colors.border,
  },
  totalPay: { marginTop: 0, paddingTop: 0, borderTopWidth: 0 },
  totalText: { color: colors.textPrimary, fontSize: 18, lineHeight: 26, fontWeight: '600' },
  totalLabel: { flexShrink: 1 },
  totalValue: { fontVariant: ['tabular-nums'] },
  totalPayText: { fontSize: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 },
  actionButton: { flexGrow: 1, flexBasis: 160, height: 46, borderRadius: 8 },
  download: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1,
    borderColor: 'rgba(0, 91, 255, 0.55)', backgroundColor: 'transparent',
  },
  downloadText: { color: colors.primary, fontSize: 16, fontWeight: '500' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 9 },
  rowMain: { marginTop: 14 },
  rowDivided: { borderTopWidth: 1, borderTopColor: colors.border },
  rowName: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 6 },
  rowText: { color: colors.textPrimary, fontSize: 16, lineHeight: 24 },
  rowStrong: { fontWeight: '600' },
  rowMuted: { fontSize: 15 },
  rowPrice: { flexShrink: 0, textAlign: 'right', fontVariant: ['tabular-nums'] },
  subtitle: {
    marginTop: 14, paddingTop: 18, borderTopWidth: 1, borderTopColor: colors.border, color: colors.textPrimary, fontSize: 17,
    lineHeight: 24, fontWeight: '600',
  },
  muted: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  empty: { paddingTop: 8 },
  emptyLink: { color: colors.primary },
  records: { marginTop: 12, marginHorizontal: -12 },
  recordTitle: { color: colors.textPrimary, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  table: { marginTop: 12 },
  tableHead: { flexDirection: 'row' },
  th: { paddingRight: 12, paddingBottom: 10, color: colors.textMuted, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  tr: { flexDirection: 'row', alignItems: 'flex-start', borderTopWidth: 1, borderTopColor: colors.border },
  td: { paddingVertical: 12, paddingRight: 12 },
  tdText: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  tableSub: { marginTop: 2, color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  num: { paddingRight: 0, textAlign: 'right', fontVariant: ['tabular-nums'] },
  colProduct: { flex: 2.4, minWidth: 0 },
  colStatus: { flex: 1.4, minWidth: 0 },
  colTerm: { flex: 1.4, minWidth: 0 },
  colPrice: { flex: 1.2, minWidth: 0 },
  colInvoice: { flex: 2.4, minWidth: 0 },
  colPeriod: { flex: 1.8, minWidth: 0 },
  colPaid: { flex: 1.1, minWidth: 0 },
  colSum: { flex: 1, minWidth: 0 },
  colAction: { flex: 0.8, minWidth: 0 },
  actionCell: { alignItems: 'flex-end', paddingRight: 0 },
  pay: { gap: 14, paddingBottom: 8 },
  payGrid: { gap: 16 },
  payGridQr: { flexDirection: 'row', alignItems: 'flex-start', gap: 16 },
  payQr: { alignItems: 'center', gap: 6 },
  payQrImage: { width: 168, height: 168, padding: 6, borderRadius: 12, backgroundColor: '#FFFFFF' },
  payQrCaption: { maxWidth: 168, color: colors.textMuted, fontSize: 12, lineHeight: 16, textAlign: 'center' },
  payFacts: { flex: 1, minWidth: 0 },
  payNote: {
    paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.background,
    color: colors.textPrimary, fontSize: 14, lineHeight: 20,
  },
  copyLink: { color: colors.primary, fontSize: 13 },
  flushHint: { marginTop: 0 },
  payFooter: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  payGhost: { borderColor: 'transparent', backgroundColor: 'transparent' },
});
