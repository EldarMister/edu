// Port of PWA features/platform/PlatformAiPage.tsx: the «EDU AI» tab of the platform panel.
import { RefreshControl, ScrollView, View } from '@/components/themed';
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { FormCheckbox } from '@/components/FormCheckbox';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { fill } from '@/features/settings/billing/billing-format';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { RecordCard, RecordMetric, useRecordCards } from '@/screens/admin/RecordCards';
import { usePlatformAi, usePlatformAiActions, type AiOverview } from '@/services/api/platform';
import { colors, fontSize, radius, spacing } from '@/theme';
import { aiForm, aiNumbers, aiTariffBody, type AiForm, type AiPlanNumbers, type AiPriceForm } from './ai-tariff';
import { ErrorBox, FormField, PageCard, PageSpinner, PlatformInput, decimalText, digitsText, notify, platformStyles, usePullRefresh } from './ui';

const PURPOSE: Record<string, string> = { chat: 'чат', invoice_structure: 'сопоставление строк накладной', invoice_fallback: 'повторное чтение накладной' };
const PRICE_FIELDS: { key: keyof AiPriceForm; head: string; label: string }[] = [
  { key: 'input', head: 'Ввод, $ за 1 млн токенов', label: 'Ввод' },
  { key: 'cachedInput', head: 'Ввод из кеша, $', label: 'Ввод из кеша' },
  { key: 'cacheWrite', head: 'Запись в кеш, $', label: 'Запись в кеш' },
  { key: 'output', head: 'Вывод, $', label: 'Вывод' },
];

const usd = (value: number, digits = 4) => `$${value.toLocaleString('ru-RU', { maximumFractionDigits: digits })}`;
const som = (value: number) => `${value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} с`;
const count = (value: number) => value.toLocaleString('ru-RU');
const when = (value: string | null | undefined) => value
  ? new Date(value).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : null;

/**
 * Вкладка «EDU AI»: из чего складывается цена приложения. Цена = расход на модели OpenAI за месяц ÷ (1 − маржа).
 * Предел расходов на кафе считается от цены, поэтому даже кафе с самыми тяжёлыми запросами не уводит платформу в минус.
 */
export function PlatformAiPage() {
  const overview = usePlatformAi();
  const pull = usePullRefresh();
  return <ScrollView contentContainerStyle={platformStyles.content} keyboardShouldPersistTaps="handled"
    refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={() => pull.run(() => overview.refetch())} />}>
    {overview.data ? <>
      {overview.data.models.keyConfigured === false ? <Notice danger
        text="На сервере не задан ключ OpenAI (переменная OPENAI_API_KEY), поэтому кафе EDU AI не видят, даже если приложение доступно в каталоге." /> : null}
      <TariffCard data={overview.data} />
      <UsageCard data={overview.data} />
    </> : overview.isError ? <ErrorBox error={overview.error} /> : <PageSpinner />}
  </ScrollView>;
}

