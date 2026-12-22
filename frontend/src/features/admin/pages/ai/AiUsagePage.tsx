import { Link } from 'react-router-dom';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { aiDate, aiNumber, useAiAppMutations, type AiPlan, type AiStatus } from './ai-api';

const BILLING_LINK = '?section=settings&view=billing';

/** «Использование и оплата»: сколько действий израсходовано, когда обновится лимит и как перейти на платное использование. */
export function AiUsagePage({ status, onBack }: { status: AiStatus; onBack: () => void }) {
  const t = useT();
  const push = useNotifications((state) => state.push);
  const { subscribe } = useAiAppMutations();
  const trial = status.state === 'trial' || (status.state === 'payment_required' && !status.paidUntil);
  const share = status.limit > 0 ? Math.min(100, Math.round((status.used / status.limit) * 100)) : 0;
  const invoice = status.pendingInvoice;
  const plans = status.plans ?? [{ plan: 'basic' as AiPlan, name: 'Базовый', actionsPerMonth: status.actionsPerMonth, price: status.price }];
  const planName = (plan: AiPlan | null | undefined) => t(plans.find((item) => item.plan === plan)?.name ?? 'Базовый');
  const active = status.state === 'active';

  function pay(plan: AiPlan) {
    subscribe.mutate(plan, {
      onSuccess: (data) => push({ message: `${t('Выставлен счёт №')} ${data.invoice.number}`, type: 'success', at: new Date().toISOString() }),
      onError: (error) => push({ message: apiError(error), type: 'error', at: new Date().toISOString() }),
    });
  }

  return (
    <div className="ai-usage">
      <button type="button" className="ai-back" onClick={onBack}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m15 5-7 7 7 7" /></svg>
        {t('Назад к EDU AI')}
      </button>

      <section className="ai-usage-card">
        <h2>{t(status.free ? 'Использование' : trial ? 'Лимит пробного периода' : 'Лимит на месяц')}{active && !status.free && status.plan ? ` · ${t('план')} «${planName(status.plan)}»` : ''}</h2>
        <p className="ai-usage-count">{t('Использовано')} <b>{status.used}</b> {t('из')} <b>{status.limit}</b> {t('действий')}</p>
        <div className="ai-meter" role="progressbar" aria-valuemin={0} aria-valuemax={status.limit} aria-valuenow={Math.min(status.used, status.limit)} aria-label={t('Использовано действий')}>
          <span style={{ width: `${share}%` }} data-full={share >= 100 || undefined} />
        </div>
        <p className="ai-muted">
          {trial && status.trialEndsAt && <>{t('Пробный период — до')} {aiDate(status.trialEndsAt)}. </>}
          {status.state === 'active' && status.paidUntil && <>{t('Оплачено до')} {aiDate(status.paidUntil)}. </>}
          {status.state === 'active' && status.resetsAt && <>{t('Лимит обновится')} {aiDate(status.resetsAt)}.</>}
        </p>
        {!status.allowed && status.reason && <p className="ai-note ai-note--warn">{status.reason}</p>}
      </section>

      {!status.free && status.state !== 'blocked' && (
        <section className={`ai-usage-card${active ? '' : ' ai-usage-card--pay'}`}>
          <h2>{t(active ? 'План EDU AI' : 'Выберите план')}</h2>
          {invoice && (
            <div className="ai-note ai-plan-invoice">
              <p>
                {t('Счёт №')} {invoice.number} {t('за план')} «{planName(invoice.plan)}» {t('на')} <b>{aiNumber(invoice.total)} {t('сом')}</b>. {t('Оплатить до')} {aiDate(invoice.dueDate)}.
                {' '}{t('После оплаты менеджер отметит счёт, и лимит обновится.')}
              </p>
              <Link to={BILLING_LINK} className="btn-secondary btn-md">{t('Открыть счёт и реквизиты')}</Link>
            </div>
          )}
          <div className="ai-plans">
            {plans.map((item) => {
              const current = active && status.plan === item.plan;
              const billed = invoice?.plan === item.plan || (!invoice?.plan && !!invoice && item.plan === 'basic');
              const label = billed ? 'Счёт выставлен' : !active ? 'Получить счёт' : item.plan === 'pro' ? 'Перейти на «Про»' : 'Перейти со следующего периода';
              return (
                <div key={item.plan} className={`ai-plan${current ? ' ai-plan--current' : ''}`}>
                  <p className="ai-plan-name">{t(item.name)}{current && <span>{t('Ваш план')}</span>}</p>
                  <p className="ai-plan-price"><b>{aiNumber(item.price)} {t('сом')}</b> {t('в месяц')}</p>
                  <p className="ai-muted">{item.actionsPerMonth} {t('действий в месяц')}</p>
                  {!current && status.canManage && (
                    <button type="button" className={item.plan === 'pro' ? 'btn-primary btn-md' : 'btn-secondary btn-md'}
                      disabled={subscribe.isPending || billed} onClick={() => pay(item.plan)}>
                      {t(subscribe.isPending && subscribe.variables === item.plan ? 'Выставляем счёт…' : label)}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {active && status.plan === 'basic' && <p className="ai-muted">{t('«Про» начнёт действовать сразу после оплаты; оставшиеся дни «Базового» не переносятся.')}</p>}
          {active && status.plan === 'pro' && <p className="ai-muted">{t('«Базовый» начнётся, когда закончится оплаченный период «Про».')}</p>}
          {!status.canManage && <p className="ai-muted">{t('Выбрать план и получить счёт может владелец заведения.')}</p>}
        </section>
      )}

      <section className="ai-usage-card ai-faq">
        <h2>{t('Вопросы и ответы')}</h2>
        <details>
          <summary>{t('Что считается действием?')}</summary>
          <p>{t('Одно действие — один ответ EDU AI на ваш запрос: найденная карточка, подготовленное превью, распознанная накладная или отчёт. Ответ, который не удалось получить, не считается.')}</p>
        </details>
        <details>
          <summary>{t('Что будет, когда лимит закончится?')}</summary>
          <p>{t('Новые запросы станут недоступны до обновления лимита. История диалогов и всё, что уже сохранено в меню и на складе, останется.')}</p>
        </details>
        {!status.free && (
          <details>
            <summary>{t('Сколько это стоит и как оплатить?')}</summary>
            <p>
              {t('Пробный период')}: {status.trialDays} {t('дней')} {t('и')} {status.trialActions} {t('действий')}, {t('один раз для заведения')}. {t('Дальше')} — {plans.map((item) => `«${t(item.name)}» ${aiNumber(item.price)} ${t('сом')} ${t('в месяц')}, ${item.actionsPerMonth} ${t('действий')}`).join('; ')}.{' '}
              {t('Владелец получает счёт на этой странице и оплачивает его по реквизитам в разделе «Оплата подписки».')}
            </p>
          </details>
        )}
        <details>
          <summary>{t('Может ли EDU AI что-то изменить без меня?')}</summary>
          <p>{t('Нет. Любое изменение меню, техкарты или склада сначала показывается как превью. Оно сохраняется только после кнопки «Подтвердить» и только в пределах ваших прав. Накладная сохраняется черновиком поставки — проводите её вы.')}</p>
        </details>
        <details>
          <summary>{t('Какие данные передаются для обработки?')}</summary>
          <p>{t('Только то, что нужно для ответа: ваш запрос или запись голоса, данные заведения по вашему вопросу, найденные названия карточек и, для сложных накладных, изображения нечитаемых страниц. Диалоги хранятся в EDU POS и видны только вам.')}</p>
        </details>
      </section>
    </div>
  );
}
