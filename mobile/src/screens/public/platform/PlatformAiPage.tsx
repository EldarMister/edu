// Port of PWA features/platform/PlatformAiPage.tsx: the «EDU AI» tab of the platform panel.
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { RefreshControl, ScrollView, View } from '@/components/themed';
import { FormCheckbox } from '@/components/FormCheckbox';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { fill } from '@/features/settings/billing/billing-format';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { isLegacyAi, usePlatformAi, usePlatformAiActions, type AiCafeRow, type AiOverview, type AiWorkKind } from '@/services/api/platform';
import { colors, fontSize, radius, spacing } from '@/theme';
import { AI_USED_HIGH } from '@/utils/eduAi';
import {
  capacityOf, sharePercent, shownModels, switchPriceMode, tariffBody, tariffForm, tariffNumbers, type AiPlanView, type AiPriceForm, type AiTariffForm,
} from './ai-tariff';
import { Fact, Notice, UsageTable, aiPlatformStyles, count, som, when, type Cell, type Column } from './aiParts';
import { PlatformAiLegacy } from './PlatformAiLegacy';
import { ErrorBox, FormField, PageCard, PageSpinner, PlatformInput, RadioRow, decimalText, digitsText, notify, platformStyles, usePullRefresh } from './ui';

const PURPOSE: Record<string, string> = {
  chat: 'ответы в чате', route: 'выбор режима', voice: 'голос', invoice_structure: 'сопоставление строк накладной', invoice_fallback: 'повторное чтение накладной',
  menu_read: 'чтение меню',
};
const KIND: Record<AiWorkKind, { one: string; many: string }> = {
  fast: { one: 'Быстрый ответ', many: 'Быстрых ответов' },
  smart: { one: 'Умный ответ', many: 'Умных ответов' },
  deep: { one: 'Ответ «Максимум»', many: 'Ответов «Максимум»' },
  invoice: { one: 'Накладная или меню по фото', many: 'Накладных и меню по фото' },
};
const STATE: Record<AiCafeRow['state'], string> = {
  not_connected: 'отключено', trial: 'пробный период', active: 'оплачено', payment_required: 'ждёт оплаты', blocked: 'заблокировано',
};
const PLAN = { basic: '«Базовый»', pro: '«Про»' };
const PRICE_FIELDS: { key: keyof AiPriceForm; label: string }[] = [
  { key: 'input', label: 'Ввод' }, { key: 'cachedInput', label: 'Ввод из кеша' }, { key: 'cacheWrite', label: 'Запись в кеш' }, { key: 'output', label: 'Вывод' },
];

const usd = (value: number, digits = 4) => `$${value.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: digits })}`;
const percent = (value: number) => `${value.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`;

/** A sentence with values in it; those named in `bold` stand out as the PWA's <b>. */
function Filled({ text, values, bold }: { text: string; values: Record<string, string>; bold: string[] }) {
  const t = useT();
  return <>{t(text).split(/(\{\w+\})/).map((part, index) => {
    const name = part.startsWith('{') ? part.slice(1, -1) : '';
    if (!name) return part;
    return bold.includes(name) ? <Text key={index} style={styles.bold}>{values[name]}</Text> : values[name];
  })}</>;
}

/**
 * Вкладка «EDU AI». Лимит кафе — сумма, которую можно потратить на модели OpenAI за месяц; кафе видит её в процентах.
 * Цена = лимит в сомах ÷ (1 − маржа), поэтому платформа получает свою долю при любых запросах.
 */
export function PlatformAiPage() {
  const overview = usePlatformAi();
  const pull = usePullRefresh();
  const data = overview.data;
  return <ScrollView contentContainerStyle={platformStyles.content} keyboardShouldPersistTaps="handled"
    refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={() => pull.run(() => overview.refetch())} />}>
    {!data ? overview.isError ? <ErrorBox error={overview.error} /> : <PageSpinner />
      // Сервер прежней версии считает действия, а не расход: для него остаётся прежняя форма.
      : isLegacyAi(data) ? <PlatformAiLegacy data={data} /> : <Tariffs data={data} />}
  </ScrollView>;
}