function TariffCard({ data }: { data: AiOverview }) {
  const t = useT();
  const { save, refresh } = usePlatformAiActions();
  const { width } = useWindowDimensions();
  const [form, setForm] = React.useState<AiForm>(() => aiForm(data));
  // As the PWA: a fresh answer of the server (saved, rates refreshed) replaces what is in the fields.
  React.useEffect(() => { setForm(aiForm(data)); }, [data]);
  const set = (change: Partial<AiForm>) => setForm((current) => ({ ...current, ...change }));
  const setPrice = (model: string, field: keyof AiPriceForm, value: string) => setForm((current) => (
    { ...current, prices: { ...current.prices, [model]: { ...current.prices[model], [field]: decimalText(value) } } }));
  const { valid, margin, cost, trialCapUsd, base, pro } = aiNumbers(form, data.product.price);
  const average = data.last30Days.averageActionCostUsd;
  const wide = width >= 768;
  const half = wide ? styles.half : styles.full;
  const rates = data.rates;
  const notYet = t('ещё не обновлялись');

  const submit = () => save.mutate(aiTariffBody(form), {
    onSuccess: () => notify('Тариф EDU AI сохранён', 'success'),
    onError: (error) => notify(apiError(error), 'error'),
  });
  const refreshRates = () => refresh.mutate(undefined, {
    onSuccess: (next) => next.rates?.errors.length ? notify(next.rates.errors[0], 'error') : notify('Курс и цены моделей обновлены', 'success'),
    onError: (error) => notify(apiError(error), 'error'),
  });

  return <PageCard title="Тариф EDU AI" intro={fill(t('Цена приложения считается от расхода на модели OpenAI: расход за месяц ÷ (1 − маржа). Базовая модель (чат, сопоставление) — {main}, для сложного (перечитывание накладных по картинке) — {fallback}.'),
    { main: data.models.main, fallback: data.models.invoiceFallback })}>
    <View style={styles.rates}>
      <View style={[styles.ratesHead, wide && { flexDirection: 'row', alignItems: 'flex-start' }]}>
        <FormCheckbox alignTop checked={form.autoRates} accessibilityLabel="Обновлять цены моделей и курс автоматически" style={wide ? platformStyles.flex : undefined}
          onChange={(autoRates) => set({ autoRates })}>
          <Text style={styles.checkTitle} translate>Обновлять цены моделей и курс автоматически</Text>
          <Text style={styles.small} translate>{'Каждые 6 часов: курс — Нацбанк КР, цены моделей OpenAI — открытый справочник LiteLLM. Без галочки значения вводятся вручную.'}</Text>
        </FormCheckbox>
        <Button size="md" variant="secondary" title={refresh.isPending ? 'Обновляем…' : 'Обновить сейчас'} style={{ alignSelf: 'flex-start' }}
          disabled={refresh.isPending} onPress={refreshRates} />
      </View>
      <Text style={[styles.small, { marginTop: spacing.sm }]}>
        {t('Курс')}: {when(rates?.rateAt) ?? notYet}{rates?.rateDate ? ` (${fill(t('курс Нацбанка на {date}'), { date: rates.rateDate })})` : ''} · {t('цены моделей')}: {when(rates?.pricesAt) ?? notYet}
      </Text>
      {rates?.errors.map((message) => <View key={message} style={styles.rateError}><Text style={[styles.small, { color: colors.textPrimary }]}>{message}</Text></View>)}
    </View>

    <View style={{ gap: spacing.sm }}>
      {wide ? <View style={styles.modelHead}>
        <Text style={[styles.headText, styles.modelName]} translate>Модель</Text>
        {PRICE_FIELDS.map((field) => <Text key={field.key} style={[styles.headText, styles.modelCell]} translate>{field.head}</Text>)}
      </View> : null}
      {Object.entries(form.prices).map(([model, value]) => {
        const inputs = PRICE_FIELDS.map((field) => {
          const input = <PlatformInput compact keyboardType="decimal-pad" editable={!form.autoRates} accessibilityLabel={`${model}: ${t(field.label)}, $`}
            value={value[field.key]} onChangeText={(next) => setPrice(model, field.key, next)} />;
          return wide ? <View key={field.key} style={styles.modelCell}>{input}</View>
            : <FormField key={field.key} label={`${t(field.label)}, $`} style={styles.half}>{input}</FormField>;
        });
        return <View key={model} style={[styles.model, wide && styles.modelRow]}>
          <Text style={[styles.modelTitle, wide && styles.modelName]} numberOfLines={1}>{model}</Text>
          {wide ? inputs : <View style={styles.grid}>{inputs}</View>}
        </View>;
      })}
      <Text style={styles.small} translate>
        {'Сверяйте с прайсом OpenAI: по этим ценам считается стоимость каждого вызова модели. Неизвестная модель считается по самой дорогой строке.'}
      </Text>
    </View>

    <View style={[styles.grid, { marginTop: 20 }]}>
      <FormField label="Курс, сом за 1 $" style={half}
        hint={form.autoRates ? 'Официальный курс Нацбанка КР, обновляется сам.' : 'С запасом на колебания: расход считается в долларах, цена — в сомах.'}>
        <PlatformInput compact keyboardType="decimal-pad" editable={!form.autoRates} value={form.usdRate} onChangeText={(value) => set({ usdRate: decimalText(value) })} />
      </FormField>
      <FormField label="Маржа, %" hint="Доля цены, которая остаётся платформе после оплаты OpenAI." style={half}>
        <PlatformInput compact keyboardType="number-pad" value={form.marginPercent} onChangeText={(value) => set({ marginPercent: digitsText(value, 2) })} />
      </FormField>
      <FormField label="Действий в месяц на «Базовом»" hint="Лимит плана «Базовый». Действие — один ответ помощника." style={half}>
        <PlatformInput compact keyboardType="number-pad" value={form.actionsPerMonth} onChangeText={(value) => set({ actionsPerMonth: digitsText(value, 6) })} />
      </FormField>
      <FormField label="Действий в месяц на «Про»" hint="Больше действий — дороже: цена «Про» считается по той же формуле." style={half}>
        <PlatformInput compact keyboardType="number-pad" value={form.proActions} onChangeText={(value) => set({ proActions: digitsText(value, 6) })} />
      </FormField>
      {!form.autoPrice ? <FormField label="Цена «Про» в месяц, сом" hint={fill(t('По расчёту — {price}.'), { price: som(pro.recommended) })} style={half}>
        <PlatformInput compact keyboardType="decimal-pad" value={form.proPrice} onChangeText={(value) => set({ proPrice: decimalText(value) })} />
      </FormField> : null}
      <FormField label="Действий в пробном периоде" style={half}
        hint={fill(t('Пробный период — {days} дней, один раз на заведение (срок меняется на вкладке «Оплата»).'), { days: String(data.product.trialDays) })}>
        <PlatformInput compact keyboardType="number-pad" value={form.trialActions} onChangeText={(value) => set({ trialActions: digitsText(value, 6) })} />
      </FormField>
      <FormField label="Расчётный расход на действие, $" style={half}
        hint={average != null ? fill(t('Фактически за 30 дней: {cost} на действие.'), { cost: usd(average) })
          : 'С запасом на накладные, которые читает резервная модель. Фактический расход появится ниже.'}>
        <PlatformInput compact keyboardType="decimal-pad" value={form.actionCostUsd} onChangeText={(value) => set({ actionCostUsd: decimalText(value) })} />
      </FormField>
      <FormCheckbox alignTop checked={form.autoPrice} accessibilityLabel="Ставить цену в каталоге по расчёту" style={{ ...half, ...(wide ? { paddingTop: spacing.xl } : null) }}
        onChange={(autoPrice) => set({ autoPrice })}>
        <Text style={styles.checkTitle} translate>Ставить цену в каталоге по расчёту</Text>
        <Text style={styles.small} translate>Без галочки цена EDU AI меняется вручную на вкладке «Оплата».</Text>
      </FormCheckbox>
    </View>

    <PlanFacts name="«Базовый»" numbers={base} valid={valid} margin={margin} style={{ marginTop: 20 }}
      priceLabel={form.autoPrice ? 'Цена для кафе в месяц' : 'Цена в каталоге (вручную)'} />
    <PlanFacts name="«Про»" numbers={pro} valid={valid} margin={margin} style={{ marginTop: spacing.lg }}
      priceLabel={form.autoPrice ? 'Цена для кафе в месяц' : 'Цена вручную'} />
    {valid && !form.autoPrice && base.price < base.recommended ? <Notice danger style={{ marginTop: spacing.md }}
      text={fill(t('Цена в каталоге ниже расчётной ({price}). В минус платформа не уйдёт — предел расходов считается от цены, — но кафе упрётся в него раньше, чем израсходует {actions} действий.'),
        { price: som(base.recommended), actions: String(base.actions) })} /> : null}
    {average != null && average > cost ? <Notice style={{ marginTop: spacing.md }}
      text={fill(t('Фактический расход на действие ({actual}) выше расчётного ({planned}). Поднимите расчётный расход, иначе кафе будут упираться в предел расходов раньше лимита действий.'),
        { actual: usd(average), planned: usd(cost) })} /> : null}
    <Text style={[styles.small, { marginTop: spacing.md }]}>
      {fill(t('Когда кафе израсходует лимит действий или предел расходов, новые запросы блокируются до следующего периода — убытка не возникает ни при каком наборе запросов. В пробном периоде предел расходов — {cap}.'),
        { cap: usd(trialCapUsd, 2) })}
    </Text>
    <Button size="md" title={save.isPending ? 'Сохраняем…' : 'Сохранить тариф'} style={{ alignSelf: 'flex-end', marginTop: spacing.lg }}
      disabled={!valid || save.isPending} onPress={submit} />
  </PageCard>;
}

