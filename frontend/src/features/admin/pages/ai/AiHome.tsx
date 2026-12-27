import type { ReactNode } from 'react';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useAiInsights, useAiMemory, type AiCapability, type AiCard, type AiInsight, type AiStatus } from './ai-api';
import { Icon } from './AiComposer';

/** Что умеет помощник. attach — просьба, к которой нужен файл: сначала откроется выбор файла. */
interface Ability { text: string; needs: AiCapability[]; card?: AiCard; attach?: boolean }
const ABILITIES: { title: string; items: Ability[] }[] = [
  { title: 'Меню', items: [
    { text: 'Добавь блюда из этого меню и распредели по категориям', needs: ['menuWrite'], card: 'menu_import', attach: true },
    { text: 'Подними цены на напитки на 10% и округли до 5 сом', needs: ['menuWrite'], card: 'menu_bulk' },
    { text: 'Напиши описания для блюд, у которых их нет', needs: ['menuWrite'], card: 'menu_bulk' },
    { text: 'Верни всё из стоп-листа в продажу', needs: ['menuWrite'], card: 'menu_bulk' },
  ] },
  { title: 'Техкарты и склад', items: [
    { text: 'Составь техкарты для блюд, у которых их ещё нет', needs: ['recipeWrite', 'recipeContent'], card: 'recipe_batch' },
    { text: 'Замени в техкартах моцареллу на сулугуни', needs: ['recipeWrite', 'recipeContent'], card: 'recipe_batch' },
    { text: 'Распознай накладную', needs: ['invoiceImport'], attach: true },
    { text: 'Пришло 20 кг муки по 45 сом и 5 кг сыра за 3200', needs: ['invoiceImport'] },
    { text: 'Сколько сырья закупить на следующую неделю?', needs: ['reportStock', 'recipeContent'] },
  ] },
  { title: 'Финансы', items: [
    { text: 'Занеси операции из этой выписки в финансы', needs: ['financeWrite'], card: 'finance_batch', attach: true },
    { text: 'Покажи все транзакции за сегодня', needs: ['financeRead'] },
  ] },
  { title: 'Отчёты', items: [
    { text: 'Почему изменилась выручка за неделю?', needs: ['reportSales', 'reportOrders'] },
    { text: 'Есть ли подозрительные отмены и возвраты?', needs: ['reportOrders'] },
    { text: 'Кто из официантов продаёт лучше?', needs: ['reportSales'] },
    { text: 'У каких блюд фудкост выше 45% и что с этим сделать?', needs: ['reportFoodCost'] },
  ] },
  { title: 'Память', items: [{ text: 'Запомни: цены округляем до 10 сом', needs: [], card: 'menu_import' }] },
];

export const canUse = (status: AiStatus, { needs, card }: Pick<Ability, 'needs' | 'card'>) => needs.every((need) => status.capabilities[need]) && (!card || !!status.cards?.includes(card));

/** «Все возможности»: просьба попадает в поле ввода, её можно поправить перед отправкой. */
export function AbilitiesModal({ status, onPick, onClose }: { status: AiStatus; onPick: (text: string, attach: boolean) => void; onClose: () => void }) {
  const t = useT();
  const groups = ABILITIES.map((group) => ({ ...group, items: group.items.filter((item) => canUse(status, item)) })).filter((group) => group.items.length);
  return (
    <Modal open kind="screen" onClose={onClose} title={t('Что умеет EDU AI')} manageFocus>
      <div className="ai-abilities">
        <p className="ai-muted">{t('Нажмите на пример — его можно поправить перед отправкой. Со скрепкой сначала откроется выбор файла.')}</p>
        {groups.map((group) => (
          <section key={group.title}>
            <h3>{t(group.title)}</h3>
            <ul>{group.items.map((item) => (
              <li key={item.text}><button type="button" onClick={() => onPick(t(item.text), !!item.attach)}><span>{t(item.text)}</span>{item.attach && <Icon size={18}><path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7L9.3 17a1.7 1.7 0 0 1-2.4-2.4l7.6-7.6" /></Icon>}</button></li>
            ))}</ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}

/** Подсказки по данным заведения: их считает сервер, без модели и без расхода лимита. */
export function Insights({ enabled, disabled, onAsk }: { enabled: boolean; disabled: boolean; onAsk: (insight: AiInsight) => void }) {
  const t = useT();
  const { data } = useAiInsights(enabled);
  if (!data?.length) return null;
  return (
    <section className="ai-insights" aria-label={t('На что обратить внимание')}>
      {data.map((item) => (
        <button key={item.id} type="button" disabled={disabled} data-tone={item.tone} onClick={() => onAsk(item)}>
          <span aria-hidden className="ai-insight-mark"><Icon size={18}>{(item.tone === 'warn' ? <path d="M12 4 2.8 19.5h18.4zM12 10v4.5M12 17v.1" /> : <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8v.1" /></>) as ReactNode}</Icon></span>
          <span><b>{t(item.title)}</b><small>{t(item.text)}</small></span>
        </button>
      ))}
    </section>
  );
}

/** «Память»: что помощник запомнил по просьбе пользователя. Записи видны и действуют только для него. */
export function MemoryModal({ onError, onClose }: { onError: (message: string) => void; onClose: () => void }) {
  const t = useT();
  const { list, forget } = useAiMemory(true);
  return (
    <Modal open kind="screen" onClose={onClose} title={t('Память')} manageFocus>
      <div className="ai-memory">
        <p className="ai-muted">{t('EDU AI помнит это в каждом новом диалоге. Чтобы добавить запись, напишите в чате: «Запомни: …».')}</p>
        {list.isPending ? <div className="ai-drawer-empty"><Spinner /></div>
          : list.isError ? <p className="ai-note ai-note--bad" role="alert">{apiError(list.error)}</p>
            : !list.data.length ? <p className="ai-drawer-empty ai-muted">{t('Пока ничего не запомнено')}</p> : (
              <ul>{list.data.map((item) => (
                <li key={item.id}><span>{item.text}</span>
                  <button type="button" className="ai-icon-btn" disabled={forget.isPending} aria-label={`${t('Забыть')}: ${item.text}`} title={t('Забыть')} onClick={() => forget.mutate(item.id, { onError: (error) => onError(apiError(error)) })}>
                    <Icon size={16}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></Icon>
                  </button></li>
              ))}</ul>
            )}
      </div>
    </Modal>
  );
}
