import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from '@/components/Modal';
import { apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { IconImport } from '../../admin/components/icons';
import { WorkspaceHeaderTitle } from '../../admin/pages/WorkspaceHeader';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection } from '../SettingsLayout';
import {
  useBillingInvoices, useBillingOverview, useUpdateBillingPayer,
  type BillingInvoice, type BillingOverview, type BillingPayer, type BillingProduct,
} from './billing-api';
import {
  OWNERSHIP_LABEL, PLAN_STATE, PRODUCT_STATE, invoiceStatus, longDate, monthlyPrice, periodLabel, printBillingInvoice,
  shortDate, type BillingTone,
} from './billing-format';
import '../../admin/pages/qr/qr-admin.css';
import './billing.css';

export type BillingTab = 'overview' | 'subscriptions' | 'invoices' | 'settings';

export const BILLING_TABS: { key: BillingTab; label: string }[] = [
  { key: 'overview', label: 'Обзор' },
  { key: 'subscriptions', label: 'Подписки' },
  { key: 'invoices', label: 'Оплаченные счета' },
  { key: 'settings', label: 'Настройки' },
];

export function asBillingTab(value: string | null): BillingTab {
  return BILLING_TABS.find(({ key }) => key === value)?.key ?? 'overview';
}

/**
 * «Настройки → Оплата подписки» (только владелец): счёт к оплате, тариф и доп. продукты, оплаченные счета
 * и плательщик в счетах. Онлайн-оплаты нет: «Оплатить» показывает реквизиты и QR, счёт отмечает менеджер.
 */
export function BillingPage({ tab, onTab }: { tab: BillingTab; onTab: (tab: BillingTab) => void }) {
  const t = useT();
  const overview = useBillingOverview();
  return (
    <div className="qr-admin billing">
      <WorkspaceHeaderTitle>
        <div className="qr-head">
          <h1>{t('Оплата подписки')}</h1>
          <nav className="qr-tabs billing-tabs" aria-label={t('Разделы оплаты подписки')}>
            {BILLING_TABS.map((item) => (
              <button key={item.key} type="button" aria-current={item.key === tab ? 'page' : undefined} onClick={() => onTab(item.key)}>
                {t(item.label)}
              </button>
            ))}
          </nav>
        </div>
      </WorkspaceHeaderTitle>
      <SettingsGate query={overview}>
        {() => overview.data && (
          <>
            {tab === 'overview' && <BillingOverviewTab data={overview.data} onTab={onTab} />}
            {tab === 'subscriptions' && <BillingSubscriptionsTab data={overview.data} />}
            {tab === 'invoices' && <BillingInvoicesTab data={overview.data} />}
            {tab === 'settings' && <BillingSettingsTab key={JSON.stringify(overview.data.payer)} payer={overview.data.payer} />}
          </>
        )}
      </SettingsGate>
    </div>
  );
}

export function BillingBadge({ tone, children }: { tone: BillingTone; children: React.ReactNode }) {
  return <span className="billing-badge" data-tone={tone}>{children}</span>;
}

function usePrintInvoice(data: BillingOverview) {
  const t = useT();
  const push = useNotifications((state) => state.push);
  return (invoice: BillingInvoice) => {
    if (!printBillingInvoice(invoice, { cafeName: data.cafe.name, payer: data.payer, payment: data.payment })) {
      push({ message: t('Браузер не открыл окно счёта. Разрешите всплывающие окна для этого сайта.'), type: 'error', at: new Date().toISOString() });
    }
  };
}

// ---------- Обзор ----------

function BillingOverviewTab({ data, onTab }: { data: BillingOverview; onTab: (tab: BillingTab) => void }) {
  return (
    <div className="billing-overview">
      <InvoiceCard data={data} />
      <SubscriptionsCard data={data} onDetails={() => onTab('subscriptions')} />
    </div>
  );
}

