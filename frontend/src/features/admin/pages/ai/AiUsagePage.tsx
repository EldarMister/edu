import { Link } from 'react-router-dom';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { aiDate, aiNumber, useAiAppMutations, type AiStatus } from './ai-api';

const BILLING_LINK = '?section=settings&view=billing';

/** «Использование и оплата»: сколько действий израсходовано, когда обновится лимит и как перейти на платное использование. */
export function AiUsagePage({ status, onBack }: { status: AiStatus; onBack: () => void }) {
  const t = useT();
  const push = useNotifications((state) => state.push);
  const { subscribe } = useAiAppMutations();
  const trial = status.state === 'trial' || (status.state === 'payment_required' && !status.paidUntil);
  const share = status.limit > 0 ? Math.min(100, Math.round((status.used / status.limit) * 100)) : 0;
  const price = `${aiNumber(status.price)} ${t('сом')}`;
  const invoice = status.pendingInvoice;

  function pay() {
    subscribe.mutate(undefined, {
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
        <h2>{t(status.free ? 'Использование' : trial ? 'Лимит пробного периода' : 'Лимит на месяц')}</h2>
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

      {!status.free && status.state !== 'active' && (
        <section className="ai-usage-card ai-usage-card--pay">
          {invoice ? (
            <>
              <h2>{t('Счёт на оплату EDU AI')}</h2>
              <p>
                {t('Счёт №')} {invoice.number} {t('на')} <b>{aiNumber(invoice.total)} {t('сом')}</b>. {t('Оплатить до')} {aiDate(invoice.dueDate)}.
              </p>
              <p className="ai-muted">{t('После оплаты менеджер отметит счёт, и лимит обновится: ')}{status.actionsPerMonth} {t('действий в месяц')}.</p>
              <Link to={BILLING_LINK} className="btn-primary btn-md">{t('Открыть счёт и реквизиты')}</Link>
            </>
          ) : (
            <>
              <h2>{t('Перейти на платное использование')}</h2>
              <p><b>{price}</b> {t('в месяц')} · {status.actionsPerMonth} {t('действий в месяц')}</p>
              {status.canManage ? (
                <button type="button" className="btn-primary btn-md" disabled={subscribe.isPending} onClick={pay}>
                  {t(subscribe.isPending ? 'Выставляем счёт…' : 'Получить счёт')}
                </button>
              ) : <p className="ai-muted">{t('Перейти на платное использование может владелец заведения.')}</p>}
            </>
          )}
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
              {t('Пробный период')}: {status.trialDays} {t('дней')} {t('и')} {status.trialActions} {t('действий')}. {t('Дальше')} — {price} {t('в месяц')}, {status.actionsPerMonth} {t('действий')}.{' '}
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
          <p>{t('Только то, что нужно для ответа: ваш запрос, найденные названия карточек и, для сложных накладных, изображения нечитаемых страниц. Диалоги хранятся в EDU POS и видны только вам.')}</p>
        </details>
      </section>
    </div>
  );
}