function Tariffs({ data }: { data: AiOverview }) {
  const { save, refresh } = usePlatformAiActions();
  // Правки хранятся отдельно от данных сервера: фоновое обновление расходов не стирает то, что ещё не сохранено.
  const [edits, setEdits] = React.useState<Partial<AiTariffForm>>({});
  const saved = tariffForm(data);
  const form: AiTariffForm = { ...saved, ...edits };
  const set = (change: Partial<AiTariffForm>) => setEdits((current) => ({ ...current, ...change }));
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const numbers = tariffNumbers(form);

  const submit = () => save.mutate(tariffBody(form, numbers), {
    onSuccess: () => { setEdits({}); notify('Тариф EDU AI сохранён', 'success'); },
    onError: (error) => notify(apiError(error), 'error'),
  });
  const refreshRates = () => refresh.mutate(undefined, {
    onSuccess: ({ rates }) => rates?.errors.length ? notify(rates.errors[0], 'error') : notify('Курс и цены моделей обновлены', 'success'),
    onError: (error) => notify(apiError(error), 'error'),
  });
  const saveBar = <View style={styles.saveBar}>
    {dirty && !save.isPending ? <Button size="md" variant="secondary" title="Отменить" onPress={() => setEdits({})} /> : null}
    <Button size="md" title={save.isPending ? 'Сохраняем…' : 'Сохранить тариф'} disabled={!numbers.valid || !dirty || save.isPending} onPress={submit} />
  </View>;

  return <>
    {!data.models.keyConfigured ? <Notice danger
      text="На сервере не задан ключ OpenAI (переменная OPENAI_API_KEY), поэтому кафе EDU AI не видят, даже если приложение доступно в каталоге." /> : null}
    <PlansCard data={data} form={form} numbers={numbers} set={set} saveBar={saveBar} />
    <AnswerCostCard data={data} />
    <CafesCard data={data} />
    <PricesCard data={data} form={form} set={set} saveBar={saveBar} refreshing={refresh.isPending} onRefresh={refreshRates} />
  </>;
}

type FormProps = { data: AiOverview; form: AiTariffForm; set: (change: Partial<AiTariffForm>) => void; saveBar: React.ReactNode };

function Row({ label, value, note, strong, tone }: { label: string; value: string; note?: string; strong?: boolean; tone?: 'ok' | 'bad' }) {
  return <View style={styles.row}>
    <Text style={styles.rowLabel} translate>{label}</Text>
    <Text style={[styles.rowValue, strong && styles.rowStrong, tone === 'ok' ? { color: colors.success } : tone === 'bad' ? { color: colors.danger } : null]} numberOfLines={1}>
      {value}{note ? <Text style={styles.rowNote}>{`  ${note}`}</Text> : null}
    </Text>
  </View>;
}

