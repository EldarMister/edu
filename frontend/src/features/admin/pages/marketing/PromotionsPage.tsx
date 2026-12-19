import { useState } from 'react';
import { Modal } from '@/components/Modal';
import { Select } from '@/components/Select';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { financeDay } from '../finance/finance-format';
import { RowActionButton, RowActions, RowActionsMenu } from '../../components/RowActions';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from '../WorkspaceHeader';
import { WorkspaceSearch } from '../WorkspaceSearch';
import { QueryState } from '../warehouse/WarehouseUi';
import { useEditorRoute } from '../warehouse/workspace-route';
import { DiscountAccess, PromotionEditor } from './PromotionEditor';
import { accessLabels, discountLabel, effectiveAccess, fields, useChangePromotion, usePromotions, weekdays,
  type Access, type Catalog, type Promotion } from './promotions';

export const MARKETING_NAV = [
  { key: 'promotions', label: 'Скидки и акции' },
  { key: 'menu-discounts', label: 'Скидки в меню' },
];

const statuses = ['Все статусы', 'Включена', 'Запланирована', 'Завершена', 'Отключена'];
const date = (day: string) => day.split('-').reverse().join('.');
function status(rule: Promotion) {
  const today = financeDay();
  return !rule.enabled ? 4 : rule.startDate > today ? 2 : rule.endDate && rule.endDate < today ? 3 : 1;
}

function MenuDiscounts({ catalog, readOnly }: { catalog: Catalog; readOnly: boolean }) {
  const save = useChangePromotion();
  const [access, setAccess] = useState<Access>(catalog.menuDiscountAccess);
  const discounted = catalog.dishes.filter(d => d.discountType !== 'none' && Number(d.discountValue) > 0);
  return <>
    <WorkspaceHeaderCount count={discounted.length} />
    <p className="mb-5 max-w-3xl text-sm text-text-muted">Эти скидки заданы в карточках блюд. Если в чеке есть такое блюдо, закрыть весь чек может только тот, кто оформляет скидку.</p>
    <DiscountAccess value={access} paymentTaker={catalog.paymentTaker} onChange={setAccess} disabled={readOnly || save.isPending} />
    {!readOnly && <button className="btn-primary btn-md my-5" disabled={save.isPending || access === catalog.menuDiscountAccess}
      onClick={() => save.mutate({ access })}>Сохранить</button>}
    {save.error && <p role="alert" className="text-danger">{apiError(save.error)}</p>}
    <table className="mt-5 w-full"><thead><tr><th>Блюдо</th><th>Категория</th><th className="text-right">Скидка</th></tr></thead>
      <tbody>{discounted.map(d => <tr key={d.id}><td>{d.name}</td>
        <td>{catalog.categories.find(c => c.id === d.categoryId)?.name}</td>
        <td className="text-right font-medium">{discountLabel(d.discountType, d.discountValue)}</td></tr>)}</tbody>
    </table>
    {!discounted.length && <p className="py-12 text-center text-text-muted">В меню нет блюд с отдельной скидкой</p>}
  </>;
}

