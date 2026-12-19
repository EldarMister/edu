import { useState, type ReactNode } from 'react';
import { DatePicker } from '@/components/DatePicker';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useNotifications } from '@/store/notifications';
import type { BillingInvoice, BillingProduct, Ownership } from '../settings/billing/billing-api';
import {
  OWNERSHIP_LABEL, PLAN_STATE, PRODUCT_STATE, dateInputValue, endOfDayIso, invoiceStatus, monthlyPrice, monthsLabel,
  periodLabel, printBillingInvoice, shortDate,
} from '../settings/billing/billing-format';
import { BillingBadge } from '../settings/billing/BillingPage';
import '../settings/billing/billing.css';
import { useCafeBilling, useCafeBillingActions, type PlatformCafe, type PlatformCafeBilling } from './api';

const today = () => dateInputValue(new Date().toISOString());
const inDays = (days: number) => dateInputValue(new Date(Date.now() + days * 86_400_000).toISOString());

function useAct() {
  const push = useNotifications((s) => s.push);
  return async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      push({ message: ok, type: 'success', at: new Date().toISOString() });
      return true;
    } catch (e) {
      push({ message: apiError(e), type: 'error', at: new Date().toISOString() });
      return false;
    }
  };
}

/** «Оплата и тариф» кафе: вид владения, тариф, доп. продукты и счета. Онлайн-оплаты нет — счёт отмечают вручную. */
export function CafeBillingModal({ cafe, onClose }: { cafe: PlatformCafe; onClose: () => void }) {
  const billing = useCafeBilling(cafe.id);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <div className="modal-backdrop animate-fade-in" onClick={onClose} />
      <div className="animate-card-pop relative z-10 max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-card p-5 shadow-soft">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[17px] font-semibold text-text-primary">Оплата и тариф · {cafe.name}</h3>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="text-text-muted hover:text-text-secondary">✕</button>
        </div>
        {billing.isPending ? (
          <div className="flex justify-center py-12 text-primary"><Spinner className="h-6 w-6" /></div>
        ) : billing.isError || !billing.data ? (
          <p className="mt-4 rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-sm text-danger">{apiError(billing.error)}</p>
        ) : (
          <>
            <PlanSection key={`${billing.data.ownership}|${billing.data.plan.name}|${billing.data.plan.price}|${billing.data.plan.trialEndsAt}`} cafeId={cafe.id} data={billing.data} />
            <ProductsSection cafeId={cafe.id} data={billing.data} />
            <InvoicesSection cafeId={cafe.id} data={billing.data} />
          </>
        )}
      </div>
    </div>
  );
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="mt-5 border-t border-border pt-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-text-primary">{title}</p>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-text-secondary">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-text-muted">{hint}</span>}
    </label>
  );
}

function Radio({ checked, onChange, title, text }: { checked: boolean; onChange: () => void; title: string; text: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg px-1 py-1.5 hover:bg-background">
      <input type="radio" className="mt-0.5 h-4 w-4 accent-primary" checked={checked} onChange={onChange} />
      <span className="text-sm">
        <span className="font-medium text-text-primary">{title}</span>
        <span className="block text-xs text-text-muted">{text}</span>
      </span>
    </label>
  );
}

function SomInput({ value, onChange, placeholder, className = 'w-40' }: { value: string; onChange: (value: string) => void; placeholder?: string; className?: string }) {
  return (
    <span className={`relative inline-flex ${className}`}>
      <input className="input h-9 w-full pr-12" inputMode="decimal" value={value} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-text-muted">с/мес</span>
    </span>
  );
}