function Notice({ text, danger = false, style }: { text: string; danger?: boolean; style?: { marginTop: number } }) {
  return <View style={[styles.notice, danger && styles.noticeDanger, style]}>
    <Text style={[styles.noticeText, danger && { color: colors.danger }]} translate>{text}</Text>
  </View>;
}

function PlanFacts({ name, numbers, valid, margin, priceLabel, style }: {
  name: string; numbers: AiPlanNumbers; valid: boolean; margin: number; priceLabel: string; style: { marginTop: number };
}) {
  const t = useT();
  return <View style={style}>
    <Text style={styles.planTitle}>{name} · {fill(t('{count} действий'), { count: numbers.actions ? String(numbers.actions) : '—' })}</Text>
    <View style={[styles.facts, { marginTop: spacing.sm }]}>
      <Fact label="Расход на OpenAI за месяц" value={valid ? `${usd(numbers.costUsd, 2)} · ${som(numbers.costSom)}` : '—'} />
      <Fact label={priceLabel} value={valid ? som(numbers.price) : '—'} tone={valid && numbers.price < numbers.recommended ? 'bad' : undefined} />
      <Fact label="Остаётся платформе, не меньше" value={valid && numbers.price > 0 ? `${som(numbers.keeps)} · ${margin}%` : '—'} tone="ok" />
      <Fact label="Предел расходов на кафе в месяц" value={valid ? usd(numbers.capUsd, 2) : '—'} />
    </View>
  </View>;
}

