import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import { platformApi } from './api';

interface ModelPrice { input: number; cachedInput: number; cacheWrite: number; output: number }
interface AiTariff {
  modelPrices: Record<string, ModelPrice>;
  speechMinuteUsd: number;
  usdRate: number;
  feePercent: number;
  marginPercent: number;
  budgetUsd: number;
  proBudgetUsd: number;
  trialBudgetUsd: number;
  autoPrice: boolean;
  proPriceMonthly: number | null;
}
interface AiRates { auto: boolean; rateAt: string | null; pricesAt: string | null; rateDate: string | null; errors: string[] }
type WorkKind = 'fast' | 'smart' | 'deep' | 'invoice';
interface KindCost { kind: WorkKind; count: number; costUsd: number; averageUsd: number | null; p90Usd: number | null; estimateUsd: number; usd: number; measured: boolean }
interface CafeRow {
  cafeId: string; name: string; state: 'not_connected' | 'trial' | 'active' | 'payment_required' | 'blocked'; plan: 'basic' | 'pro' | null; free: boolean;
  usedPercent: number; resetsAt: string | null; capUsd: number; spentUsd: number; paidSom: number; profitSom: number; answers: number; costUsd: number; costSom: number;
}
interface AiOverview {
  tariff: AiTariff;
  rates: AiRates;
  models: { main: string; smart: string; invoiceFallback: string; speech: string; keyConfigured: boolean };
  product: { id: string; isAvailable: boolean; trialDays: number; price: string };
  calculation: { pro: { price: number } };
  last30Days: {
    answers: number; costUsd: number; costSom: number; averageAnswerUsd: number | null; sample: number;
    kinds: KindCost[];
    voice: { count: number; costUsd: number; minuteUsd: number; measured: boolean };
    failed: { count: number; costUsd: number };
    otherUsd: number;
    models: { model: string; purpose: string; calls: number; inputTokens: number; cachedInputTokens: number; cacheWriteTokens: number; outputTokens: number; costUsd: number }[];
  };
  cafes: CafeRow[];
}
type TariffInput = Partial<Omit<AiTariff, 'modelPrices'>> & { modelPrices?: Record<string, ModelPrice>; autoRates?: boolean; priceMonthly?: number };

const key = ['platform', 'ai'] as const;
const PURPOSE: Record<string, string> = {
  chat: 'ответы в чате', route: 'выбор режима', voice: 'голос', invoice_structure: 'сопоставление строк накладной', invoice_fallback: 'повторное чтение накладной', menu_read: 'чтение меню',
};
const KIND: Record<WorkKind, { one: string; many: string }> = {
  fast: { one: 'Быстрый ответ', many: 'Быстрых ответов' },
  smart: { one: 'Умный ответ', many: 'Умных ответов' },
  deep: { one: 'Ответ «Максимум»', many: 'Ответов «Максимум»' },
  invoice: { one: 'Накладная или меню по фото', many: 'Накладных и меню по фото' },
};
const STATE: Record<CafeRow['state'], string> = {
  not_connected: 'отключено', trial: 'пробный период', active: 'оплачено', payment_required: 'ждёт оплаты', blocked: 'заблокировано',
};
const PLAN = { basic: '«Базовый»', pro: '«Про»' };

const num = (value: string) => (value.trim() === '' ? NaN : Number(value.replace(',', '.')));
const decimal = (value: string) => value.replace(',', '.').replace(/[^\d.]/g, '');
const count = (value: number) => value.toLocaleString('ru-RU');
const usd = (value: number, digits = 4) => `$${value.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: digits })}`;
const som = (value: number) => `${value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} с`;
const percent = (value: number) => `${value.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`;
const when = (value: string | null) => (value
  ? new Date(value).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'ещё не обновлялись');