function PlansCard({ data, form, numbers, set, saveBar }: FormProps & { numbers: ReturnType<typeof tariffNumbers> }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const { basic, pro, margin, somPerUsd, ratesOk, trial, budget } = numbers;
  const month = data.last30Days;
  const third = width >= 768 ? styles.third : styles.full;

  /** На сколько работы хватит лимита — по настоящей стоимости ответов или по оценке. */
  const capacity = (cap: number) => <View style={styles.capacity}>
    <Text style={styles.capacityTitle} translate>Лимита хватит примерно на что-то одно:</Text>
    <View style={{ marginTop: 4 }}>
      {month.kinds.map((kind) => {
        const fits = capacityOf(cap, kind.usd);
        return <Row key={kind.kind} label={KIND[kind.kind].many} value={count(fits.times)} note={fill(t('по {share}'), { share: percent(fits.percent) })} />;
      })}
      <Row label="Минут голоса" value={count(capacityOf(cap, month.voice.minuteUsd).times)} />
    </View>
    {month.averageAnswerUsd != null && month.answers >= month.sample ? <Text style={[aiPlatformStyles.small, { marginTop: 4 }]}>
      <Filled text="Если спрашивать так, как кафе спрашивали последние 30 дней, — на {count} ответов." bold={['count']}
        values={{ count: count(capacityOf(cap, month.averageAnswerUsd).times) }} />
    </Text> : null}
  </View>;

  const planCard = (title: string, view: AiPlanView, limit: 'budget' | 'proBudget', price: 'price' | 'proPrice') => {
    const field = form.autoPrice ? limit : price;
    return <View style={[styles.plan, width >= 1024 && styles.planColumn]}>
      <Text style={styles.planTitle} accessibilityRole="header" translate>{title}</Text>
      <FormField label={form.autoPrice ? 'Лимит на месяц, $' : 'Цена на месяц, сом'} style={styles.planField}>
        <PlatformInput key={field} compact keyboardType="decimal-pad" accessibilityLabel={`${t(title)}: ${t(form.autoPrice ? 'Лимит на месяц, $' : 'Цена на месяц, сом')}`}
          value={form[field]} onChangeText={(value) => set({ [field]: decimalText(value) })} />
      </FormField>
      {view.ok ? <>
        <View style={styles.rows}>
          <Row strong label={form.autoPrice ? 'Цена для кафе' : 'Лимит на OpenAI'} value={form.autoPrice ? som(view.price) : usd(view.cap)} />
          <Row label="Весь лимит обойдётся в" value={som(view.cost)} />
          <Row label="Останется платформе, не меньше" tone={view.profit > 0 ? 'ok' : 'bad'}
            value={view.price > 0 ? `${som(view.profit)} · ${percent(sharePercent(view.profit, view.price))}` : som(view.profit)} />
        </View>
        {capacity(view.cap)}
      </> : <Text style={[aiPlatformStyles.empty, styles.rows]} translate>Проверьте числа — расчёт появится здесь.</Text>}
    </View>;
  };

  return <PageCard title="Тарифы EDU AI"
    intro="Лимит кафе — это сумма, которую можно потратить на OpenAI. Каждый ответ списывает ровно столько, сколько он стоил, а кафе видит, сколько процентов лимита израсходовано. Когда лимит заканчивается, новые запросы ждут следующего периода, поэтому в минус платформа не уходит.">
    <View style={{ gap: spacing.sm }} accessibilityRole="radiogroup" accessibilityLabel={t('Как задаются цены')}>
      <RadioRow plain checked={form.autoPrice} title="Считать цену от лимита" text="Вы задаёте лимит в долларах. Цена обновляется вместе с курсом."
        onPress={() => { if (!form.autoPrice) set(switchPriceMode(form, numbers, true)); }} />
      <RadioRow plain checked={!form.autoPrice} title="Задать цены вручную" text="Вы задаёте цену. Лимит считается так, чтобы ваша маржа сохранилась."
        onPress={() => { if (form.autoPrice) set(switchPriceMode(form, numbers, false)); }} />
    </View>

    <View style={styles.fields}>
      <FormField label="Маржа, %" hint="Доля цены, которая остаётся платформе после оплаты OpenAI." style={third}>
        <PlatformInput compact keyboardType="number-pad" value={form.margin} onChangeText={(value) => set({ margin: digitsText(value, 2) })} />
      </FormField>
      <FormField label="Курс, сом за 1 $" style={third}
        hint={form.autoRates ? 'Официальный курс Нацбанка, обновляется сам.' : 'Вводится вручную: автообновление выключено.'}>
        <PlatformInput compact keyboardType="decimal-pad" editable={!form.autoRates} value={form.usdRate} onChangeText={(value) => set({ usdRate: decimalText(value) })} />
      </FormField>
      <FormField label="Надбавка к курсу, %" style={third}
        hint="Банк, комиссия и налог при оплате OpenAI. Например, за $10 банк списал 900 с при курсе 87,45 — надбавка 2,9%.">
        <PlatformInput compact keyboardType="decimal-pad" value={form.fee} onChangeText={(value) => set({ fee: decimalText(value) })} />
      </FormField>
    </View>

    {ratesOk && basic.ok && basic.price > 0 ? <View style={styles.formula}><Text style={styles.formulaText}>
      {form.autoPrice
        ? <Filled text="«Базовый»: {limit} × {rate} за доллар = {total}. Делим на {share} и округляем вверх до 10 сом — {price}." bold={['price']}
          values={{ limit: usd(budget), rate: som(somPerUsd), total: som(budget * somPerUsd), share: percent(100 - margin), price: som(basic.price) }} />
        : <Filled text="«Базовый»: {price} − маржа {margin} = {rest}. Делим на {rate} за доллар — лимит {limit}." bold={['limit']}
          values={{ price: som(basic.price), margin: percent(margin), rest: som(basic.price * (1 - margin / 100)), rate: som(somPerUsd), limit: usd(basic.cap) }} />}
    </Text></View> : null}

    <View style={[styles.plans, width >= 1024 && styles.plansRow]}>
      {planCard('Базовый', basic, 'budget', 'price')}
      {planCard('Про', pro, 'proBudget', 'proPrice')}
      <View style={[styles.plan, width >= 1024 && styles.planColumn]}>
        <Text style={styles.planTitle} accessibilityRole="header" translate>Пробный период</Text>
        <FormField label={fill(t('Лимит на {days} дней, $'), { days: String(data.product.trialDays) })} style={styles.planField}>
          <PlatformInput compact keyboardType="decimal-pad" value={form.trial} onChangeText={(value) => set({ trial: decimalText(value) })} />
        </FormField>
        {ratesOk && trial >= 0 ? <>
          <View style={styles.rows}>
            <Row strong label="Цена для кафе" value={t('Бесплатно')} />
            <Row label="Обойдётся платформе, не больше" value={som(trial * somPerUsd)} />
          </View>
          <Text style={[aiPlatformStyles.small, { marginTop: 6 }]} translate>Один раз на заведение. Число дней меняется на вкладке «Оплата».</Text>
          {trial > 0 ? capacity(trial) : null}
        </> : null}
      </View>
    </View>

    {basic.ok && pro.ok && pro.cap <= basic.cap ? <Notice style={{ marginTop: spacing.md }} text="Лимит «Про» не больше, чем у «Базового»: переходить на него незачем." /> : null}
    {saveBar}
  </PageCard>;
}