function PlanSection({ cafeId, data }: { cafeId: string; data: PlatformCafeBilling }) {
  const { plan } = useCafeBillingActions(cafeId);
  const act = useAct();
  const initial = {
    ownership: data.ownership,
    planName: data.plan.name,
    planPrice: data.plan.price ? String(Number(data.plan.price)) : '',
    trialEndsAt: dateInputValue(data.plan.trialEndsAt),
  };
  const [form, setForm] = useState(initial);
  const [dateValid, setDateValid] = useState(true);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const lifetime = form.ownership === 'lifetime';
  const state = PLAN_STATE[data.plan.state];

  const save = () => act(() => plan.mutateAsync({
    ownership: form.ownership,
    planName: form.planName,
    ...(lifetime ? {} : { planPrice: Number(form.planPrice || 0) }),
    trialEndsAt: form.trialEndsAt ? endOfDayIso(form.trialEndsAt) : null,
  }), 'Тариф сохранён');

  return (
    <Section title="Тариф" aside={<BillingBadge tone={state.tone}>{state.label}</BillingBadge>}>
      <div className="space-y-1">
        {(['subscription', 'lifetime'] as Ownership[]).map((ownership) => (
          <Radio key={ownership} checked={form.ownership === ownership} onChange={() => set('ownership', ownership)}
            title={OWNERSHIP_LABEL[ownership]}
            text={ownership === 'subscription'
              ? 'Платит каждый месяц за основной тариф и платные дополнительные продукты'
              : 'Основной тариф выкуплен и не оплачивается; платные дополнительные продукты — каждый месяц'} />
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <Field label="Тариф">
          <input className="input h-9 w-48" value={form.planName} maxLength={80} placeholder="Стандарт" onChange={(e) => set('planName', e.target.value)} />
        </Field>
        {!lifetime && (
          <Field label="Цена в месяц">
            <SomInput value={form.planPrice} onChange={(value) => set('planPrice', value)} placeholder="0" />
          </Field>
        )}
        {!lifetime && (
          <Field label="Пробный период до">
            <DatePicker className="input h-9 w-40 px-2.5" value={form.trialEndsAt} onChange={(value) => set('trialEndsAt', value)} onValidityChange={setDateValid} />
          </Field>
        )}
        <button type="button" className="btn-primary btn-md h-9" disabled={!dirty || !dateValid || plan.isPending} onClick={() => void save()}>
          {plan.isPending ? 'Сохраняем…' : 'Сохранить'}
        </button>
      </div>
      <p className="mt-2 text-xs text-text-muted">
        {lifetime
          ? 'В кабинете кафе: «Лицензия навсегда» без суммы. Авто-приостановка по «оплачено до» не действует.'
          : `Оплачено до: ${shortDate(data.plan.paidUntil)}. Дату продлевает оплаченный счёт с тарифом.`}
      </p>
    </Section>
  );
}

function ProductsSection({ cafeId, data }: { cafeId: string; data: PlatformCafeBilling }) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <Section title="Дополнительные продукты">
      <div className="divide-y divide-border rounded-xl border border-border">
        {data.products.map((product) => (
          <div key={product.id} className="px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                <span className="font-medium text-text-primary">{product.name}</span>
                <BillingBadge tone={PRODUCT_STATE[product.state].tone}>{PRODUCT_STATE[product.state].label}</BillingBadge>
                {product.state === 'trial' && <span className="text-xs text-text-muted">до {shortDate(product.trialEndsAt)}</span>}
                {product.customPrice != null && <span className="text-xs text-text-muted">своя цена</span>}
              </span>
              <span className="flex items-center gap-3 text-sm">
                <span className="tabular-nums text-text-secondary">{monthlyPrice(product.price)}</span>
                <button type="button" className="font-medium text-primary hover:underline" onClick={() => setEditing(editing === product.id ? null : product.id)}>
                  {editing === product.id ? 'Свернуть' : 'Изменить'}
                </button>
              </span>
            </div>
            {editing === product.id && <ProductEditor cafeId={cafeId} product={product} onDone={() => setEditing(null)} />}
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-text-muted">
        Приложения (QR-меню, онлайн-меню, Atlas, табло) подключаются у кафе сами — здесь только статус для счёта и своя цена.
        Цены каталога меняются во вкладке «Оплата».
      </p>
    </Section>
  );
}

type ProductMode = 'auto' | 'active' | 'trial' | 'disabled';

function ProductEditor({ cafeId, product, onDone }: { cafeId: string; product: BillingProduct; onDone: () => void }) {
  const actions = useCafeBillingActions(cafeId);
  const act = useAct();
  const initialMode: ProductMode = !product.overridden ? 'auto'
    : product.state === 'disabled' ? 'disabled' : product.state === 'trial' || product.state === 'trial_ended' ? 'trial' : 'active';
  const [mode, setMode] = useState<ProductMode>(initialMode);
  const [price, setPrice] = useState(product.customPrice != null ? String(Number(product.customPrice)) : '');
  const [trialEnd, setTrialEnd] = useState(dateInputValue(product.trialEndsAt) || inDays(product.trialDays || 14));
  const [dateValid, setDateValid] = useState(true);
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

  return (
    <div className="mt-2 rounded-lg bg-background p-3">
      <div className="grid gap-1 sm:grid-cols-2">
        {modes.map((item) => (
          <Radio key={item.key} checked={mode === item.key} onChange={() => setMode(item.key)} title={item.title} text={item.text} />
        ))}
      </div>
      {mode !== 'auto' && (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Field label="Своя цена" hint={`Пусто — цена каталога: ${monthlyPrice(product.catalogPrice)}`}>
            <SomInput value={price} onChange={setPrice} placeholder={String(Number(product.catalogPrice))} />
          </Field>
          {mode === 'trial' && (
            <Field label="Пробный период до">
              <DatePicker className="input h-9 w-40 px-2.5" value={trialEnd} onChange={setTrialEnd} onValidityChange={setDateValid} />
            </Field>
          )}
        </div>
      )}
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn-primary btn-md" disabled={busy || (mode === 'trial' && (!trialEnd || !dateValid))} onClick={() => void save()}>
          {busy ? 'Сохраняем…' : 'Сохранить'}
        </button>
        <button type="button" className="btn-ghost btn-md" onClick={onDone}>Отмена</button>
      </div>
    </div>
  );
}

function InvoicesSection({ cafeId, data }: { cafeId: string; data: PlatformCafeBilling }) {
  const actions = useCafeBillingActions(cafeId);
  const act = useAct();
  const push = useNotifications((s) => s.push);
  const [months, setMonths] = useState(1);
  const [dueDate, setDueDate] = useState(inDays(data.payment.dueDays));
  const [dueValid, setDueValid] = useState(true);
  const [customTitle, setCustomTitle] = useState('');
  const [customAmount, setCustomAmount] = useState('');
  const [comment, setComment] = useState('');
  const custom = customTitle.trim() && Number(customAmount) > 0 ? Number(customAmount) : 0;
  const total = Number(data.nextInvoice.total) * months + custom;

  async function create() {
    const ok = await act(() => actions.createInvoice.mutateAsync({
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

  function print(invoice: BillingInvoice) {
    if (!printBillingInvoice(invoice, { cafeName: data.cafe.name, payer: data.payer, payment: data.payment })) {
      push({ message: 'Браузер не открыл окно счёта', type: 'error', at: new Date().toISOString() });
    }
  }

  return (
    <Section title="Счета">
      <div className="rounded-xl border border-border p-3">
        <p className="text-sm font-medium text-text-primary">Новый счёт</p>
        {data.nextInvoice.lines.length ? (
          <ul className="mt-2 space-y-1 text-sm">
            {data.nextInvoice.lines.map((line) => (
              <li key={`${line.kind}-${line.title}`} className="flex justify-between gap-3">
                <span className="text-text-secondary">{line.title}</span>
                <span className="tabular-nums text-text-primary">{money(Number(line.unitPrice) * months)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-text-muted">
            {data.ownership === 'lifetime'
              ? 'У лицензии навсегда в счёт идут только платные доп. продукты — сейчас их нет.'
              : 'Цена тарифа 0 и платных доп. продуктов нет. Можно выставить разовую позицию.'}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Field label="Период">
            <select className="input h-9 w-36" value={months} onChange={(e) => setMonths(Number(e.target.value))}>
              {[1, 2, 3, 6, 12].map((value) => <option key={value} value={value}>{monthsLabel(value)}</option>)}
            </select>
          </Field>
          <Field label="Оплатить до">
            <DatePicker className="input h-9 w-40 px-2.5" value={dueDate} onChange={setDueDate} onValidityChange={setDueValid} />
          </Field>
          <Field label="Разовая позиция">
            <input className="input h-9 w-52" value={customTitle} maxLength={200} placeholder="Установка и обучение" onChange={(e) => setCustomTitle(e.target.value)} />
          </Field>
          <Field label="Сумма">
            <span className="relative inline-flex w-32">
              <input className="input h-9 w-full pr-7" inputMode="decimal" value={customAmount} placeholder="0"
                onChange={(e) => setCustomAmount(e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-text-muted">с</span>
            </span>
          </Field>
        </div>
        <div className="mt-3">
          <Field label="Комментарий в счёте">
            <input className="input h-9 w-full" value={comment} maxLength={500} placeholder="Необязательно" onChange={(e) => setComment(e.target.value)} />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-text-secondary">Итого: <b className="tabular-nums text-text-primary">{money(total)}</b></span>
          <button type="button" className="btn-primary btn-md" disabled={total <= 0 || !dueValid || !dueDate || actions.createInvoice.isPending} onClick={() => void create()}>
            {actions.createInvoice.isPending ? 'Выставляем…' : 'Выставить счёт'}
          </button>
        </div>
      </div>

      <div className="mt-3 space-y-2">
        {data.invoices.length === 0 && <p className="text-sm text-text-muted">Счетов пока нет.</p>}
        {data.invoices.map((invoice) => <InvoiceRow key={invoice.id} cafeId={cafeId} invoice={invoice} onPrint={() => print(invoice)} />)}
      </div>
    </Section>
  );
}

function InvoiceRow({ cafeId, invoice, onPrint }: { cafeId: string; invoice: BillingInvoice; onPrint: () => void }) {
  const actions = useCafeBillingActions(cafeId);
  const act = useAct();
  const [mode, setMode] = useState<'pay' | 'cancel' | null>(null);
  const [paidAt, setPaidAt] = useState(today());
  const [paidValid, setPaidValid] = useState(true);
  const [note, setNote] = useState('');
  const status = invoiceStatus(invoice);
  const pending = invoice.status === 'pending';

  return (
    <div className="rounded-xl border border-border px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
          <b className="text-text-primary">№ {invoice.number}</b>
          <BillingBadge tone={status.tone}>{status.label}</BillingBadge>
          <span className="text-text-muted">{periodLabel(invoice.periodStart, invoice.periodEnd)}</span>
        </span>
        <span className="flex items-center gap-3 text-sm">
          <b className="tabular-nums text-text-primary">{money(invoice.total)}</b>
          <button type="button" className="font-medium text-primary hover:underline" onClick={onPrint}>Печать</button>
        </span>
      </div>
      <p className="mt-1 text-xs text-text-muted">
        {invoice.lines.map((line) => line.title).join(', ')}
        {' · '}
        {invoice.status === 'paid' ? `оплачен ${shortDate(invoice.paidAt)}${invoice.paymentNote ? ` (${invoice.paymentNote})` : ''}`
          : invoice.status === 'cancelled' ? `отменён ${shortDate(invoice.cancelledAt)}` : `оплатить до ${shortDate(invoice.dueDate)}`}
      </p>
      {pending && !mode && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="btn-secondary btn-md h-9" onClick={() => setMode('pay')}>Отметить оплаченным</button>
          <button type="button" className="btn-ghost btn-md h-9 text-danger" onClick={() => setMode('cancel')}>Отменить счёт</button>
        </div>
      )}
      {pending && mode === 'pay' && (
        <div className="mt-2 flex flex-wrap items-end gap-3 rounded-lg bg-background p-3">
          <Field label="Дата оплаты">
            <DatePicker className="input h-9 w-40 px-2.5" value={paidAt} onChange={setPaidAt} onValidityChange={setPaidValid} />
          </Field>
          <Field label="Как оплачено">
            <input className="input h-9 w-56" value={note} maxLength={300} placeholder="Перевод на счёт, наличные…" onChange={(e) => setNote(e.target.value)} />
          </Field>
          <button type="button" className="btn-primary btn-md h-9" disabled={!paidAt || !paidValid || actions.pay.isPending}
            onClick={() => void act(() => actions.pay.mutateAsync({ invoiceId: invoice.id, paidAt: endOfDayIso(paidAt), note: note.trim() || undefined }), `Счёт № ${invoice.number} оплачен`)}>
            {actions.pay.isPending ? 'Сохраняем…' : 'Оплачен'}
          </button>
          <button type="button" className="btn-ghost btn-md h-9" onClick={() => setMode(null)}>Отмена</button>
        </div>
      )}
      {pending && mode === 'cancel' && (
        <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-danger/5 p-3 text-sm">
          <span className="text-danger">Отменить счёт № {invoice.number}? Кафе перестанет его видеть.</span>
          <button type="button" className="btn-md h-9 rounded-lg bg-danger px-4 font-semibold text-white hover:bg-danger/90 disabled:opacity-50" disabled={actions.cancel.isPending}
            onClick={() => void act(() => actions.cancel.mutateAsync(invoice.id), `Счёт № ${invoice.number} отменён`)}>
            Отменить счёт
          </button>
          <button type="button" className="btn-ghost btn-md h-9" onClick={() => setMode(null)}>Не отменять</button>
        </div>
      )}
    </div>
  );
}