function InvoiceCard({ data }: { data: BillingOverview }) {
  const t = useT();
  const invoice = data.currentInvoice;
  const [details, setDetails] = useState(false);
  const [paying, setPaying] = useState(false);
  const print = usePrintInvoice(data);

  if (!invoice) return <NoInvoiceCard data={data} />;
  const status = invoiceStatus(invoice);
  const pending = invoice.status === 'pending';
  return (
    <section className="billing-card" aria-labelledby="billing-invoice-title">
      <div className="billing-card-head">
        <h2 id="billing-invoice-title">{t('Счёт')} {invoice.number}</h2>
        <BillingBadge tone={status.tone}>{t(status.label)}</BillingBadge>
      </div>
      <p className="billing-due" data-tone={invoice.overdue ? 'danger' : undefined}>
        {pending ? `${t('Оплатить до')} ${longDate(invoice.dueDate)}` : `${t('Оплачен')} ${longDate(invoice.paidAt)}`}
      </p>
      <button type="button" className="billing-link billing-details-toggle" aria-expanded={details} onClick={() => setDetails((open) => !open)}>
        {t('Детали счёта')}
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {details && <InvoiceDetails invoice={invoice} />}
      <div className="billing-total">
        <span>{t(pending ? 'К оплате' : 'Оплачено')}</span>
        <b>{money(invoice.total)}</b>
      </div>
      <div className="billing-actions">
        {pending && <button type="button" className="btn-primary btn-md" onClick={() => setPaying(true)}>{t('Оплатить')}</button>}
        <button type="button" className="btn-secondary btn-md billing-download" onClick={() => print(invoice)}>
          <IconImport className="h-4 w-4" />
          {t('Скачать счёт')}
        </button>
      </div>
      {data.pendingCount > 1 && (
        <p className="settings-hint">{t('Всего неоплаченных счетов')}: {data.pendingCount} {t('на')} {money(data.pendingTotal)}</p>
      )}
      <PayInvoiceModal open={paying} invoice={invoice} data={data} onClose={() => setPaying(false)} onPrint={() => print(invoice)} />
    </section>
  );
}