const COST_COLUMNS: Column[] = [
  { label: 'Что делал помощник', flex: 1.8 }, { label: 'Сколько раз', flex: 0.9, right: true }, { label: 'В среднем', flex: 1, right: true },
  { label: '9 из 10 не дороже', flex: 1.1, right: true }, { label: 'В расчёте', flex: 1.1, right: true }, { label: 'Всего за 30 дней', flex: 1.1, right: true },
  { label: 'Доля', flex: 0.7, right: true },
];

function AnswerCostCard({ data }: { data: AiOverview }) {
  const t = useT();
  const month = data.last30Days;
  const share = (cost: number) => (month.costUsd > 0 ? percent(cost / month.costUsd * 100) : '—');
  const each = (cost: number, times: number) => (times ? usd(cost / times) : '—');
  const rows: { key: string; cells: Cell[] }[] = month.kinds.map((kind) => ({ key: kind.kind, cells: [
    t(KIND[kind.kind].one), count(kind.count), kind.averageUsd != null ? usd(kind.averageUsd) : '—', kind.p90Usd != null ? usd(kind.p90Usd) : '—',
    { value: usd(kind.usd), note: t(kind.measured ? 'ваши расходы' : 'оценка'), strong: true }, usd(kind.costUsd), share(kind.costUsd),
  ] }));
  rows.push({ key: 'voice', cells: [
    t('Запись голоса'), count(month.voice.count), each(month.voice.costUsd, month.voice.count), '—',
    { value: usd(month.voice.minuteUsd), note: t('за минуту'), strong: true }, usd(month.voice.costUsd), share(month.voice.costUsd),
  ] }, { key: 'failed', cells: [
    t('Ответы, которые не получились'), count(month.failed.count), each(month.failed.costUsd, month.failed.count), '—', '—', usd(month.failed.costUsd), share(month.failed.costUsd),
  ] });
  if (month.otherUsd > 0.0001) rows.push({ key: 'other', cells: [t('Готовятся сейчас и прочее'), '—', '—', '—', '—', usd(month.otherUsd), share(month.otherUsd)] });
  const total = (value: string, note?: string): Cell => ({ value, note, strong: true });
  rows.push({ key: 'total', cells: [
    t('Всего'), total(count(month.answers)), total(month.averageAnswerUsd != null ? usd(month.averageAnswerUsd) : '—'), '', '',
    total(usd(month.costUsd), som(month.costSom)), total(month.costUsd > 0 ? '100%' : '—'),
  ] });
  return <PageCard title="Сколько стоит один ответ"
    intro={fill(t('Стоимость ответа — все обращения к моделям ради него: выбор режима, поиск данных, сам ответ. Пока ответов одного вида меньше {sample}, в расчёте стоит оценка по текущим ценам OpenAI, дальше — ваши настоящие расходы за 30 дней.'), { sample: String(month.sample) })}>
    <UsageTable columns={COST_COLUMNS} rows={rows} />
    <Text style={[aiPlatformStyles.small, { marginTop: spacing.md }]} translate>В строке «Всего» средняя стоимость ответа — полная: с голосом и неудачными запросами.</Text>
  </PageCard>;
}

