import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import { platformApi } from './api';

interface ModelPrice { input: number; cachedInput: number; cacheWrite?: number; output: number }
interface AiTariff {
  modelPrices: Record<string, ModelPrice>;
  usdRate: number;
  marginPercent: number;
  actionsPerMonth: number;
  trialActions: number;
  actionCostUsd: number;
  autoPrice: boolean;
  proActionsPerMonth?: number;
  proPriceMonthly?: number | null;
}
interface AiRates { auto: boolean; rateAt: string | null; pricesAt: string | null; rateDate: string | null; errors: string[] }
interface AiOverview {
  tariff: AiTariff;
  rates?: AiRates;
  models: { main: string; invoiceFallback: string; keyConfigured?: boolean };
  product: { id: string; isAvailable: boolean; trialDays: number; price: string };
  calculation: {
    monthlyCostUsd: number; monthlyCostSom: number; recommendedPrice: number; spendCapUsd: number; trialCapUsd: number;
    guaranteedMarginPercent: number; priceBelowRecommended: boolean;
  };
  pro?: { actionsPerMonth: number; price: number; recommendedPrice: number; monthlyCostUsd: number; spendCapUsd: number };
  last30Days: {
    actions: number; costUsd: number; averageActionCostUsd: number | null;
    models: { model: string; purpose: string; calls: number; inputTokens: number; cachedInputTokens: number; outputTokens: number; costUsd: number }[];
    cafes: { cafeId: string; name: string; actions: number; modelCalls: number; costUsd: number; costSom: number }[];
  };
}

const key = ['platform', 'ai'] as const;
const PURPOSE: Record<string, string> = { chat: 'чат', invoice_structure: 'сопоставление строк накладной', invoice_fallback: 'повторное чтение накладной' };
const num = (value: string) => Number(value.replace(',', '.'));
const decimal = (value: string) => value.replace(',', '.').replace(/[^\d.]/g, '');
const usd = (value: number, digits = 4) => `$${value.toLocaleString('ru-RU', { maximumFractionDigits: digits })}`;
const som = (value: number) => `${value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} с`;
const when = (value: string | null | undefined) => value
  ? new Date(value).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'ещё не обновлялись';
const ceil10 = (value: number) => Math.ceil(value / 10 - 1e-9) * 10;