function Fact({ label, value, tone }: { label: string; value: string; tone?: 'ok' | 'bad' }) {
  return <View style={styles.fact}>
    <Text style={styles.small} translate>{label}</Text>
    <Text style={[styles.factValue, tone === 'bad' ? { color: colors.danger } : tone === 'ok' ? { color: colors.success } : null]}>{value}</Text>
  </View>;
}

type Column = { label: string; flex: number; right?: boolean };
/** A PWA table; on a phone its rows are blocks with labelled values, as the other long tables of the app. */
function UsageTable({ columns, rows }: { columns: Column[]; rows: { key: string; cells: string[] }[] }) {
  if (useRecordCards()) return <View style={{ marginTop: spacing.lg }}>
    {rows.map((row, index) => <RecordCard key={row.key} title={row.cells[0]} first={index === 0}>
      {row.cells.slice(1).map((value, cell) => <RecordMetric key={columns[cell + 1].label} label={columns[cell + 1].label} value={value} />)}
    </RecordCard>)}
  </View>;
  const cell = (column: Column) => ({ flex: column.flex, minWidth: 0, textAlign: column.right ? 'right' as const : 'left' as const });
  return <View style={{ marginTop: spacing.lg }}>
    <View style={styles.tableRow}>{columns.map((column) => <Text key={column.label} style={[styles.headText, cell(column)]} translate>{column.label}</Text>)}</View>
    {rows.map((row) => <View key={row.key} style={[styles.tableRow, styles.tableLine]}>
      {row.cells.map((value, index) => <Text key={columns[index].label} style={[styles.cell, index === 0 && styles.cellStrong, cell(columns[index])]}>{value}</Text>)}
    </View>)}
  </View>;
}