const CAFE_COLUMNS: Column[] = [
  { label: 'Кафе', flex: 1.4 }, { label: 'План', flex: 1.1 }, { label: 'Израсходовано лимита', flex: 1.7 }, { label: 'Оплачено', flex: 0.9, right: true },
  { label: 'Остаётся', flex: 0.9, right: true }, { label: 'Ответов за 30 дней', flex: 0.9, right: true }, { label: 'Расход за 30 дней', flex: 1.1, right: true },
];

function CafesCard({ data }: { data: AiOverview }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const paid = data.cafes.reduce((sum, row) => sum + row.paidSom, 0);
  const profit = data.cafes.reduce((sum, row) => sum + row.profitSom, 0);
  // PWA `grid gap-3 sm:grid-cols-3`.
  const fact = width >= 640 ? styles.third : styles.fullFact;
  return <PageCard title="Кафе" intro="Текущий период каждого кафе: сколько лимита израсходовано и сколько остаётся платформе прямо сейчас.">
    {data.cafes.length > 0 ? <>
      <View style={styles.facts}>
        <Fact style={fact} label="Оплачено за текущие периоды" value={som(paid)} />
        <Fact style={fact} label="Потрачено на OpenAI" value={som(paid - profit)} />
        <Fact style={fact} label="Остаётся платформе" value={som(profit)} tone={profit >= 0 ? 'ok' : 'bad'} />
      </View>
      <UsageTable style={{ marginTop: spacing.lg }} columns={CAFE_COLUMNS} rows={data.cafes.map((row) => ({ key: row.cafeId, cells: [
        row.name,
        { value: row.plan ? t(PLAN[row.plan]) : '—', note: t(row.free && row.state === 'active' ? 'бесплатно' : STATE[row.state]) },
        { node: <View style={styles.used}>
          <Text style={styles.usedText}>
            {percent(row.usedPercent)}
            {row.capUsd > 0 ? <Text style={styles.usedNote}>{` · ${fill(t('{spent} из {limit}'), { spent: usd(row.spentUsd, 2), limit: usd(row.capUsd, 2) })}`}</Text> : null}
          </Text>
          <View style={styles.usedTrack}>
            <View style={[styles.usedBar, { width: `${Math.min(100, Math.max(0, row.usedPercent))}%` }, row.usedPercent >= AI_USED_HIGH && { backgroundColor: colors.warning }]} />
          </View>
        </View> },
        row.paidSom > 0 ? som(row.paidSom) : '—',
        { value: som(row.profitSom), bad: row.profitSom < 0 },
        count(row.answers),
        { value: usd(row.costUsd), note: som(row.costSom) },
      ] }))} />
    </> : <Text style={aiPlatformStyles.empty} translate>EDU AI пока не подключён ни в одном кафе.</Text>}
  </PageCard>;
}

const MODEL_COLUMNS: Column[] = [
  { label: 'Модель', flex: 1.4 }, { label: 'Для чего', flex: 1.5 }, { label: 'Вызовов', flex: 0.8, right: true }, { label: 'Токены: ввод', flex: 1, right: true },
  { label: 'из них из кеша', flex: 1, right: true }, { label: 'записано в кеш', flex: 1, right: true }, { label: 'вывод', flex: 0.9, right: true },
  { label: 'Стоимость', flex: 1, right: true },
];

