import { useRef, useState, type ReactNode } from 'react';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { readAsDataUrl } from '@/lib/image';
import { useNotifications } from '@/store/notifications';
import { monthlyPrice } from '../settings/billing/billing-format';
import {
  useBillingCatalog, useBillingCatalogActions, usePlatformBillingSettings, useUpdatePlatformBillingSettings,
  type PlatformBillingProduct, type PlatformBillingSettings,
} from './api';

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

const priceInput = (value: string) => value.replace(',', '.').replace(/[^\d.]/g, '');

/** Вкладка «Оплата»: каталог доп. продуктов с ценами и реквизиты, которые кафе видят в окне «Оплатить». */
export function BillingCatalogPage() {
  return (
    <div className="space-y-4">
      <CatalogCard />
      <SettingsCard />
    </div>
  );
}

function Card({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="text-lg font-bold text-text-primary">{title}</h2>
      {intro && <p className="mt-1 text-sm text-text-muted">{intro}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Loading({ query }: { query: { isPending: boolean; isError: boolean; error: unknown } }) {
  if (query.isPending) return <div className="flex justify-center py-8 text-primary"><Spinner className="h-6 w-6" /></div>;
  return <p className="rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-sm text-danger">{apiError(query.error)}</p>;
}

function CatalogCard() {
  const catalog = useBillingCatalog();
  const [adding, setAdding] = useState(false);
  return (
    <Card title="Дополнительные продукты"
      intro="Цена в месяц в сомах; 0 — бесплатно. Платный продукт попадает в счета кафе, где он подключён, после пробного периода. «Скоро» — виден кафе, но не подключается.">
      {!catalog.data ? <Loading query={catalog} /> : (
        <div className="space-y-2">
          <div className="hidden grid-cols-[minmax(0,1.6fr)_9rem_7rem_6rem_auto] gap-3 px-3 text-xs font-medium text-text-muted md:grid">
            <span>Продукт</span><span>Цена</span><span>Пробный, дней</span><span>Доступен</span><span />
          </div>
          {catalog.data.map((product) => <ProductRow key={`${product.id}|${product.priceMonthly}|${product.trialDays}|${product.isAvailable}|${product.name}`} product={product} />)}
          {adding ? <NewProduct onDone={() => setAdding(false)} /> : (
            <button type="button" className="btn-secondary btn-md" onClick={() => setAdding(true)}>+ Добавить продукт</button>
          )}
        </div>
      )}
    </Card>
  );
}

function ProductRow({ product }: { product: PlatformBillingProduct }) {
  const { update } = useBillingCatalogActions();
  const act = useAct();
  const initial = { name: product.name, price: String(Number(product.priceMonthly)), trialDays: String(product.trialDays), isAvailable: product.isAvailable };
  const [form, setForm] = useState(initial);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  return (
    <div className="grid items-center gap-3 rounded-xl border border-border px-3 py-2.5 md:grid-cols-[minmax(0,1.6fr)_9rem_7rem_6rem_auto]">
      <div className="min-w-0">
        <input className="input h-9 w-full" value={form.name} maxLength={80} aria-label="Название" onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <p className="mt-1 truncate text-xs text-text-muted">
          {product.code}{product.appKey ? ` · приложение «${product.appKey}»` : ''} · сейчас {monthlyPrice(product.priceMonthly).toLowerCase()}
          {product.cafesWithSettings ? ` · у ${product.cafesWithSettings} кафе свои настройки` : ''}
        </p>
      </div>
      <span className="relative inline-flex">
        <input className="input h-9 w-full pr-12" inputMode="decimal" aria-label="Цена в месяц" value={form.price} onChange={(e) => setForm({ ...form, price: priceInput(e.target.value) })} />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-text-muted">с/мес</span>
      </span>
      <input className="input h-9 w-full" inputMode="numeric" aria-label="Пробный период, дней" value={form.trialDays}
        onChange={(e) => setForm({ ...form, trialDays: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
      <label className="flex items-center gap-2 text-sm text-text-secondary">
        <input type="checkbox" className="h-4 w-4 accent-primary" checked={form.isAvailable} onChange={(e) => setForm({ ...form, isAvailable: e.target.checked })} />
        {form.isAvailable ? 'Да' : 'Скоро'}
      </label>
      <button type="button" className="btn-primary btn-md h-9" disabled={!dirty || !form.name.trim() || update.isPending}
        onClick={() => void act(() => update.mutateAsync({
          id: product.id, name: form.name.trim(), priceMonthly: Number(form.price || 0), trialDays: Number(form.trialDays || 0), isAvailable: form.isAvailable,
        }), `«${form.name.trim()}» сохранён`)}>
        Сохранить
      </button>
    </div>
  );
}

function NewProduct({ onDone }: { onDone: () => void }) {
  const { create } = useBillingCatalogActions();
  const act = useAct();
  const [form, setForm] = useState({ code: '', name: '', description: '', price: '', trialDays: '14', isAvailable: false });
  const ready = /^[a-z][a-z0-9_]{1,39}$/.test(form.code) && form.name.trim().length >= 2;
  return (
    <div className="rounded-xl border border-dashed border-border p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-text-secondary">Код</span>
          <input className="input h-9 w-full" value={form.code} placeholder="edu_ai_pro" onChange={(e) => setForm({ ...form, code: e.target.value.toLowerCase() })} />
          <span className="mt-1 block text-xs text-text-muted">Латиница, цифры и «_». Потом не меняется.</span>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-text-secondary">Название</span>
          <input className="input h-9 w-full" value={form.name} maxLength={80} placeholder="Программа лояльности" onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label className="block text-sm sm:col-span-2">
          <span className="mb-1 block font-medium text-text-secondary">Описание</span>
          <input className="input h-9 w-full" value={form.description} maxLength={300} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-text-secondary">Цена в месяц, с</span>
          <input className="input h-9 w-full" inputMode="decimal" value={form.price} placeholder="0" onChange={(e) => setForm({ ...form, price: priceInput(e.target.value) })} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-text-secondary">Пробный период, дней</span>
          <input className="input h-9 w-full" inputMode="numeric" value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
        </label>
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm text-text-secondary">
        <input type="checkbox" className="h-4 w-4 accent-primary" checked={form.isAvailable} onChange={(e) => setForm({ ...form, isAvailable: e.target.checked })} />
        Уже доступен кафе (иначе «Скоро»)
      </label>
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn-primary btn-md" disabled={!ready || create.isPending}
          onClick={async () => {
            const ok = await act(() => create.mutateAsync({
              code: form.code, name: form.name.trim(), description: form.description.trim() || undefined,
              priceMonthly: Number(form.price || 0), trialDays: Number(form.trialDays || 0), isAvailable: form.isAvailable,
            }), 'Продукт добавлен');
            if (ok) onDone();
          }}>
          Добавить
        </button>
        <button type="button" className="btn-ghost btn-md" onClick={onDone}>Отмена</button>
      </div>
    </div>
  );
}

const TEXT_FIELDS: { key: keyof PlatformBillingSettings; label: string; placeholder: string }[] = [
  { key: 'recipientName', label: 'Получатель', placeholder: 'ОсОО «EDU POS»' },
  { key: 'recipientInn', label: 'ИНН получателя', placeholder: '01234567890123' },
  { key: 'bankName', label: 'Банк', placeholder: 'ОАО «MBank»' },
  { key: 'bankBik', label: 'БИК', placeholder: '103001' },
  { key: 'bankAccount', label: 'Расчётный счёт', placeholder: '1030120000000000' },
  { key: 'managerName', label: 'Менеджер', placeholder: 'Эльдар' },
  { key: 'managerPhone', label: 'Телефон менеджера', placeholder: '+996 700 123 456' },
];

function SettingsCard() {
  const settings = usePlatformBillingSettings();
  return (
    <Card title="Реквизиты для оплаты"
      intro="Их видит владелец кафе в окне «Оплатить» и в печатном счёте. Онлайн-оплаты нет: после перевода отметьте счёт оплаченным в карточке кафе.">
      {!settings.data ? <Loading query={settings} /> : <SettingsForm key={JSON.stringify(settings.data)} data={settings.data} />}
    </Card>
  );
}

function SettingsForm({ data }: { data: PlatformBillingSettings }) {
  const update = useUpdatePlatformBillingSettings();
  const act = useAct();
  const push = useNotifications((s) => s.push);
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState(data);
  const dirty = JSON.stringify(form) !== JSON.stringify(data);

  async function pickQr(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      push({ message: 'QR-код: PNG, JPG или WEBP до 2 МБ', type: 'error', at: new Date().toISOString() });
      return;
    }
    setForm({ ...form, qrImage: await readAsDataUrl(file) });
  }

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        {TEXT_FIELDS.map((field) => (
          <label key={field.key} className="block text-sm">
            <span className="mb-1 block font-medium text-text-secondary">{field.label}</span>
            <input className="input h-9 w-full" value={(form[field.key] as string | null) ?? ''} placeholder={field.placeholder}
              onChange={(e) => setForm({ ...form, [field.key]: e.target.value })} />
          </label>
        ))}
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-text-secondary">Срок оплаты счёта, дней</span>
          <input className="input h-9 w-full" inputMode="numeric" value={String(form.dueDays)}
            onChange={(e) => setForm({ ...form, dueDays: Math.min(60, Number(e.target.value.replace(/\D/g, '') || 0)) })} />
        </label>
        <label className="block text-sm sm:col-span-2">
          <span className="mb-1 block font-medium text-text-secondary">Подсказка в окне «Оплатить»</span>
          <textarea className="input min-h-[72px] w-full py-2" value={form.paymentNote ?? ''} maxLength={500}
            placeholder="Например: переведите по QR и отправьте чек менеджеру в WhatsApp"
            onChange={(e) => setForm({ ...form, paymentNote: e.target.value })} />
        </label>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <div className="grid h-28 w-28 place-items-center overflow-hidden rounded-xl border border-border bg-white">
          {form.qrImage ? <img src={form.qrImage} alt="QR для оплаты" className="h-full w-full object-contain" /> : <span className="px-2 text-center text-xs text-text-muted">QR не загружен</span>}
        </div>
        <div className="flex flex-col gap-2">
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-label="Загрузить QR-код" onChange={(e) => void pickQr(e)} />
          <button type="button" className="btn-secondary btn-md" onClick={() => fileRef.current?.click()}>{form.qrImage ? 'Заменить QR-код' : 'Загрузить QR-код'}</button>
          {form.qrImage && <button type="button" className="btn-ghost btn-md text-danger" onClick={() => setForm({ ...form, qrImage: null })}>Убрать QR-код</button>}
        </div>
      </div>
      <div className="mt-4">
        <button type="button" className="btn-primary btn-md" disabled={!dirty || form.dueDays < 1 || update.isPending}
          onClick={() => void act(() => update.mutateAsync(form), 'Реквизиты сохранены')}>
          {update.isPending ? 'Сохраняем…' : 'Сохранить'}
        </button>
      </div>
    </div>
  );
}