function InvoiceDetails({ invoice }: { invoice: BillingInvoice }) {
  const t = useT();
  return (
    <div className="billing-details">
      <dl className="billing-facts">
        <div><dt>{t('Период')}</dt><dd>{periodLabel(invoice.periodStart, invoice.periodEnd)}</dd></div>
        <div><dt>{t('Выставлен')}</dt><dd>{longDate(invoice.issuedAt)}</dd></div>
        {invoice.paymentNote && <div><dt>{t('Оплата')}</dt><dd>{invoice.paymentNote}</dd></div>}
      </dl>
      <table className="billing-lines">
        <tbody>
          {invoice.lines.map((line) => (
            <tr key={line.id}>
              <td>
                {line.title}
                {line.kind !== 'custom' && <span>{line.months} {t('мес.')} × {money(line.unitPrice)}</span>}
              </td>
              <td>{money(line.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {invoice.comment && <p className="settings-hint">{invoice.comment}</p>}
    </div>
  );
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
    text = `${t('Идёт пробный период до')} ${longDate(data.plan.trialEndsAt)}. ${t('Счёт придёт перед его окончанием.')}`;
  } else if (!monthly) {
    text = t('Сейчас платить не за что: стоимость тарифа ещё не назначена, а подключённые продукты бесплатные.');
  } else if (data.plan.paidUntil) {
    text = `${t('Подписка оплачена до')} ${longDate(data.plan.paidUntil)}. ${t('Следующий счёт придёт перед этой датой')}: ${money(data.monthlyTotal)} ${t('в месяц')}.`;
  } else {
    text = `${t('Счёт придёт перед началом периода')}: ${money(data.monthlyTotal)} ${t('в месяц')}.`;
  }
  return (
    <section className="billing-card" aria-labelledby="billing-invoice-title">
      <div className="billing-card-head">
        <h2 id="billing-invoice-title">{t('Счетов к оплате нет')}</h2>
        <BillingBadge tone="success">{t('Нет долгов')}</BillingBadge>
      </div>
      <p className="billing-due">{text}</p>
      <div className="billing-total">
        <span>{t('К оплате')}</span>
        <b>{money(0)}</b>
      </div>
    </section>
  );
}

function SubscriptionsCard({ data, onDetails }: { data: BillingOverview; onDetails: () => void }) {
  const t = useT();
  const lifetime = data.ownership === 'lifetime';
  const plan = PLAN_STATE[data.plan.state];
  const connected = data.products.filter((product) => product.connected || product.state === 'disabled');
  return (
    <section className="billing-card" aria-labelledby="billing-subscriptions-title">
      <div className="billing-card-head">
        <h2 id="billing-subscriptions-title">{t('Подписки')}</h2>
        <button type="button" className="billing-link" onClick={onDetails}>{t('Детали')}</button>
      </div>
      <div className="billing-row billing-row--main">
        <span className="billing-row-name"><b>{data.plan.product}</b><BillingBadge tone={plan.tone}>{t(plan.label)}</BillingBadge></span>
        <b className="billing-row-price">{lifetime ? '' : monthlyPrice(data.plan.price)}</b>
      </div>
      <div className="billing-row">
        <span className="billing-row-name">{t('Тариф')} {data.plan.name}<span className="billing-muted">{t('1 заведение')}</span></span>
        <span className="billing-row-price">{lifetime ? t('Навсегда') : money(data.plan.price ?? 0)}</span>
      </div>
      <h3 className="billing-subtitle">{t('Дополнительные продукты')}</h3>
      {connected.length ? connected.map((product) => <ProductRow key={product.id} product={product} />) : (
        <p className="billing-muted billing-empty">
          {t('Не подключены. Подключить можно в разделе')} <Link to="?section=apps&view=all">{t('«Приложения»')}</Link>.
        </p>
      )}
    </section>
  );
}

function ProductRow({ product }: { product: BillingProduct }) {
  const t = useT();
  const state = PRODUCT_STATE[product.state];
  return (
    <div className="billing-row billing-row--product">
      <span className="billing-row-name">{product.name}<BillingBadge tone={state.tone}>{t(state.label)}</BillingBadge></span>
      <b className="billing-row-price">{t(monthlyPrice(product.price))}</b>
    </div>
  );
}

// ---------- Оплатить ----------

function PayInvoiceModal({ open, invoice, data, onClose, onPrint }: {
  open: boolean;
  invoice: BillingInvoice;
  data: BillingOverview;
  onClose: () => void;
  onPrint: () => void;
}) {
  const t = useT();
  const push = useNotifications((state) => state.push);
  const { payment } = data;
  const purpose = `${t('Оплата по счёту №')} ${invoice.number}, ${data.cafe.name}`;
  const requisites = [
    { label: 'Получатель', value: payment.recipientName },
    { label: 'ИНН', value: payment.recipientInn },
    { label: 'Банк', value: payment.bankName },
    { label: 'БИК', value: payment.bankBik },
    { label: 'Расчётный счёт', value: payment.bankAccount, copy: true },
  ].filter((item) => item.value);
  const nothing = !requisites.length && !payment.qrImage && !payment.managerPhone;

  function copy(text: string) {
    void navigator.clipboard?.writeText(text).then(
      () => push({ message: t('Скопировано'), type: 'success', at: new Date().toISOString() }),
      () => push({ message: t('Не удалось скопировать'), type: 'error', at: new Date().toISOString() }),
    );
  }

  return (
    <Modal open={open} kind="screen" onClose={onClose} title={`${t('Оплата счёта')} ${invoice.number}`} panelClassName="max-w-lg"
      footer={<div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-ghost btn-md" onClick={onPrint}>{t('Скачать счёт')}</button>
        <button type="button" className="btn-primary btn-md" onClick={onClose}>{t('Понятно')}</button>
      </div>}>
      <div className="billing-pay">
        <div className="billing-total billing-total--pay">
          <span>{t('К оплате')}</span>
          <b>{money(invoice.total)}</b>
        </div>
        <p className="billing-muted">{t('Оплатить до')} {longDate(invoice.dueDate)}</p>
        {nothing ? (
          <p className="billing-pay-note">{t('Реквизиты для оплаты ещё не заполнены. Свяжитесь с менеджером EDU POS — он подскажет, как оплатить.')}</p>
        ) : (
          <div className="billing-pay-grid" data-qr={payment.qrImage ? 'true' : undefined}>
            {payment.qrImage && (
              <figure className="billing-pay-qr">
                <img src={payment.qrImage} alt={t('QR-код для оплаты')} />
                <figcaption>{t('Отсканируйте в приложении банка')}</figcaption>
              </figure>
            )}
            {requisites.length > 0 && (
              <dl className="billing-facts billing-facts--pay">
                {requisites.map((item) => (
                  <div key={item.label}>
                    <dt>{t(item.label)}</dt>
                    <dd>
                      {item.value}
                      {item.copy && <button type="button" className="billing-link" onClick={() => copy(item.value ?? '')}>{t('Копировать')}</button>}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        )}
        <dl className="billing-facts billing-facts--pay">
          <div>
            <dt>{t('Назначение платежа')}</dt>
            <dd>{purpose}<button type="button" className="billing-link" onClick={() => copy(purpose)}>{t('Копировать')}</button></dd>
          </div>
          {payment.managerPhone && (
            <div>
              <dt>{t('Менеджер')}</dt>
              <dd>{payment.managerName ? `${payment.managerName}, ` : ''}<a href={`tel:${payment.managerPhone.replace(/[^\d+]/g, '')}`}>{payment.managerPhone}</a></dd>
            </div>
          )}
        </dl>
        {payment.paymentNote && <p className="billing-pay-note">{payment.paymentNote}</p>}
        <p className="settings-hint">{t('Онлайн-оплаты пока нет. После перевода менеджер отметит счёт оплаченным, и статус обновится здесь.')}</p>
      </div>
    </Modal>
  );
}

// ---------- Подписки ----------

function BillingSubscriptionsTab({ data }: { data: BillingOverview }) {
  const t = useT();
  const lifetime = data.ownership === 'lifetime';
  const plan = PLAN_STATE[data.plan.state];
  return (
    <div className="billing-stack">
      <section className="billing-card">
        <div className="billing-card-head"><h2>{t('Основной тариф')}</h2></div>
        <dl className="billing-facts billing-facts--wide">
          <div><dt>{t('Продукт')}</dt><dd>{data.plan.product} · {t('Тариф')} {data.plan.name} · {t('1 заведение')}</dd></div>
          <div><dt>{t('Вид владения')}</dt><dd>{t(OWNERSHIP_LABEL[data.ownership])}</dd></div>
          <div><dt>{t('Статус')}</dt><dd><BillingBadge tone={plan.tone}>{t(plan.label)}</BillingBadge></dd></div>
          <div><dt>{t('Стоимость')}</dt><dd>{lifetime ? t('Выкуплен навсегда, ежемесячно не оплачивается') : t(monthlyPrice(data.plan.price))}</dd></div>
          {!lifetime && data.plan.trialEndsAt && <div><dt>{t('Пробный период')}</dt><dd>{t('до')} {longDate(data.plan.trialEndsAt)}</dd></div>}
          {!lifetime && data.plan.paidUntil && <div><dt>{t('Оплачено до')}</dt><dd>{longDate(data.plan.paidUntil)}</dd></div>}
        </dl>
        {lifetime && <p className="settings-hint">{t('При лицензии навсегда в счетах только платные дополнительные продукты.')}</p>}
      </section>
      <section className="billing-card">
        <div className="billing-card-head"><h2>{t('Дополнительные продукты')}</h2></div>
        <div className="billing-table-wrap">
          <table className="billing-table">
            <thead>
              <tr><th>{t('Продукт')}</th><th>{t('Статус')}</th><th>{t('Срок')}</th><th className="num">{t('Стоимость')}</th></tr>
            </thead>
            <tbody>
              {data.products.map((product) => {
                const state = PRODUCT_STATE[product.state];
                const term = product.state === 'trial' || product.state === 'trial_ended'
                  ? `${t('Пробный до')} ${shortDate(product.trialEndsAt)}`
                  : product.paidUntil ? `${t('Оплачено до')} ${shortDate(product.paidUntil)}` : '—';
                return (
                  <tr key={product.id}>
                    <td><b>{product.name}</b>{product.description && <span className="billing-muted">{product.description}</span>}</td>
                    <td><BillingBadge tone={state.tone}>{t(state.label)}</BillingBadge></td>
                    <td>{term}</td>
                    <td className="num">{product.state === 'soon' ? '—' : t(monthlyPrice(product.price))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="billing-total">
          <span>{t('Итого в месяц')}</span>
          <b>{money(data.monthlyTotal)}</b>
        </div>
        <p className="settings-hint">{t('Бесплатные продукты в счёт не попадают. Платные продукты в пробный период тоже не оплачиваются.')}</p>
      </section>
    </div>
  );
}

// ---------- Оплаченные счета ----------

function BillingInvoicesTab({ data }: { data: BillingOverview }) {
  const t = useT();
  const invoices = useBillingInvoices();
  const print = usePrintInvoice(data);
  return (
    <SettingsGate query={invoices}>
      {() => {
        const paid = (invoices.data ?? []).filter((invoice) => invoice.status === 'paid');
        if (!paid.length) return <p className="qr-empty"><b>{t('Оплаченных счетов пока нет')}</b>{t('Здесь появятся счета, которые менеджер отметил оплаченными.')}</p>;
        return (
          <section className="billing-card">
            <div className="billing-table-wrap">
              <table className="billing-table">
                <thead>
                  <tr>
                    <th>{t('Счёт')}</th><th>{t('Период')}</th><th>{t('Дата оплаты')}</th><th className="num">{t('Сумма')}</th><th aria-label={t('Действия')} />
                  </tr>
                </thead>
                <tbody>
                  {paid.map((invoice) => (
                    <tr key={invoice.id}>
                      <td><b>№ {invoice.number}</b><span className="billing-muted">{invoice.lines.map((line) => line.title).join(', ')}</span></td>
                      <td>{periodLabel(invoice.periodStart, invoice.periodEnd)}</td>
                      <td>{shortDate(invoice.paidAt)}</td>
                      <td className="num">{money(invoice.total)}</td>
                      <td className="num">
                        <button type="button" className="billing-link" onClick={() => print(invoice)}>{t('Скачать')}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      }}
    </SettingsGate>
  );
}

// ---------- Настройки ----------

const PAYER_FIELDS: { key: keyof BillingPayer; label: string; placeholder: string; hint?: string; type?: string }[] = [
  { key: 'name', label: 'Плательщик', placeholder: 'ОсОО «Ваше кафе» или ИП Асанов А.', hint: 'Название компании или ИП, как в документах. Пусто — в счёте будет название заведения.' },
  { key: 'inn', label: 'ИНН', placeholder: '01234567890123' },
  { key: 'address', label: 'Юридический адрес', placeholder: 'г. Бишкек, ул. Киевская 120' },
  { key: 'email', label: 'E-mail для счетов', placeholder: 'buh@example.kg', type: 'email' },
  { key: 'phone', label: 'Телефон', placeholder: '+996 500 123 456', type: 'tel' },
];

function BillingSettingsTab({ payer }: { payer: BillingPayer }) {
  const t = useT();
  const update = useUpdateBillingPayer();
  const push = useNotifications((state) => state.push);
  const [form, setForm] = useState<BillingPayer>(payer);
  const [error, setError] = useState<string>();
  const dirty = PAYER_FIELDS.some(({ key }) => (form[key] ?? '') !== (payer[key] ?? ''));

  async function save() {
    setError(undefined);
    try {
      await update.mutateAsync(form);
      push({ message: t('Реквизиты сохранены'), type: 'success', at: new Date().toISOString() });
    } catch (failure) {
      setError(apiError(failure));
    }
  }

  return (
    <SettingsForm className="settings-page--general" editable dirty={dirty} saving={update.isPending} onSave={save} error={error}>
      <SettingsSection title="Реквизиты плательщика" intro={t('Эти данные печатаются в счетах на оплату подписки в графе «Покупатель».')}>
        {PAYER_FIELDS.map((field) => (
          <SettingsRow key={field.key} label={field.label} hint={field.hint ? t(field.hint) : undefined}>
            <input className="input" type={field.type ?? 'text'} value={form[field.key] ?? ''} placeholder={field.placeholder}
              inputMode={field.type === 'tel' ? 'tel' : undefined}
              onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.value }))} />
          </SettingsRow>
        ))}
      </SettingsSection>
    </SettingsForm>
  );
}