function Card({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="text-lg font-bold text-text-primary">{title}</h2>
      {intro && <p className="mt-1 text-sm leading-6 text-text-muted">{intro}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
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

/**
 * Вкладка «EDU AI»: из чего складывается цена приложения. Цена = расход на модели OpenAI за месяц ÷ (1 − маржа).
 * Предел расходов на кафе считается от цены, поэтому даже кафе с самыми тяжёлыми запросами не уводит платформу в минус.
 */
export function PlatformAiPage() {
  const qc = useQueryClient();
  const push = useNotifications((state) => state.push);
  const overview = useQuery({ queryKey: key, queryFn: async () => (await platformApi.get<AiOverview>('/platform/ai')).data });
  const save = useMutation({
    mutationFn: async (body: Partial<AiTariff> & { autoRates?: boolean }) => (await platformApi.put<AiOverview>('/platform/ai/tariff', body)).data,
    onSuccess: (data) => {
      qc.setQueryData(key, data);
      void qc.invalidateQueries({ queryKey: ['platform', 'billing'] });
      push({ message: 'Тариф EDU AI сохранён', type: 'success', at: new Date().toISOString() });
    },
    onError: (error) => push({ message: apiError(error), type: 'error', at: new Date().toISOString() }),
  });
  const refresh = useMutation({
    mutationFn: async () => (await platformApi.post<AiOverview>('/platform/ai/rates/refresh')).data,
    onSuccess: (next) => {
      qc.setQueryData(key, next);
      void qc.invalidateQueries({ queryKey: ['platform', 'billing'] });
      push(next.rates?.errors.length
        ? { message: next.rates.errors[0], type: 'error', at: new Date().toISOString() }
        : { message: 'Курс и цены моделей обновлены', type: 'success', at: new Date().toISOString() });
    },
    onError: (error) => push({ message: apiError(error), type: 'error', at: new Date().toISOString() }),
  });
  const data = overview.data;
  const [form, setForm] = useState<null | {
    usdRate: string; marginPercent: string; actionsPerMonth: string; trialActions: string; actionCostUsd: string; autoPrice: boolean; autoRates: boolean; proActions: string; proPrice: string;
    prices: Record<string, { input: string; cachedInput: string; cacheWrite: string; output: string }>;
  }>(null);
  useEffect(() => {
    if (!data) return;
    setForm({
      usdRate: String(data.tariff.usdRate), marginPercent: String(data.tariff.marginPercent), actionsPerMonth: String(data.tariff.actionsPerMonth),
      trialActions: String(data.tariff.trialActions), actionCostUsd: String(data.tariff.actionCostUsd), autoPrice: data.tariff.autoPrice, autoRates: data.rates?.auto ?? false,
      proActions: String(data.tariff.proActionsPerMonth ?? data.pro?.actionsPerMonth ?? 300), proPrice: String(data.pro?.price ?? ''),
      prices: Object.fromEntries(Object.entries(data.tariff.modelPrices).map(([model, price]) => [model,
        { input: String(price.input), cachedInput: String(price.cachedInput), cacheWrite: String(price.cacheWrite ?? Math.round(price.input * 12_500) / 10_000), output: String(price.output) }])),
    });
  }, [data]);

  if (!data || !form) {
    return overview.isError
      ? <p className="rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-sm text-danger">{apiError(overview.error)}</p>
      : <div className="flex justify-center py-8 text-primary"><Spinner className="h-6 w-6" /></div>;
  }

  const rate = num(form.usdRate);
  const margin = num(form.marginPercent);
  const actions = num(form.actionsPerMonth);
  const cost = num(form.actionCostUsd);
  const proActions = num(form.proActions);
  const valid = rate > 0 && margin >= 0 && margin <= 95 && actions >= 1 && cost > 0 && num(form.trialActions) >= 0 && proActions >= 1
    && (form.autoPrice || num(form.proPrice) >= 0)
    && Object.values(form.prices).every((price) => num(price.input) > 0 && num(price.output) > 0 && num(price.cachedInput) >= 0 && num(price.cacheWrite) >= 0);
  const monthUsd = actions * cost;
  const price = valid ? ceil10(monthUsd * rate / (1 - margin / 100)) : 0;
  const shownPrice = form.autoPrice ? price : Number(data.product.price);
  const cap = shownPrice * (1 - margin / 100) / rate;
  // «Про» считается по той же формуле, что и «Базовый», только с его лимитом действий.
  const proRecommended = valid ? ceil10(proActions * cost * rate / (1 - margin / 100)) : 0;
  const proShown = form.autoPrice ? proRecommended : num(form.proPrice);
  const proCap = proShown * (1 - margin / 100) / rate;
  const average = data.last30Days.averageActionCostUsd;
  const set = (change: Partial<NonNullable<typeof form>>) => setForm({ ...form, ...change });
  const setPrice = (model: string, field: keyof ModelPrice, value: string) => set({ prices: { ...form.prices, [model]: { ...form.prices[model], [field]: decimal(value) } } });

  return (
    <div className="space-y-4">
      {data.models.keyConfigured === false && (
        <p className="rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-sm leading-6 text-danger">
          На сервере не задан ключ OpenAI (переменная OPENAI_API_KEY), поэтому кафе EDU AI не видят, даже если приложение доступно в каталоге.
        </p>
      )}
      <Card title="Тариф EDU AI"
        intro={<>Цена приложения считается от расхода на модели OpenAI: расход за месяц ÷ (1 − маржа). Базовая модель (чат, сопоставление) — <b>{data.models.main}</b>, для сложного (перечитывание накладных по картинке) — <b>{data.models.invoiceFallback}</b>.</>}>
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
            Курс: {when(data.rates?.rateAt)}{data.rates?.rateDate ? ` (курс Нацбанка на ${data.rates.rateDate})` : ''} · цены моделей: {when(data.rates?.pricesAt)}
          </p>
          {data.rates?.errors.map((message) => (
            <p key={message} className="mt-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs leading-5 text-text-primary">{message}</p>
          ))}
        </div>
        <div className="space-y-2">
          <div className="hidden grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))] gap-3 px-1 text-xs font-medium text-text-muted md:grid">
            <span>Модель</span><span>Ввод, $ за 1 млн токенов</span><span>Ввод из кеша, $</span><span>Запись в кеш, $</span><span>Вывод, $</span>
          </div>
          {Object.entries(form.prices).map(([model, value]) => (
            <div key={model} className="grid items-center gap-3 rounded-xl border border-border px-3 py-2.5 md:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))]">
              <span className="truncate text-sm font-medium text-text-primary">{model}</span>
              <input className="input h-9 w-full" inputMode="decimal" aria-label={`${model}: ввод, $ за 1 млн токенов`} disabled={form.autoRates} value={value.input} onChange={(event) => setPrice(model, 'input', event.target.value)} />
              <input className="input h-9 w-full" inputMode="decimal" aria-label={`${model}: ввод из кеша, $ за 1 млн токенов`} disabled={form.autoRates} value={value.cachedInput} onChange={(event) => setPrice(model, 'cachedInput', event.target.value)} />
              <input className="input h-9 w-full" inputMode="decimal" aria-label={`${model}: запись в кеш, $ за 1 млн токенов`} disabled={form.autoRates} value={value.cacheWrite} onChange={(event) => setPrice(model, 'cacheWrite', event.target.value)} />
              <input className="input h-9 w-full" inputMode="decimal" aria-label={`${model}: вывод, $ за 1 млн токенов`} disabled={form.autoRates} value={value.output} onChange={(event) => setPrice(model, 'output', event.target.value)} />
            </div>
          ))}
          <p className="text-xs leading-5 text-text-muted">Сверяйте с прайсом OpenAI: по этим ценам считается стоимость каждого вызова модели. Неизвестная модель считается по самой дорогой строке.</p>
        </div>

        <div className="ai-tariff-grid mt-5 grid gap-x-5 gap-y-3 md:grid-cols-2">
          <Field label="Курс, сом за 1 $" hint={form.autoRates ? 'Официальный курс Нацбанка КР, обновляется сам.' : 'С запасом на колебания: расход считается в долларах, цена — в сомах.'}>
            <input className="input h-9 w-full" inputMode="decimal" disabled={form.autoRates} value={form.usdRate} onChange={(event) => set({ usdRate: decimal(event.target.value) })} />
          </Field>
          <Field label="Маржа, %" hint="Доля цены, которая остаётся платформе после оплаты OpenAI.">
            <input className="input h-9 w-full" inputMode="numeric" value={form.marginPercent} onChange={(event) => set({ marginPercent: event.target.value.replace(/\D/g, '').slice(0, 2) })} />
          </Field>
          <Field label="Действий в месяц на «Базовом»" hint="Лимит плана «Базовый». Действие — один ответ помощника.">
            <input className="input h-9 w-full" inputMode="numeric" value={form.actionsPerMonth} onChange={(event) => set({ actionsPerMonth: event.target.value.replace(/\D/g, '').slice(0, 6) })} />
          </Field>
          <Field label="Действий в месяц на «Про»" hint="Больше действий — дороже: цена «Про» считается по той же формуле.">
            <input className="input h-9 w-full" inputMode="numeric" value={form.proActions} onChange={(event) => set({ proActions: event.target.value.replace(/\D/g, '').slice(0, 6) })} />
          </Field>
          {!form.autoPrice && (
            <Field label="Цена «Про» в месяц, сом" hint={`По расчёту — ${som(proRecommended)}.`}>
              <input className="input h-9 w-full" inputMode="decimal" value={form.proPrice} onChange={(event) => set({ proPrice: decimal(event.target.value) })} />
            </Field>
          )}
          <Field label="Действий в пробном периоде" hint={`Пробный период — ${data.product.trialDays} дней, один раз на заведение (срок меняется на вкладке «Оплата»).`}>
            <input className="input h-9 w-full" inputMode="numeric" value={form.trialActions} onChange={(event) => set({ trialActions: event.target.value.replace(/\D/g, '').slice(0, 6) })} />
          </Field>
          <Field label="Расчётный расход на действие, $"
            hint={average != null ? `Фактически за 30 дней: ${usd(average)} на действие.` : 'С запасом на накладные, которые читает резервная модель. Фактический расход появится ниже.'}>
            <input className="input h-9 w-full" inputMode="decimal" value={form.actionCostUsd} onChange={(event) => set({ actionCostUsd: decimal(event.target.value) })} />
          </Field>
          <div className="flex items-start pt-6">
            <label className="flex items-start gap-2 text-sm text-text-secondary">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={form.autoPrice} onChange={(event) => set({ autoPrice: event.target.checked })} />
              <span>Ставить цену в каталоге по расчёту<span className="block text-xs text-text-muted">Без галочки цена EDU AI меняется вручную на вкладке «Оплата».</span></span>
            </label>
          </div>
        </div>

        <p className="mt-5 text-sm font-semibold text-text-primary">«Базовый» · {actions || '—'} действий</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label="Расход на OpenAI за месяц" value={valid ? `${usd(monthUsd, 2)} · ${som(monthUsd * rate)}` : '—'} />
          <Fact label={form.autoPrice ? 'Цена для кафе в месяц' : 'Цена в каталоге (вручную)'} value={valid ? som(shownPrice) : '—'} tone={valid && shownPrice < price ? 'bad' : undefined} />
          <Fact label="Остаётся платформе, не меньше" value={valid && shownPrice > 0 ? `${som(shownPrice * margin / 100)} · ${margin}%` : '—'} tone="ok" />
          <Fact label="Предел расходов на кафе в месяц" value={valid ? usd(cap, 2) : '—'} />
        </div>
        <p className="mt-4 text-sm font-semibold text-text-primary">«Про» · {proActions || '—'} действий</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label="Расход на OpenAI за месяц" value={valid ? `${usd(proActions * cost, 2)} · ${som(proActions * cost * rate)}` : '—'} />
          <Fact label={form.autoPrice ? 'Цена для кафе в месяц' : 'Цена вручную'} value={valid ? som(proShown) : '—'} tone={valid && proShown < proRecommended ? 'bad' : undefined} />
          <Fact label="Остаётся платформе, не меньше" value={valid && proShown > 0 ? `${som(proShown * margin / 100)} · ${margin}%` : '—'} tone="ok" />
          <Fact label="Предел расходов на кафе в месяц" value={valid ? usd(proCap, 2) : '—'} />
        </div>
        {valid && !form.autoPrice && shownPrice < price && (
          <p className="mt-3 rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-sm leading-6 text-danger">
            Цена в каталоге ниже расчётной ({som(price)}). В минус платформа не уйдёт — предел расходов считается от цены, — но кафе упрётся в него раньше, чем израсходует {actions} действий.
          </p>
        )}
        {average != null && average > cost && (
          <p className="mt-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm leading-6 text-text-primary">
            Фактический расход на действие ({usd(average)}) выше расчётного ({usd(cost)}). Поднимите расчётный расход, иначе кафе будут упираться в предел расходов раньше лимита действий.
          </p>
        )}
        <p className="mt-3 text-xs leading-5 text-text-muted">
          Когда кафе израсходует лимит действий или предел расходов, новые запросы блокируются до следующего периода — убытка не возникает ни при каком наборе запросов.
          В пробном периоде предел расходов — {usd(num(form.trialActions) * cost, 2)}.
        </p>
        <div className="mt-4 flex justify-end">
          <button type="button" className="btn-primary btn-md" disabled={!valid || save.isPending}
            onClick={() => save.mutate(form.autoRates ? {
              proActionsPerMonth: proActions, proPriceMonthly: form.autoPrice ? null : num(form.proPrice),
              marginPercent: margin, actionsPerMonth: actions, trialActions: num(form.trialActions), actionCostUsd: cost, autoPrice: form.autoPrice, autoRates: true,
            } : {
              autoRates: false,
              proActionsPerMonth: proActions, proPriceMonthly: form.autoPrice ? null : num(form.proPrice),
              usdRate: rate, marginPercent: margin, actionsPerMonth: actions, trialActions: num(form.trialActions), actionCostUsd: cost, autoPrice: form.autoPrice,
              modelPrices: Object.fromEntries(Object.entries(form.prices).map(([model, value]) => [model,
                { input: num(value.input), cachedInput: num(value.cachedInput), cacheWrite: num(value.cacheWrite), output: num(value.output) }])),
            })}>
            {save.isPending ? 'Сохраняем…' : 'Сохранить тариф'}
          </button>
        </div>
      </Card>

      <Card title="Расход за 30 дней" intro="Каждый вызов модели записывается с числом токенов и стоимостью по ценам из тарифа.">
        <div className="grid gap-3 sm:grid-cols-3">
          <Fact label="Действий" value={data.last30Days.actions.toLocaleString('ru-RU')} />
          <Fact label="Расход на OpenAI" value={`${usd(data.last30Days.costUsd)} · ${som(data.last30Days.costUsd * data.tariff.usdRate)}`} />
          <Fact label="В среднем на действие" value={average != null ? usd(average) : '—'} tone={average != null && average > data.tariff.actionCostUsd ? 'bad' : undefined} />
        </div>
        {data.last30Days.models.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs text-text-muted">
                <tr><th className="py-2 pr-3 font-medium">Модель</th><th className="py-2 pr-3 font-medium">Для чего</th><th className="py-2 pr-3 text-right font-medium">Вызовов</th>
                  <th className="py-2 pr-3 text-right font-medium">Токены: ввод</th><th className="py-2 pr-3 text-right font-medium">из кеша</th><th className="py-2 pr-3 text-right font-medium">вывод</th><th className="py-2 text-right font-medium">Стоимость</th></tr>
              </thead>
              <tbody>
                {data.last30Days.models.map((row) => (
                  <tr key={`${row.model}|${row.purpose}`} className="border-t border-border tabular-nums">
                    <td className="py-2 pr-3 font-medium text-text-primary">{row.model}</td><td className="py-2 pr-3 text-text-secondary">{PURPOSE[row.purpose] ?? row.purpose}</td>
                    <td className="py-2 pr-3 text-right">{row.calls.toLocaleString('ru-RU')}</td><td className="py-2 pr-3 text-right">{row.inputTokens.toLocaleString('ru-RU')}</td>
                    <td className="py-2 pr-3 text-right">{row.cachedInputTokens.toLocaleString('ru-RU')}</td><td className="py-2 pr-3 text-right">{row.outputTokens.toLocaleString('ru-RU')}</td>
                    <td className="py-2 text-right">{usd(row.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="mt-4 text-sm text-text-muted">Запросов к моделям за 30 дней не было.</p>}
        {data.last30Days.cafes.length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="text-left text-xs text-text-muted">
                <tr><th className="py-2 pr-3 font-medium">Кафе</th><th className="py-2 pr-3 text-right font-medium">Действий</th><th className="py-2 pr-3 text-right font-medium">Вызовов моделей</th>
                  <th className="py-2 pr-3 text-right font-medium">Расход, $</th><th className="py-2 text-right font-medium">Расход, сом</th></tr>
              </thead>
              <tbody>
                {data.last30Days.cafes.map((row) => (
                  <tr key={row.cafeId} className="border-t border-border tabular-nums">
                    <td className="py-2 pr-3 font-medium text-text-primary">{row.name}</td><td className="py-2 pr-3 text-right">{row.actions}</td><td className="py-2 pr-3 text-right">{row.modelCalls}</td>
                    <td className="py-2 pr-3 text-right">{usd(row.costUsd)}</td><td className="py-2 text-right">{som(row.costSom)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