const MODEL_COLUMNS: Column[] = [
  { label: 'Модель', flex: 1.5 }, { label: 'Для чего', flex: 1.6 }, { label: 'Вызовов', flex: 0.8, right: true },
  { label: 'Токены: ввод', flex: 1, right: true }, { label: 'из кеша', flex: 1, right: true }, { label: 'вывод', flex: 0.9, right: true },
  { label: 'Стоимость', flex: 1, right: true },
];
const CAFE_COLUMNS: Column[] = [
  { label: 'Кафе', flex: 1.8 }, { label: 'Действий', flex: 0.9, right: true }, { label: 'Вызовов моделей', flex: 1.2, right: true },
  { label: 'Расход, $', flex: 1, right: true }, { label: 'Расход, сом', flex: 1, right: true },
];

function UsageCard({ data }: { data: AiOverview }) {
  const t = useT();
  const usage = data.last30Days;
  const average = usage.averageActionCostUsd;
  return <PageCard title="Расход за 30 дней" intro="Каждый вызов модели записывается с числом токенов и стоимостью по ценам из тарифа.">
    <View style={styles.facts}>
      <Fact label="Действий" value={count(usage.actions)} />
      <Fact label="Расход на OpenAI" value={`${usd(usage.costUsd)} · ${som(usage.costUsd * data.tariff.usdRate)}`} />
      <Fact label="В среднем на действие" value={average != null ? usd(average) : '—'} tone={average != null && average > data.tariff.actionCostUsd ? 'bad' : undefined} />
    </View>
    {usage.models.length > 0 ? <UsageTable columns={MODEL_COLUMNS} rows={usage.models.map((row) => ({
      key: `${row.model}|${row.purpose}`,
      cells: [row.model, t(PURPOSE[row.purpose] ?? row.purpose), count(row.calls), count(row.inputTokens), count(row.cachedInputTokens), count(row.outputTokens), usd(row.costUsd)],
    }))} /> : <Text style={styles.empty} translate>Запросов к моделям за 30 дней не было.</Text>}
    {usage.cafes.length > 0 ? <UsageTable columns={CAFE_COLUMNS} rows={usage.cafes.map((row) => ({
      key: row.cafeId, cells: [row.name, String(row.actions), String(row.modelCalls), usd(row.costUsd), som(row.costSom)],
    }))} /> : null}
  </PageCard>;
}

const styles = StyleSheet.create({
  small: { fontSize: 12, lineHeight: 20, color: colors.textMuted },
  rates: { marginBottom: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: spacing.md },
  ratesHead: { gap: spacing.md },
  rateError: { marginTop: spacing.sm, borderRadius: radius.sm, borderWidth: 1, borderColor: 'rgba(245,158,11,0.4)', backgroundColor: 'rgba(245,158,11,0.1)', paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  checkTitle: { fontSize: fontSize.sm, color: colors.textSecondary },
  modelHead: { flexDirection: 'row', gap: spacing.md, paddingHorizontal: 4 },
  headText: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
  model: { gap: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: 10 },
  modelRow: { flexDirection: 'row', alignItems: 'center' },
  modelName: { flex: 1.4, minWidth: 0 },
  modelCell: { flex: 1, minWidth: 0 },
  modelTitle: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: spacing.md },
  half: { width: '48.5%' },
  full: { width: '100%' },
  planTitle: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  fact: { flexGrow: 1, flexBasis: 200, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: 10 },
  factValue: { marginTop: 2, fontSize: 17, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  notice: { borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(245,158,11,0.4)', backgroundColor: 'rgba(245,158,11,0.1)', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  noticeDanger: { borderColor: 'rgba(239,68,68,0.2)', backgroundColor: 'rgba(239,68,68,0.05)' },
  noticeText: { fontSize: fontSize.sm, lineHeight: 22, color: colors.textPrimary },
  tableRow: { flexDirection: 'row', gap: spacing.md, paddingVertical: spacing.sm },
  tableLine: { borderTopWidth: 1, borderTopColor: colors.border },
  cell: { fontSize: fontSize.sm, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  cellStrong: { fontWeight: '500', color: colors.textPrimary },
  empty: { marginTop: spacing.lg, fontSize: fontSize.sm, color: colors.textMuted },
});