function PricesCard({ data, form, set, saveBar, refreshing, onRefresh }: FormProps & { refreshing: boolean; onRefresh: () => void }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const wide = width >= 768;
  const { rates, models } = data;
  const month = data.last30Days;
  const notYet = t('ещё не обновлялись');
  const setModel = (model: string, field: keyof AiPriceForm, value: string) =>
    set({ prices: { ...form.prices, [model]: { ...form.prices[model], [field]: decimalText(value) } } });
  return <PageCard title="Цены OpenAI и курс"
    intro={<Filled text="По этим ценам считается каждое обращение к модели. Быстрые ответы — {main}, умные и «Максимум» — {smart}, сложные накладные — {invoice}, голос — {speech}."
      bold={['main', 'smart', 'invoice', 'speech']} values={{ main: models.main, smart: models.smart, invoice: models.invoiceFallback, speech: models.speech }} />}>
    <View style={styles.rates}>
      <View style={[styles.ratesHead, wide && styles.ratesHeadWide]}>
        <FormCheckbox alignTop checked={form.autoRates} accessibilityLabel="Обновлять цены моделей и курс автоматически" style={wide ? platformStyles.flex : undefined}
          onChange={(autoRates) => set({ autoRates })}>
          <Text style={styles.checkTitle} translate>Обновлять цены моделей и курс автоматически</Text>
          <Text style={aiPlatformStyles.small} translate>{'Каждые 6 часов: курс — Нацбанк КР, цены моделей OpenAI — открытый справочник LiteLLM. Без галочки значения вводятся вручную.'}</Text>
        </FormCheckbox>
        <Button size="md" variant="secondary" title={refreshing ? 'Обновляем…' : 'Обновить сейчас'} style={{ alignSelf: 'flex-start' }} disabled={refreshing} onPress={onRefresh} />
      </View>
      <Text style={[aiPlatformStyles.small, { marginTop: spacing.sm }]}>
        {t('Курс')}: {when(rates.rateAt) ?? notYet}{rates.rateDate ? ` (${fill(t('курс Нацбанка на {date}'), { date: rates.rateDate })})` : ''} · {t('цены моделей')}: {when(rates.pricesAt) ?? notYet}
      </Text>
      {rates.errors.map((message) => <View key={message} style={styles.rateError}><Text style={[aiPlatformStyles.small, { color: colors.textPrimary }]}>{message}</Text></View>)}
    </View>

    <View style={{ gap: spacing.sm }}>
      {wide ? <View style={styles.modelHead}>
        <Text style={[aiPlatformStyles.headText, styles.modelName]} translate>Модель, $ за 1 млн токенов</Text>
        {PRICE_FIELDS.map((field) => <Text key={field.key} style={[aiPlatformStyles.headText, styles.modelCell]} translate>{field.label}</Text>)}
      </View> : null}
      {shownModels(form.prices, data).map(([model, value]) => {
        const inputs = PRICE_FIELDS.map((field) => <View key={field.key} style={wide ? styles.modelCell : styles.half}>
          {wide ? null : <Text style={styles.priceLabel} translate>{field.label}</Text>}
          <PlatformInput compact keyboardType="decimal-pad" editable={!form.autoRates} accessibilityLabel={`${model}: ${t(field.label)}, ${t('$ за 1 млн токенов')}`}
            value={value[field.key]} onChangeText={(next) => setModel(model, field.key, next)} />
        </View>);
        return <View key={model} style={[styles.model, wide && styles.modelRow]}>
          <Text style={[styles.modelTitle, wide && styles.modelName]} numberOfLines={1}>{model}</Text>
          {wide ? inputs : <View style={styles.grid}>{inputs}</View>}
        </View>;
      })}
      <View style={[styles.model, wide && styles.modelRow]}>
        <View style={wide ? styles.modelName : undefined}>
          <Text style={styles.modelTitle} numberOfLines={1}>{models.speech}</Text>
          <Text style={styles.speechNote} translate>$ за минуту записи</Text>
        </View>
        <PlatformInput compact keyboardType="decimal-pad" editable={!form.autoRates} accessibilityLabel={`${models.speech}: ${t('$ за минуту записи')}`}
          containerStyle={wide ? styles.modelCell : undefined} value={form.speech} onChangeText={(value) => set({ speech: decimalText(value) })} />
        {/* The price stands under «Ввод»; the other columns of this row are empty. */}
        {wide ? [1, 2, 3].map((cell) => <View key={cell} style={styles.modelCell} />) : null}
      </View>
      <Text style={aiPlatformStyles.small} translate>
        {'Запрос длиннее 272 тыс. токенов OpenAI считает дороже: ввод вдвое, вывод в полтора раза — это учтено. Модель, которой нет в списке, считается по самой дорогой строке.'}
      </Text>
    </View>
    {saveBar}

    {month.models.length > 0 ? <View style={{ marginTop: 20 }}>
      <Text style={styles.tableTitle} accessibilityRole="header" translate>Обращения к моделям за 30 дней</Text>
      <UsageTable style={{ marginTop: 4 }} columns={MODEL_COLUMNS} rows={month.models.map((row) => ({
        key: `${row.model}|${row.purpose}`,
        cells: [row.model, t(PURPOSE[row.purpose] ?? row.purpose), count(row.calls), count(row.inputTokens), count(row.cachedInputTokens), count(row.cacheWriteTokens),
          count(row.outputTokens), { value: usd(row.costUsd), strong: true }],
      }))} />
    </View> : <Text style={[aiPlatformStyles.empty, { marginTop: spacing.lg }]} translate>Обращений к моделям за 30 дней не было.</Text>}
  </PageCard>;
}