/** Те же формулы, что на сервере (ai-pricing.ts): так расчёт виден до сохранения. */
const priceFor = (budgetUsd: number, somPerUsd: number, margin: number) => Math.ceil(budgetUsd * somPerUsd / (1 - margin / 100) / 10 - 1e-9) * 10;
const capFor = (price: number, somPerUsd: number, margin: number) => Math.floor(price * (1 - margin / 100) / somPerUsd * 10_000 + 1e-6) / 10_000;

function Card({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="text-lg font-bold text-text-primary">{title}</h2>
      {intro && <p className="mt-1 text-sm leading-6 text-text-muted">{intro}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-text-secondary">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs leading-4 text-text-muted">{hint}</span>}
    </label>
  );
}

function Fact({ label, value, tone }: { label: string; value: string; tone?: 'ok' | 'bad' }) {
  return (
    <div className="rounded-xl border border-border px-3 py-2.5">
      <p className="text-xs text-text-muted">{label}</p>
      <p className={`mt-0.5 text-[17px] font-semibold tabular-nums ${tone === 'bad' ? 'text-danger' : tone === 'ok' ? 'text-success' : 'text-text-primary'}`}>{value}</p>
    </div>
  );
}

function Row({ label, value, strong, tone }: { label: ReactNode; value: ReactNode; strong?: boolean; tone?: 'ok' | 'bad' }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <dt className="min-w-0 text-text-muted">{label}</dt>
      <dd className={`shrink-0 text-right tabular-nums ${strong ? 'text-base font-semibold' : 'font-medium'} ${tone === 'ok' ? 'text-success' : tone === 'bad' ? 'text-danger' : 'text-text-primary'}`}>{value}</dd>
    </div>
  );
}

const Th = ({ children, right }: { children?: ReactNode; right?: boolean }) => <th className={`py-2 pr-3 font-medium last:pr-0 ${right ? 'text-right' : ''}`}>{children}</th>;
const Td = ({ children, right, strong }: { children?: ReactNode; right?: boolean; strong?: boolean }) => (
  <td className={`py-2 pr-3 align-top last:pr-0 ${right ? 'text-right tabular-nums' : ''} ${strong ? 'font-medium text-text-primary' : 'text-text-secondary'}`}>{children}</td>
);

interface Form {
  autoPrice: boolean; autoRates: boolean;
  usdRate: string; fee: string; margin: string; speech: string;
  budget: string; proBudget: string; trial: string; price: string; proPrice: string;
  prices: Record<string, Record<keyof ModelPrice, string>>;
}

const formOf = (data: AiOverview): Form => ({
  autoPrice: data.tariff.autoPrice, autoRates: data.rates.auto,
  usdRate: String(data.tariff.usdRate), fee: String(data.tariff.feePercent), margin: String(data.tariff.marginPercent), speech: String(data.tariff.speechMinuteUsd),
  budget: String(data.tariff.budgetUsd), proBudget: String(data.tariff.proBudgetUsd), trial: String(data.tariff.trialBudgetUsd),
  price: String(Number(data.product.price)), proPrice: String(data.calculation.pro.price),
  prices: Object.fromEntries(Object.entries(data.tariff.modelPrices).map(([model, price]) => [model,
    { input: String(price.input), cachedInput: String(price.cachedInput), cacheWrite: String(price.cacheWrite), output: String(price.output) }])),
});

/**
 * Вкладка «EDU AI». Лимит кафе — сумма, которую можно потратить на модели OpenAI за месяц; кафе видит её в процентах.
 * Цена = лимит в сомах ÷ (1 − маржа), поэтому платформа получает свою долю при любых запросах.
 */
