// Port of PWA features/admin/pages/ai/AiUsagePage.tsx: «Использование и оплата».
import React, { useContext, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { colors, radius, spacing, useThemeColor } from '@/theme';
import { AI_USED_HIGH, aiDate, aiNumber, aiPercentText, aiUsedPercent } from '@/utils/eduAi';
import { useAiAppMutations, type AiPlan, type AiStatus } from '@/services/api/ai';
import { AiButton, AiLinkContext, aiStyles, Note } from './aiUi';

const BILLING_LINK = '?section=settings&view=billing';

function BackChevron() {
  const mapColor = useThemeColor();
  return <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={mapColor(colors.textMuted)} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
    <Path d="m15 5-7 7 7 7" />
  </Svg>;
}

/** <details>: a question that opens its answer. */
function Faq({ question, first, children }: { question: string; first?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <View style={[styles.faq, !first && styles.faqNext]}>
    <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.faqSummary}>
      <View style={open ? styles.markerOpen : styles.marker}><PwaIcon name="chevronRight" size={14} color={colors.textPrimary} /></View>
      <Text style={styles.faqQuestion}>{question}</Text>
    </FastPressable>
    {open ? <Text style={styles.faqAnswer}>{children}</Text> : null}
  </View>;
}

/** «Использование и оплата»: какая часть лимита израсходована, когда обновится лимит и как перейти на платное использование. */
export function AiUsagePage({ status, onBack }: { status: AiStatus; onBack: () => void }) {
  const t = useT();
  const push = useNotifications((state) => state.push);
  const openLink = useContext(AiLinkContext);
  const { subscribe } = useAiAppMutations();
  const trial = status.state === 'trial' || (status.state === 'payment_required' && !status.paidUntil);
  const used = aiUsedPercent(status);
  const invoice = status.pendingInvoice;
  const plans: NonNullable<AiStatus['plans']> = status.plans ?? [{ plan: 'basic', name: 'Базовый', price: status.price }];
  const planName = (plan: AiPlan | null | undefined) => t(plans.find((item) => item.plan === plan)?.name ?? 'Базовый');
  const active = status.state === 'active';

  function pay(plan: AiPlan) {
    subscribe.mutate(plan, {
      onSuccess: (data) => push({ message: `${t('Выставлен счёт №')} ${data.invoice.number}`, type: 'success', at: new Date().toISOString() }),
      onError: (error) => push({ message: apiError(error), type: 'error', at: new Date().toISOString() }),
    });
  }

  return <ScrollView style={styles.scroll} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <FastPressable accessibilityRole="button" onPress={onBack} style={styles.back} hitSlop={6}>
      <BackChevron />
      <Text style={styles.backText}>{t('Назад к EDU AI')}</Text>
    </FastPressable>

    <View style={styles.card}>
      <Text style={styles.cardTitle}>
        {t(status.free ? 'Использование' : trial ? 'Лимит пробного периода' : 'Лимит на месяц')}{active && !status.free && status.plan ? ` · ${t('план')} «${planName(status.plan)}»` : ''}
      </Text>
      <Text style={styles.count}>{t('Использовано')} <Text style={styles.bold}>{aiPercentText(used)}</Text></Text>
      <View style={styles.meter} accessibilityRole="progressbar" accessibilityLabel={t('Использовано лимита')}
        accessibilityValue={{ min: 0, max: 100, now: Math.floor(used) }}>
        <View style={[styles.meterFill, { width: `${used}%` }, used >= AI_USED_HIGH && styles.meterFull]} />
      </View>
      {(trial && status.trialEndsAt) || (status.state === 'active' && (status.paidUntil || status.resetsAt)) ? <Text style={aiStyles.muted}>
        {trial && status.trialEndsAt ? `${t('Пробный период — до')} ${aiDate(status.trialEndsAt)}. ` : ''}
        {status.state === 'active' && status.paidUntil ? `${t('Оплачено до')} ${aiDate(status.paidUntil)}. ` : ''}
        {status.state === 'active' && status.resetsAt ? `${t('Лимит обновится')} ${aiDate(status.resetsAt)}.` : ''}
      </Text> : null}
      {!status.allowed && status.reason ? <Note tone="warn" style={styles.stretch}>{status.reason}</Note> : null}
    </View>

    {!status.free && status.state !== 'blocked' && <View style={[styles.card, !active && styles.cardPay]}>
      <Text style={styles.cardTitle}>{t(active ? 'План EDU AI' : 'Выберите план')}</Text>
      {invoice && <Note style={[styles.stretch, styles.invoice]}>
        <Text style={styles.invoiceText}>
          {t('Счёт №')} {invoice.number} {t('за план')} «{planName(invoice.plan)}» {t('на')} <Text style={styles.bold}>{aiNumber(invoice.total)} {t('сом')}</Text>. {t('Оплатить до')} {aiDate(invoice.dueDate)}.
          {' '}{t('После оплаты менеджер отметит счёт, и лимит обновится.')}
        </Text>
        <AiButton title="Открыть счёт и реквизиты" onPress={() => openLink({ label: 'Открыть счёт и реквизиты', href: BILLING_LINK })} />
      </Note>}
      <View style={styles.plans}>
        {plans.map((item) => {
          const current = active && status.plan === item.plan;
          const billed = invoice?.plan === item.plan || (!invoice?.plan && !!invoice && item.plan === 'basic');
          const label = billed ? 'Счёт выставлен' : !active ? 'Получить счёт' : item.plan === 'pro' ? 'Перейти на «Про»' : 'Перейти со следующего периода';
          return <View key={item.plan} style={[styles.plan, current && styles.planCurrent]}>
            <View style={styles.planName}>
              <Text style={styles.planNameText}>{t(item.name)}</Text>
              {current ? <View style={styles.planBadge}><Text style={styles.planBadgeText}>{t('Ваш план')}</Text></View> : null}
            </View>
            <Text style={styles.planPriceLine}><Text style={styles.planPrice}>{aiNumber(item.price)} {t('сом')}</Text> {t('в месяц')}</Text>
            <Text style={aiStyles.muted}>{item.plan === 'basic' || !item.times ? t('Месячный лимит для обычной работы')
              : <><Text style={styles.bold}>×{aiNumber(item.times, 1)}</Text> {t('к лимиту «Базового»')}</>}</Text>
            {!current && status.canManage ? <View style={styles.planButton}>
              <AiButton variant={item.plan === 'pro' ? 'primary' : 'secondary'} disabled={subscribe.isPending || billed} onPress={() => pay(item.plan)}
                title={subscribe.isPending && subscribe.variables === item.plan ? 'Выставляем счёт…' : label} />
            </View> : null}
          </View>;
        })}
      </View>
      {active && status.plan === 'basic' ? <Text style={aiStyles.muted}>{t('«Про» начнёт действовать сразу после оплаты; оставшиеся дни «Базового» не переносятся.')}</Text> : null}
      {active && status.plan === 'pro' ? <Text style={aiStyles.muted}>{t('«Базовый» начнётся, когда закончится оплаченный период «Про».')}</Text> : null}
      {!status.canManage ? <Text style={aiStyles.muted}>{t('Выбрать план и получить счёт может владелец заведения.')}</Text> : null}
    </View>}

    <View style={styles.card}>
      <Text style={styles.cardTitle}>{t('Вопросы и ответы')}</Text>
      <Faq first question={t('Как считается лимит?')}>
        {t('Лимит — это объём работы помощника, он показан в процентах. Короткий вопрос расходует меньше; отчёт с расчётами, накладная по фото и режимы «Умный» и «Максимум» — больше. Голосовой ввод тоже расходует лимит.')}
      </Faq>
      <Faq question={t('Что будет, когда лимит закончится?')}>
        {t('Новые запросы станут недоступны до обновления лимита. История диалогов и всё, что уже сохранено в меню и на складе, останется.')}
      </Faq>
      {!status.free && <Faq question={t('Сколько это стоит и как оплатить?')}>
        {t('Пробный период')}: {status.trialDays} {t('дней')}, {t('один раз для заведения')}. {t('Дальше')} — {plans.map((item) => `«${t(item.name)}» ${aiNumber(item.price)} ${t('сом')} ${t('в месяц')}`).join(', ')}.{' '}
        {t('Владелец получает счёт на этой странице и оплачивает его по реквизитам в разделе «Оплата подписки».')}
      </Faq>}
      <Faq question={t('Может ли EDU AI что-то изменить без меня?')}>
        {t('Нет. Любое изменение меню, техкарты или склада сначала показывается как превью. Оно сохраняется только после кнопки «Подтвердить» и только в пределах ваших прав. Накладная сохраняется черновиком поставки — проводите её вы.')}
      </Faq>
      <Faq question={t('Какие данные передаются для обработки?')}>
        {t('Только то, что нужно для ответа: ваш запрос или запись голоса, данные заведения по вашему вопросу, найденные названия карточек и, для сложных накладных, изображения нечитаемых страниц. Диалоги хранятся в EDU POS и видны только вам.')}
      </Faq>
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  page: { width: '100%', maxWidth: 720 + spacing.lg * 2, alignSelf: 'center', gap: 14, padding: spacing.lg, paddingBottom: spacing.xxl },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginBottom: -4 },
  backText: { fontSize: 14, lineHeight: 20, color: colors.textMuted },
  card: { alignItems: 'flex-start', gap: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.card,
    paddingHorizontal: 20, paddingVertical: 18 },
  cardPay: { borderColor: 'rgba(0, 91, 255, 0.4)' },
  cardTitle: { fontSize: 17, lineHeight: 24, fontWeight: '600', color: colors.textPrimary },
  count: { fontSize: 15, lineHeight: 21, color: colors.textPrimary },
  bold: { fontWeight: '700' },
  meter: { width: '100%', height: 8, borderRadius: radius.pill, backgroundColor: colors.background, overflow: 'hidden' },
  meterFill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.primary },
  meterFull: { backgroundColor: colors.warning },
  stretch: { alignSelf: 'stretch' },
  invoice: { alignItems: 'flex-start', gap: spacing.sm },
  invoiceText: { fontSize: 13, lineHeight: 19, color: colors.textSecondary },
  plans: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  plan: { flexGrow: 1, flexBasis: 220, alignItems: 'flex-start', gap: 4, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    paddingHorizontal: spacing.lg, paddingVertical: 14 },
  planCurrent: { borderColor: 'rgba(0, 91, 255, 0.5)' },
  planName: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  planNameText: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.textPrimary },
  planBadge: { borderRadius: radius.pill, backgroundColor: 'rgba(0, 91, 255, 0.12)', paddingHorizontal: 8, paddingVertical: 1 },
  planBadgeText: { fontSize: 12, lineHeight: 18, fontWeight: '600', color: colors.primary },
  planPriceLine: { fontSize: 14, lineHeight: 28, color: colors.textPrimary },
  planPrice: { fontSize: 20, lineHeight: 28, fontWeight: '600' },
  planButton: { marginTop: spacing.sm },
  faq: { width: '100%' },
  faqNext: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 },
  faqSummary: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 2 },
  marker: {},
  markerOpen: { transform: [{ rotate: '90deg' }] },
  faqQuestion: { flex: 1, fontSize: 14, lineHeight: 21, fontWeight: '500', color: colors.textPrimary },
  faqAnswer: { paddingVertical: 6, paddingLeft: 16, fontSize: 14, lineHeight: 21, color: colors.textSecondary },
});