const styles = StyleSheet.create({
  bold: { fontWeight: '700', color: colors.textPrimary },
  saveBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.md, marginTop: spacing.lg },

  fields: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: spacing.md, marginTop: spacing.lg },
  third: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  full: { width: '100%' },
  fullFact: { flexBasis: 'auto', width: '100%' },
  formula: { marginTop: spacing.lg, borderRadius: radius.md, backgroundColor: colors.background, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  formulaText: { fontSize: fontSize.sm, lineHeight: 24, color: colors.textSecondary },

  plans: { gap: spacing.lg, marginTop: spacing.lg },
  plansRow: { flexDirection: 'row', alignItems: 'flex-start' },
  plan: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: spacing.lg },
  planColumn: { flex: 1, minWidth: 0 },
  planTitle: { fontSize: 16, lineHeight: 24, fontWeight: '600', color: colors.textPrimary },
  planField: { marginTop: spacing.md },
  rows: { marginTop: spacing.md },
  row: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md, paddingVertical: 6 },
  rowLabel: { flexShrink: 1, minWidth: 0, fontSize: fontSize.sm, lineHeight: 20, color: colors.textMuted },
  rowValue: { flexShrink: 0, textAlign: 'right', fontSize: fontSize.sm, lineHeight: 20, fontWeight: '500', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  rowStrong: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
  rowNote: { fontSize: 12, fontWeight: '400', color: colors.textMuted },
  capacity: { marginTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md },
  capacityTitle: { fontSize: 12, lineHeight: 16, fontWeight: '500', color: colors.textSecondary },

  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  used: { width: '100%' },
  usedText: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  usedNote: { fontSize: 12, color: colors.textMuted },
  usedTrack: { width: '100%', maxWidth: 160, height: 6, marginTop: 4, borderRadius: 3, backgroundColor: colors.background, overflow: 'hidden' },
  usedBar: { height: '100%', borderRadius: 3, backgroundColor: colors.primary },

  rates: { marginBottom: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: spacing.md },
  ratesHead: { gap: spacing.md },
  ratesHeadWide: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  rateError: { marginTop: spacing.sm, borderRadius: radius.sm, borderWidth: 1, borderColor: 'rgba(245,158,11,0.4)', backgroundColor: 'rgba(245,158,11,0.1)', paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  checkTitle: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textSecondary },
  modelHead: { flexDirection: 'row', gap: spacing.md, paddingHorizontal: spacing.md },
  model: { gap: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: 10 },
  modelRow: { flexDirection: 'row', alignItems: 'center' },
  modelName: { flex: 1.4, minWidth: 0 },
  modelCell: { flex: 1, minWidth: 0 },
  modelTitle: { fontSize: fontSize.sm, lineHeight: 20, fontWeight: '500', color: colors.textPrimary },
  speechNote: { fontSize: 12, lineHeight: 16, color: colors.textMuted },
  priceLabel: { marginBottom: 4, fontSize: 12, lineHeight: 16, color: colors.textMuted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: spacing.md },
  half: { width: '48.5%' },
  tableTitle: { fontSize: fontSize.sm, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
});