export function PlatformAiPage() {
  const qc = useQueryClient();
  const push = useNotifications((state) => state.push);
  const say = (message: string, type: 'success' | 'error') => push({ message, type, at: new Date().toISOString() });
  const overview = useQuery({ queryKey: key, queryFn: async () => (await platformApi.get<AiOverview>('/platform/ai')).data });
  // Правки хранятся отдельно от данных сервера: фоновое обновление расходов не стирает то, что ещё не сохранено.
  const [edits, setEdits] = useState<Partial<Form>>({});
  const accept = (data: AiOverview) => {
    qc.setQueryData(key, data);
    void qc.invalidateQueries({ queryKey: ['platform', 'billing'] });
  };
  const save = useMutation({
    mutationFn: async (body: TariffInput) => (await platformApi.put<AiOverview>('/platform/ai/tariff', body)).data,
    onSuccess: (data) => { accept(data); setEdits({}); say('Тариф EDU AI сохранён', 'success'); },
    onError: (error) => say(apiError(error), 'error'),
  });
  const refresh = useMutation({
    mutationFn: async () => (await platformApi.post<AiOverview>('/platform/ai/rates/refresh')).data,
    onSuccess: (data) => {
      accept(data);
      if (data.rates.errors.length) say(data.rates.errors[0], 'error'); else say('Курс и цены моделей обновлены', 'success');
    },
    onError: (error) => say(apiError(error), 'error'),
  });

  const data = overview.data;
  if (!data) {
    return overview.isError
      ? <p className="rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-sm text-danger">{apiError(overview.error)}</p>
      : <div className="flex justify-center py-8 text-primary"><Spinner className="h-6 w-6" /></div>;
  }

  const saved = formOf(data);
  const form: Form = { ...saved, ...edits };
  const set = (change: Partial<Form>) => setEdits({ ...edits, ...change });
  const setModel = (model: string, field: keyof ModelPrice, value: string) => set({ prices: { ...form.prices, [model]: { ...form.prices[model], [field]: decimal(value) } } });
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);

  const rate = num(form.usdRate), fee = num(form.fee), margin = num(form.margin), trial = num(form.trial);
  const pricesOk = num(form.speech) > 0 && Object.values(form.prices).every((price) => num(price.input) > 0 && num(price.output) > 0 && num(price.cachedInput) >= 0 && num(price.cacheWrite) >= 0);
  const ratesOk = rate > 0 && fee >= 0 && fee <= 100 && margin >= 0 && margin <= 95;
  const somPerUsd = rate * (1 + fee / 100);
  const plan = (budget: string, manual: string) => {
    const limit = num(budget), fixed = num(manual);
    const ok = ratesOk && (form.autoPrice ? limit >= 0.01 : fixed >= 0);
    const price = ok ? (form.autoPrice ? priceFor(limit, somPerUsd, margin) : fixed) : 0;
    const cap = !ok ? 0 : price > 0 ? capFor(price, somPerUsd, margin) : num(form.budget);
    return { ok, price, cap, cost: cap * somPerUsd, profit: price - cap * somPerUsd };
  };
  const basic = plan(form.budget, form.price), pro = plan(form.proBudget, form.proPrice);
  const valid = ratesOk && pricesOk && basic.ok && pro.ok && trial >= 0;
  const month = data.last30Days;

  function submit() {
    save.mutate({
      autoRates: form.autoRates, autoPrice: form.autoPrice, feePercent: fee, marginPercent: margin, trialBudgetUsd: trial,
      ...(form.autoPrice ? { budgetUsd: num(form.budget), proBudgetUsd: num(form.proBudget), proPriceMonthly: null }
        : { priceMonthly: basic.price, proPriceMonthly: pro.price }),
      // При автообновлении курс и цены ведёт сервер: форма их не отправляет, чтобы не вернуть старые.
      ...(form.autoRates ? {} : {
        usdRate: rate, speechMinuteUsd: num(form.speech),
        modelPrices: Object.fromEntries(Object.entries(form.prices).map(([model, price]) => [model,
          { input: num(price.input), cachedInput: num(price.cachedInput), cacheWrite: num(price.cacheWrite), output: num(price.output) }])),
      }),
    });
  }

  /** На сколько работы хватит лимита — по настоящей стоимости ответов или по оценке. */
  const capacity = (cap: number) => (
    <div className="mt-3 border-t border-border pt-3">
      <p className="text-xs font-medium text-text-secondary">Лимита хватит примерно на что-то одно:</p>
      <dl className="mt-1">
        {month.kinds.map((kind) => (
          <Row key={kind.kind} label={KIND[kind.kind].many} value={<>{count(Math.floor(cap / kind.usd))}<span className="ml-1.5 text-xs font-normal text-text-muted">по {percent(Math.min(100, kind.usd / cap * 100))}</span></>} />
        ))}
        <Row label="Минут голоса" value={count(Math.floor(cap / month.voice.minuteUsd))} />
      </dl>
      {month.averageAnswerUsd != null && month.answers >= month.sample && (
        <p className="mt-1 text-xs leading-5 text-text-muted">Если спрашивать так, как кафе спрашивали последние 30 дней, — на <b className="text-text-primary">{count(Math.floor(cap / month.averageAnswerUsd))}</b> ответов.</p>
      )}
    </div>
  );

  const planCard = (title: string, view: ReturnType<typeof plan>, budget: 'budget' | 'proBudget', price: 'price' | 'proPrice') => (
    <div className="rounded-xl border border-border p-4">
      <h3 className="text-base font-semibold text-text-primary">{title}</h3>
      <div className="mt-3">
        {form.autoPrice ? (
          <Field label="Лимит на месяц, $">
            <input className="input h-9 w-full" inputMode="decimal" value={form[budget]} onChange={(event) => set({ [budget]: decimal(event.target.value) })} />
          </Field>
        ) : (
          <Field label="Цена на месяц, сом">
            <input className="input h-9 w-full" inputMode="decimal" value={form[price]} onChange={(event) => set({ [price]: decimal(event.target.value) })} />
          </Field>
        )}
      </div>
      {view.ok ? (
        <>
          <dl className="mt-3">
            <Row strong label={form.autoPrice ? 'Цена для кафе' : 'Лимит на OpenAI'} value={form.autoPrice ? som(view.price) : usd(view.cap)} />
            <Row label="Весь лимит обойдётся в" value={som(view.cost)} />
            <Row label="Останется платформе, не меньше" tone={view.profit > 0 ? 'ok' : 'bad'} value={view.price > 0 ? `${som(view.profit)} · ${percent(Math.floor(view.profit / view.price * 1000 + 1e-6) / 10)}` : som(view.profit)} />
          </dl>
          {capacity(view.cap)}
        </>
      ) : <p className="mt-3 text-sm text-text-muted">Проверьте числа — расчёт появится здесь.</p>}
    </div>
  );

  // Модели прежних версий остаются в сохранённом тарифе; показываем те, что работают сейчас или были в расходе за месяц.
  const inUse = [data.models.main, data.models.smart, data.models.invoiceFallback, ...month.models.map((row) => row.model)];
  const shownModels = Object.entries(form.prices).filter(([model]) => inUse.some((name) => name.startsWith(model)));

  const saveBar = (
    <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
      {dirty && !save.isPending && <button type="button" className="btn-secondary btn-md" onClick={() => setEdits({})}>Отменить</button>}
      <button type="button" className="btn-primary btn-md" disabled={!valid || !dirty || save.isPending} onClick={submit}>{save.isPending ? 'Сохраняем…' : 'Сохранить тариф'}</button>
    </div>
  );

  const paid = data.cafes.reduce((sum, row) => sum + row.paidSom, 0);
  const profit = data.cafes.reduce((sum, row) => sum + row.profitSom, 0);
  const share = (cost: number) => (month.costUsd > 0 ? percent(cost / month.costUsd * 100) : '—');

  return (
    <div className="space-y-4">
      {!data.models.keyConfigured && (
        <p className="rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-sm leading-6 text-danger">
          На сервере не задан ключ OpenAI (переменная OPENAI_API_KEY), поэтому кафе EDU AI не видят, даже если приложение доступно в каталоге.
        </p>
      )}

      <Card title="Тарифы EDU AI"
        intro="Лимит кафе — это сумма, которую можно потратить на OpenAI. Каждый ответ списывает ровно столько, сколько он стоил, а кафе видит, сколько процентов лимита израсходовано. Когда лимит заканчивается, новые запросы ждут следующего периода, поэтому в минус платформа не уходит.">
        <fieldset className="space-y-2">
          <legend className="sr-only">Как задаются цены</legend>
          {([[true, 'Считать цену от лимита', 'Вы задаёте лимит в долларах. Цена обновляется вместе с курсом.'],
            [false, 'Задать цены вручную', 'Вы задаёте цену. Лимит считается так, чтобы ваша маржа сохранилась.']] as const).map(([value, title, about]) => (
              <label key={String(value)} className="flex items-start gap-2 text-sm text-text-primary">
                <input type="radio" name="ai-price-mode" className="mt-0.5 h-4 w-4 accent-primary" checked={form.autoPrice === value}
                  onChange={() => set({ autoPrice: value, ...(value
                    ? { budget: basic.ok && basic.price > 0 ? String(basic.cap) : form.budget, proBudget: pro.ok && pro.price > 0 ? String(pro.cap) : form.proBudget }
                    : { price: basic.ok ? String(basic.price) : form.price, proPrice: pro.ok ? String(pro.price) : form.proPrice }) })} />
                <span>{title}<span className="block text-xs leading-5 text-text-muted">{about}</span></span>
              </label>
            ))}
        </fieldset>

        <div className="mt-4 grid gap-x-5 gap-y-3 md:grid-cols-3">
          <Field label="Маржа, %" hint="Доля цены, которая остаётся платформе после оплаты OpenAI.">
            <input className="input h-9 w-full" inputMode="numeric" value={form.margin} onChange={(event) => set({ margin: event.target.value.replace(/\D/g, '').slice(0, 2) })} />
          </Field>
          <Field label="Курс, сом за 1 $" hint={form.autoRates ? 'Официальный курс Нацбанка, обновляется сам.' : 'Вводится вручную: автообновление выключено.'}>
            <input className="input h-9 w-full disabled:opacity-60" inputMode="decimal" disabled={form.autoRates} value={form.usdRate} onChange={(event) => set({ usdRate: decimal(event.target.value) })} />
          </Field>
          <Field label="Надбавка к курсу, %" hint="Банк, комиссия и налог при оплате OpenAI. Например, за $10 банк списал 900 с при курсе 87,45 — надбавка 2,9%.">
            <input className="input h-9 w-full" inputMode="decimal" value={form.fee} onChange={(event) => set({ fee: decimal(event.target.value) })} />
          </Field>
        </div>

        {ratesOk && basic.ok && basic.price > 0 && (
          <p className="mt-4 rounded-xl bg-background px-4 py-3 text-sm leading-6 text-text-secondary">
            {form.autoPrice ? (
              <>«Базовый»: {usd(num(form.budget))} × {som(somPerUsd)} за доллар = {som(num(form.budget) * somPerUsd)}. Делим на {percent(100 - margin)} и округляем вверх до 10 сом — <b className="text-text-primary">{som(basic.price)}</b>.</>
            ) : (
              <>«Базовый»: {som(basic.price)} − маржа {percent(margin)} = {som(basic.price * (1 - margin / 100))}. Делим на {som(somPerUsd)} за доллар — лимит <b className="text-text-primary">{usd(basic.cap)}</b>.</>
            )}
          </p>
        )}

        <div className="mt-4 grid items-start gap-4 lg:grid-cols-3">
          {planCard('Базовый', basic, 'budget', 'price')}
          {planCard('Про', pro, 'proBudget', 'proPrice')}
          <div className="rounded-xl border border-border p-4">
            <h3 className="text-base font-semibold text-text-primary">Пробный период</h3>
            <div className="mt-3">
              <Field label={`Лимит на ${data.product.trialDays} дней, $`}>
                <input className="input h-9 w-full" inputMode="decimal" value={form.trial} onChange={(event) => set({ trial: decimal(event.target.value) })} />
              </Field>
            </div>
            {ratesOk && trial >= 0 && (
              <>
                <dl className="mt-3">
                  <Row strong label="Цена для кафе" value="Бесплатно" />
                  <Row label="Обойдётся платформе, не больше" value={som(trial * somPerUsd)} />
                </dl>
                <p className="mt-1.5 text-xs leading-5 text-text-muted">Один раз на заведение. Число дней меняется на вкладке «Оплата».</p>
                {trial > 0 && capacity(trial)}
              </>
            )}
          </div>
        </div>

        {basic.ok && pro.ok && pro.cap <= basic.cap && (
          <p className="mt-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm leading-6 text-text-primary">Лимит «Про» не больше, чем у «Базового»: переходить на него незачем.</p>
        )}
        {saveBar}
      </Card>

      <Card title="Сколько стоит один ответ"
        intro={`Стоимость ответа — все обращения к моделям ради него: выбор режима, поиск данных, сам ответ. Пока ответов одного вида меньше ${month.sample}, в расчёте стоит оценка по текущим ценам OpenAI, дальше — ваши настоящие расходы за 30 дней.`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs text-text-muted">
              <tr><Th>Что делал помощник</Th><Th right>Сколько раз</Th><Th right>В среднем</Th><Th right>9 из 10 не дороже</Th><Th right>В расчёте</Th><Th right>Всего за 30 дней</Th><Th right>Доля</Th></tr>
            </thead>
            <tbody>
              {month.kinds.map((kind) => (
                <tr key={kind.kind} className="border-t border-border">
                  <Td strong>{KIND[kind.kind].one}</Td><Td right>{count(kind.count)}</Td><Td right>{kind.averageUsd != null ? usd(kind.averageUsd) : '—'}</Td><Td right>{kind.p90Usd != null ? usd(kind.p90Usd) : '—'}</Td>
                  <Td right strong>{usd(kind.usd)}<span className="block text-xs font-normal text-text-muted">{kind.measured ? 'ваши расходы' : 'оценка'}</span></Td>
                  <Td right>{usd(kind.costUsd)}</Td><Td right>{share(kind.costUsd)}</Td>
                </tr>
              ))}
              <tr className="border-t border-border">
                <Td strong>Запись голоса</Td><Td right>{count(month.voice.count)}</Td><Td right>{month.voice.count ? usd(month.voice.costUsd / month.voice.count) : '—'}</Td><Td right>—</Td>
                <Td right strong>{usd(month.voice.minuteUsd)}<span className="block text-xs font-normal text-text-muted">за минуту</span></Td><Td right>{usd(month.voice.costUsd)}</Td><Td right>{share(month.voice.costUsd)}</Td>
              </tr>
              <tr className="border-t border-border">
                <Td strong>Ответы, которые не получились</Td><Td right>{count(month.failed.count)}</Td><Td right>{month.failed.count ? usd(month.failed.costUsd / month.failed.count) : '—'}</Td><Td right>—</Td><Td right>—</Td>
                <Td right>{usd(month.failed.costUsd)}</Td><Td right>{share(month.failed.costUsd)}</Td>
              </tr>
              {month.otherUsd > 0.0001 && (
                <tr className="border-t border-border"><Td strong>Готовятся сейчас и прочее</Td><Td right>—</Td><Td right>—</Td><Td right>—</Td><Td right>—</Td><Td right>{usd(month.otherUsd)}</Td><Td right>{share(month.otherUsd)}</Td></tr>
              )}
              <tr className="border-t border-border">
                <Td strong>Всего</Td><Td right strong>{count(month.answers)}</Td><Td right strong>{month.averageAnswerUsd != null ? usd(month.averageAnswerUsd) : '—'}</Td><Td /><Td />
                <Td right strong>{usd(month.costUsd)}<span className="block text-xs font-normal text-text-muted">{som(month.costSom)}</span></Td><Td right strong>{month.costUsd > 0 ? '100%' : '—'}</Td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs leading-5 text-text-muted">В строке «Всего» средняя стоимость ответа — полная: с голосом и неудачными запросами.</p>
      </Card>

      <Card title="Кафе" intro="Текущий период каждого кафе: сколько лимита израсходовано и сколько остаётся платформе прямо сейчас.">
        {data.cafes.length > 0 ? (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Fact label="Оплачено за текущие периоды" value={som(paid)} />
              <Fact label="Потрачено на OpenAI" value={som(paid - profit)} />
              <Fact label="Остаётся платформе" value={som(profit)} tone={profit >= 0 ? 'ok' : 'bad'} />
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="text-left text-xs text-text-muted">
                  <tr><Th>Кафе</Th><Th>План</Th><Th>Израсходовано лимита</Th><Th right>Оплачено</Th><Th right>Остаётся</Th><Th right>Ответов за 30 дней</Th><Th right>Расход за 30 дней</Th></tr>
                </thead>
                <tbody>
                  {data.cafes.map((row) => (
                    <tr key={row.cafeId} className="border-t border-border">
                      <Td strong>{row.name}</Td>
                      <Td>{row.plan ? PLAN[row.plan] : '—'}<span className="block text-xs text-text-muted">{row.free && row.state === 'active' ? 'бесплатно' : STATE[row.state]}</span></Td>
                      <Td>
                        <span className="tabular-nums text-text-primary">{percent(row.usedPercent)}</span>
                        {row.capUsd > 0 && <span className="text-xs text-text-muted"> · {usd(row.spentUsd, 2)} из {usd(row.capUsd, 2)}</span>}
                        <span className="mt-1 block h-1.5 w-full max-w-[160px] overflow-hidden rounded-full bg-background" aria-hidden>
                          <span className={`block h-full rounded-full ${row.usedPercent >= 80 ? 'bg-warning' : 'bg-primary'}`} style={{ width: `${row.usedPercent}%` }} />
                        </span>
                      </Td>
                      <Td right>{row.paidSom > 0 ? som(row.paidSom) : '—'}</Td>
                      <Td right><span className={row.profitSom < 0 ? 'text-danger' : 'text-text-primary'}>{som(row.profitSom)}</span></Td>
                      <Td right>{count(row.answers)}</Td>
                      <Td right>{usd(row.costUsd)}<span className="block text-xs text-text-muted">{som(row.costSom)}</span></Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : <p className="text-sm text-text-muted">EDU AI пока не подключён ни в одном кафе.</p>}
      </Card>

      <Card title="Цены OpenAI и курс"
        intro={<>По этим ценам считается каждое обращение к модели. Быстрые ответы — <b>{data.models.main}</b>, умные и «Максимум» — <b>{data.models.smart}</b>, сложные накладные — <b>{data.models.invoiceFallback}</b>, голос — <b>{data.models.speech}</b>.</>}>
        <div className="mb-4 rounded-xl border border-border px-3 py-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <label className="flex min-w-0 items-start gap-2 text-sm text-text-secondary">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={form.autoRates} onChange={(event) => set({ autoRates: event.target.checked })} />
              <span>Обновлять цены моделей и курс автоматически
                <span className="block text-xs leading-5 text-text-muted">Каждые 6 часов: курс — Нацбанк КР, цены моделей OpenAI — открытый справочник LiteLLM. Без галочки значения вводятся вручную.</span>
              </span>
            </label>
            <button type="button" className="btn-secondary btn-md shrink-0" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
              {refresh.isPending ? 'Обновляем…' : 'Обновить сейчас'}
            </button>
          </div>
          <p className="mt-2 text-xs leading-5 text-text-muted">
            Курс: {when(data.rates.rateAt)}{data.rates.rateDate ? ` (курс Нацбанка на ${data.rates.rateDate})` : ''} · цены моделей: {when(data.rates.pricesAt)}
          </p>
          {data.rates.errors.map((message) => (
            <p key={message} className="mt-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs leading-5 text-text-primary">{message}</p>
          ))}
        </div>
        <div className="space-y-2">
          <div className="hidden grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))] gap-3 px-3 text-xs font-medium text-text-muted md:grid">
            <span>Модель, $ за 1 млн токенов</span><span>Ввод</span><span>Ввод из кеша</span><span>Запись в кеш</span><span>Вывод</span>
          </div>
          {shownModels.map(([model, value]) => (
            <div key={model} className="grid grid-cols-2 items-end gap-3 rounded-xl border border-border px-3 py-2.5 md:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))] md:items-center">
              <span className="col-span-2 truncate text-sm font-medium text-text-primary md:col-span-1">{model}</span>
              {([['input', 'Ввод'], ['cachedInput', 'Ввод из кеша'], ['cacheWrite', 'Запись в кеш'], ['output', 'Вывод']] as const).map(([field, label]) => (
                <label key={field} className="block text-xs text-text-muted">
                  <span className="mb-1 block md:sr-only">{label}</span>
                  <input className="input h-9 w-full disabled:opacity-60" inputMode="decimal" aria-label={`${model}: ${label.toLowerCase()}, $ за 1 млн токенов`} disabled={form.autoRates}
                    value={value[field]} onChange={(event) => setModel(model, field, event.target.value)} />
                </label>
              ))}
            </div>
          ))}
          <div className="grid items-center gap-3 rounded-xl border border-border px-3 py-2.5 md:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))]">
            <span className="truncate text-sm font-medium text-text-primary">{data.models.speech}<span className="block text-xs font-normal text-text-muted">$ за минуту записи</span></span>
            <input className="input h-9 w-full disabled:opacity-60" inputMode="decimal" aria-label={`${data.models.speech}: $ за минуту записи`} disabled={form.autoRates} value={form.speech} onChange={(event) => set({ speech: decimal(event.target.value) })} />
          </div>
          <p className="text-xs leading-5 text-text-muted">Запрос длиннее 272 тыс. токенов OpenAI считает дороже: ввод вдвое, вывод в полтора раза — это учтено. Модель, которой нет в списке, считается по самой дорогой строке.</p>
        </div>
        {saveBar}

        {month.models.length > 0 ? (
          <div className="mt-5 overflow-x-auto">
            <h3 className="text-sm font-semibold text-text-primary">Обращения к моделям за 30 дней</h3>
            <table className="mt-1 w-full min-w-[720px] text-sm">
              <thead className="text-left text-xs text-text-muted">
                <tr><Th>Модель</Th><Th>Для чего</Th><Th right>Вызовов</Th><Th right>Токены: ввод</Th><Th right>из них из кеша</Th><Th right>записано в кеш</Th><Th right>вывод</Th><Th right>Стоимость</Th></tr>
              </thead>
              <tbody>
                {month.models.map((row) => (
                  <tr key={`${row.model}|${row.purpose}`} className="border-t border-border">
                    <Td strong>{row.model}</Td><Td>{PURPOSE[row.purpose] ?? row.purpose}</Td><Td right>{count(row.calls)}</Td><Td right>{count(row.inputTokens)}</Td>
                    <Td right>{count(row.cachedInputTokens)}</Td><Td right>{count(row.cacheWriteTokens)}</Td><Td right>{count(row.outputTokens)}</Td><Td right strong>{usd(row.costUsd)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="mt-4 text-sm text-text-muted">Обращений к моделям за 30 дней не было.</p>}
      </Card>
    </div>
  );
}