export function PromotionsPage({ view }: { view: string }) {
  const query = usePromotions();
  const { editor, openEditor, closeEditor } = useEditorRoute();
  const readOnly = !usePermissions().canEditSection('marketing');
  const save = useChangePromotion();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('0');
  const [removing, setRemoving] = useState<Promotion | null>(null);
  const catalog = query.data;
  if (!catalog) return <QueryState pending={query.isPending} error={query.error} />;
  if (view === 'menu-discounts') return <MenuDiscounts catalog={catalog} readOnly={readOnly} />;
  if (editor?.type === 'promotion') {
    const existing = catalog.promotions.find(p => p.id === editor.id);
    if (!existing && (editor.id || readOnly)) return <button className="text-primary" onClick={closeEditor}>Вернуться к списку акций</button>;
    return <PromotionEditor key={editor.id ?? editor.action} existing={existing} readOnly={readOnly}
      catalog={catalog} kind={editor.action} onClose={closeEditor} />;
  }
  const visible = catalog.promotions.filter(p => p.name.toLowerCase().includes(search.trim().toLowerCase())
    && (filter === '0' || status(p) === Number(filter)));
  const edit = (id?: string, action?: string) => openEditor({ type: 'promotion', id, action });
  const templateButtons = <div className="flex flex-wrap justify-center gap-2">
    <button className="btn-secondary btn-md" onClick={() => edit(undefined, 'birthday')}>День рождения −5%</button>
    <button className="btn-secondary btn-md" onClick={() => edit(undefined, 'holiday')}>Праздничная скидка −10%</button>
  </div>;
  return <>
    <WorkspaceHeaderCount count={visible.length} />
    {!readOnly && <WorkspaceHeaderActions><button className="btn-primary btn-md" onClick={() => edit()}>Добавить</button></WorkspaceHeaderActions>}
    <div className="poster-toolbar">
      <WorkspaceSearch value={search} onChange={setSearch} label="Поиск акций" />
      <Select ariaLabel="Статус акции" value={filter} onChange={setFilter} className="w-44"
        options={statuses.map((label, i) => ({ label, value: String(i) }))} />
    </div>
    {save.error && <p role="alert" className="text-danger">{apiError(save.error)}</p>}
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead><tr><th>Название</th><th>Скидка</th><th className="hidden md:table-cell">Период действия</th>
          <th className="hidden lg:table-cell">Расписание</th><th className="hidden sm:table-cell">Кто оформляет</th><th>Статус</th>
          <th scope="col"><span className="sr-only">Действия</span></th></tr></thead>
        <tbody>{visible.map(p => {
          const period = date(p.startDate) + (p.endDate ? p.startDate === p.endDate ? '' : ' – ' + date(p.endDate) : ' · без срока');
          const label = status(p);
          return <tr key={p.id}>
            <td className="max-w-xs [overflow-wrap:anywhere]">
              <button className="break-words py-1 text-left font-medium text-primary hover:underline" onClick={() => edit(p.id)}>{p.name}</button>
              <div className="text-xs text-text-muted">{p.birthday ? 'Для именинников' : p.automatic ? 'Автоматически' : 'Вручную'}</div>
              <div className="mt-1 text-xs text-text-muted md:hidden">{period}</div>
              <div className="mt-1 text-xs text-text-muted sm:hidden">Оформляет: {accessLabels[effectiveAccess(p.access, catalog.paymentTaker)]}</div>
            </td>
            <td className="whitespace-nowrap font-semibold tabular-nums">{discountLabel(p.type, p.value)}</td>
            <td className="hidden md:table-cell">{period}</td>
            <td className="hidden lg:table-cell">{p.weekdays.length === 7 ? 'Ежедневно' : p.weekdays.map(day => weekdays[day - 1]).join(', ')}
              <div className="text-xs text-text-muted">{p.startTime} – {p.endTime}</div></td>
            <td className="hidden sm:table-cell">{accessLabels[effectiveAccess(p.access, catalog.paymentTaker)]}</td>
            <td className={label === 1 ? 'text-success' : label === 2 ? 'text-primary' : 'text-text-muted'}>{statuses[label]}</td>
            <td><RowActions>
              {readOnly ? <RowActionButton kind="view" label={'Просмотр акции: ' + p.name} onClick={() => edit(p.id)} />
                : <RowActionButton kind="edit" label={'Редактировать акцию: ' + p.name} onClick={() => edit(p.id)} />}
              {!readOnly && <RowActionsMenu label={'акция ' + p.name} actions={[
                { label: p.enabled ? 'Отключить' : 'Включить', disabled: save.isPending,
                  onAction: () => save.mutate({ rule: { ...fields(p), enabled: !p.enabled }, id: p.id }) },
                { label: 'Удалить', danger: true, disabled: save.isPending, onAction: () => { save.reset(); setRemoving(p); } },
              ]} />}
            </RowActions></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    {!visible.length && <div className="mx-auto flex max-w-xl flex-col items-center gap-3 py-16 text-center sm:py-28">
      <h2 className="text-lg font-semibold">{catalog.promotions.length ? 'Ничего не найдено' : 'Акций пока нет'}</h2>
      {catalog.promotions.length ? <button className="text-primary" onClick={() => { setFilter('0'); setSearch(''); }}>Сбросить фильтры</button>
        : !readOnly && <><p className="mb-2 text-sm text-text-muted">Выберите шаблон или нажмите «Добавить», чтобы задать свои условия.</p>{templateButtons}</>}
    </div>}
    {removing && <Modal open title="Удалить акцию?" onClose={() => setRemoving(null)}
      footer={<div className="flex justify-end gap-3">
        <button type="button" className="btn-secondary btn-md" onClick={() => setRemoving(null)}>Отмена</button>
        <button type="button" className="btn-danger btn-md" disabled={save.isPending}
          onClick={() => save.mutate({ remove: removing.id }, { onSuccess: () => setRemoving(null) })}>Удалить</button>
      </div>}>
      Акция «{removing.name}» станет недоступна при оплате. Оплаченные чеки сохранятся.
      {save.error && <p className="mt-2 text-danger">{apiError(save.error)}</p>}
    </Modal>}
    {visible.length > 0 && !readOnly && <details className="poster-advanced mt-4 w-fit"><summary>Добавить по шаблону</summary>{templateButtons}</details>}
  </>;
}
