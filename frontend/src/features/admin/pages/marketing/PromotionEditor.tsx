import { useId, useState, type FormEvent } from 'react';
import { DatePicker } from '@/components/DatePicker';
import { Select } from '@/components/Select';
import { Modal } from '@/components/Modal';
import { Switch } from '@/components/Switch';
import { apiError } from '@/lib/api';
import { EditorPage, useEditorDirty } from '../warehouse/EditorPage';
import { DocumentField } from '../warehouse/WarehouseUi';
import { parseMoney } from '../finance/finance-format';
import { useOrdoStatus } from '../apps/ordo-api';
import { accessLabels, effectiveAccess, fields, guestsSee, template, useChangePromotion, weekdays, type Access, type Catalog, type Promotion, type Rule } from './promotions';

const ACCESS_NOTE = <>
  <p>Сотрудник, который при оплате может применить эту скидку и закрыть чек с ней.</p>
  <p className="mt-2"><b>Кассир</b> — владелец, администратор и сотрудник, у должности которого на вкладке «Касса» разрешено хотя бы одно:
    просматривать все заказы, печатать чеки, оформлять доставку или кассовые смены. Остальные — <b>официанты</b>.</p>
  <p className="mt-2">Это не настройка «Кто принимает оплату» в «Настройках»: там выбирают, кто вообще закрывает счета, а здесь — кому
    разрешено закрыть счёт со скидкой.</p>
</>;

/** A choice of one, as radio buttons in the warehouse and menu cards. */
export function Radios<T extends string>({ labels, value, onChange, disabled, unavailable = [] }: {
  labels: Record<T, string>; value: T; onChange: (value: T) => void; disabled?: boolean; unavailable?: T[];
}) {
  const name = useId();
  return <span className="flex min-h-9 flex-wrap items-center gap-x-6 gap-y-2">
    {(Object.keys(labels) as T[]).map(key => <label key={key} className="flex items-center gap-2 has-[:disabled]:text-text-muted">
      <input type="radio" className="h-4 w-4 accent-primary" name={name} checked={key === value}
        disabled={disabled || unavailable.includes(key)} onChange={() => onChange(key)} />
      {labels[key]}
    </label>)}
  </span>;
}

export function DiscountAccess({ value, disabled, paymentTaker, onChange }: {
  value: Access; disabled?: boolean; paymentTaker: Catalog['paymentTaker']; onChange: (value: Access) => void;
}) {
  // Waiters take no payment at all («Кто принимает оплату» → «Касса»): only the cashier can apply a discount.
  const tillOnly = paymentTaker === 'register';
  const shown = effectiveAccess(value, paymentTaker);
  return <DocumentField label="Кто оформляет скидку" hint={ACCESS_NOTE}>
    <Radios labels={accessLabels} value={shown} onChange={onChange} disabled={disabled}
      unavailable={tillOnly ? ['waiter', 'both'] : []} />
    {tillOnly ? <span className="mt-1 block text-xs leading-relaxed text-text-muted">
      Официанты сейчас не принимают оплату: в «Настройки» → «Оплата и касса» выбрано «Кто принимает оплату — Касса».
      Поэтому скидку оформляет только кассир.
    </span> : <span className="mt-1 block text-xs text-text-muted">Кто при оплате может применить скидку и закрыть с ней чек.</span>}
    {value === 'waiter' && tillOnly && <span role="alert" className="mt-2 block text-xs leading-relaxed text-warning">
      Эта скидка оформляется только официантом, поэтому сейчас её никто не сможет применить. Выберите «Кассир».
    </span>}
  </DocumentField>;
}

function Items({ catalog, rule, exclude, change, disabled }: {
  catalog: Catalog; rule: Rule; exclude?: boolean; change: (patch: Partial<Rule>) => void; disabled: boolean;
}) {
  const categories = new Map(catalog.categories.map(c => [c.id, c.name]));
  // Dishes marked «Не участвует в скидках» in their card never take a promotion: they are not offered here.
  const options = [
    ...catalog.categories.map(c => ({ value: 'c' + c.id, label: 'Категория · ' + c.name })),
    ...catalog.dishes.filter(d => !d.excludeFromDiscounts)
      .map(d => ({ value: 'd' + d.id, label: d.name + ' · ' + categories.get(d.categoryId) })),
  ];
  const cat = exclude ? 'excludedCategoryIds' : 'categoryIds';
  const dish = exclude ? 'excludedDishIds' : 'dishIds';
  const selected = [...rule[cat].map(id => 'c' + id), ...rule[dish].map(id => 'd' + id)];
  const used = new Set([...rule.categoryIds, ...rule.excludedCategoryIds].map(id => 'c' + id)
    .concat([...rule.dishIds, ...rule.excludedDishIds].map(id => 'd' + id)));
  const label = exclude ? 'Исключения' : 'На что действует скидка';
  function toggle(value: string) {
    const key = value.startsWith('c') ? cat : dish;
    const id = value.slice(1);
    change({ [key]: rule[key].includes(id) ? rule[key].filter(v => v !== id) : [...rule[key], id] });
  }
  return <DocumentField label={label}>
    <Select searchable disabled={disabled} ariaLabel={label} value="" onChange={toggle} className="w-full"
      placeholder={selected.length ? 'Добавить категорию или блюдо' : exclude ? 'Без исключений' : 'Всё меню'}
      options={options.filter(o => !used.has(o.value))} />
    {selected.length > 0 && <span className="mt-2 flex flex-wrap gap-1.5">{selected.map(id =>
      <button className="max-w-full break-words rounded-md border border-border px-2 py-1 text-left text-xs text-text-secondary enabled:hover:border-danger/40 enabled:hover:text-danger"
        key={id} type="button" disabled={disabled} onClick={() => toggle(id)} aria-label={'Убрать: ' + (options.find(o => o.value === id)?.label ?? 'позиция удалена')}>
        {options.find(o => o.value === id)?.label ?? 'Позиция удалена'}{!disabled && <span aria-hidden="true" className="ml-1.5 text-text-muted">×</span>}
      </button>)}</span>}
  </DocumentField>;
}

export function PromotionEditor({ catalog, existing, kind, readOnly, onClose }: {
  catalog: Catalog; existing?: Promotion; kind?: string; readOnly: boolean; onClose: () => void;
}) {
  const [initial] = useState(() => existing ? fields(existing) : template(kind));
  const [rule, setRule] = useState(initial);
  const [remove, setRemove] = useState(false);
  const [error, setError] = useState('');
  const form = useId();
  const ordo = useOrdoStatus();
  const save = useChangePromotion();
  const disabled = readOnly || save.isPending;
  const { markSaved } = useEditorDirty(JSON.stringify(rule) !== JSON.stringify(initial));
  const done = () => { markSaved(); onClose(); };
  function change(patch: Partial<Rule>) {
    setError('');
    save.reset();
    setRule(current => ({ ...current, ...patch }));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled) return;
    const amount = parseMoney(rule.value);
    const min = parseMoney(rule.minAmount || '0');
    if (!rule.name.trim()) return setError('Введите название акции');
    if (!amount || amount < 0 || amount > (rule.type === 'percent' ? 100 : 99999999.99)) {
      return setError(rule.type === 'percent' ? 'Укажите скидку от 0,01 до 100%' : 'Укажите положительную сумму скидки');
    }
    if (!rule.weekdays.length) return setError('Выберите хотя бы один день недели');
    if (min == null || min < 0 || min > 99999999.99) return setError('Проверьте минимальную сумму чека');
    save.mutate({ rule, id: existing?.id }, { onSuccess: done });
  }
  const failure = error || (save.error && apiError(save.error));
  const shared = { catalog, rule, change, disabled };
  return <EditorPage title={existing ? readOnly ? 'Условия акции' : 'Редактирование акции' : 'Добавление акции'} onClose={onClose}
    footer={<div className="flex flex-wrap items-center gap-x-4 gap-y-2 pr-14 sm:pr-0">
      <div className="flex flex-wrap gap-2">
        {!readOnly && <button className="btn-primary btn-md min-w-32 font-semibold" form={form} disabled={disabled}>
          {save.isPending ? 'Сохраняем…' : existing ? 'Сохранить' : 'Добавить'}
        </button>}
        <button type="button" className="btn-ghost btn-md" onClick={onClose}>{readOnly ? 'Закрыть' : 'Отмена'}</button>
        {existing && !readOnly && <button type="button" className="btn-ghost btn-md text-danger" disabled={disabled}
          onClick={() => setRemove(true)}>Удалить</button>}
      </div>
      {failure && <p role="alert" className="min-w-0 grow text-sm text-danger">{failure}</p>}
    </div>}>
    <form id={form} onSubmit={submit}>
      <fieldset className="poster-form min-w-0 pt-2" disabled={disabled}>
        <DocumentField label="Название">
          <input className="input w-full" required maxLength={100} value={rule.name} placeholder="Например, Счастливые часы"
            onChange={e => change({ name: e.target.value })} />
        </DocumentField>
        <DocumentField label="Скидка">
          <span className="poster-number-unit">
            <input className="input min-w-0" aria-label="Размер скидки" required inputMode="decimal" value={rule.value}
              onChange={e => change({ value: e.target.value })} />
            <span>
              <select aria-label="Скидка в процентах или в сомах" className="h-full cursor-pointer border-0 bg-transparent px-2 text-sm"
                value={rule.type} onChange={e => change({ type: e.target.value as Rule['type'] })}>
                <option value="percent">%</option>
                <option value="fixed">сом</option>
              </select>
            </span>
          </span>
        </DocumentField>
        <DocumentField label="Округление">
          <Switch className="my-2 min-h-5" checked={rule.roundTotal} onChange={roundTotal => change({ roundTotal })}>Округлять до целых сом</Switch>
          <span className="mt-1 block text-xs text-text-muted">
            {rule.roundTotal ? 'Сумма к оплате со скидкой станет целой: до 50 тыйын — вниз, больше 50 — вверх. Например, 198,50 → 198, 198,60 → 199.'
              : 'Сумма к оплате со скидкой может быть с тыйынами, например 921,50 с.'}
          </span>
        </DocumentField>
        <DocumentField label="Для кого">
          <Radios labels={{ all: 'Все гости', birthday: 'Именинники' }} value={rule.birthday ? 'birthday' : 'all'}
            onChange={value => change({ birthday: value === 'birthday', automatic: false })} />
          {rule.birthday && <span className="mt-1 block text-xs text-text-muted">При оплате сотрудник подтвердит, что у гостя сегодня день рождения.</span>}
        </DocumentField>
        <DiscountAccess value={rule.access} paymentTaker={catalog.paymentTaker} onChange={access => change({ access })} />
        <DocumentField label="Применение">
          <span className="flex min-h-9 flex-wrap items-center gap-x-6 gap-y-2">
            <Switch className="min-h-5" checked={rule.enabled} onChange={enabled => change({ enabled })}>Акция включена</Switch>
            {!rule.birthday && <Switch className="min-h-5" checked={rule.automatic} onChange={automatic => change({ automatic })}>Применять автоматически</Switch>}
            {ordo.data?.connected && <Switch className="min-h-5" checked={guestsSee(rule)} onChange={guestVisible => change({ guestVisible })}>Показывать гостям в ordo +</Switch>}
          </span>
          {rule.automatic && <span className="mt-1 block text-xs text-text-muted">При оплате выберется самая выгодная из доступных автоматических акций. Выбор можно изменить.</span>}
        </DocumentField>
        <h2 className="mb-4 mt-8 text-lg font-semibold">Расписание</h2>
        <DocumentField label="Дата начала">
          <DatePicker className="input w-full" containerClassName="w-[200px] max-w-full" aria-label="Дата начала" value={rule.startDate} disabled={disabled} required
            onChange={startDate => change({ startDate, endDate: rule.endDate === rule.startDate ? startDate : rule.endDate })} />
        </DocumentField>
        <DocumentField label="Дата окончания">
          <DatePicker className="input w-full" containerClassName="w-[200px] max-w-full" aria-label="Дата окончания" placeholder="Бессрочно" value={rule.endDate ?? ''}
            disabled={disabled} min={rule.startDate} onChange={day => change({ endDate: day || null })} />
        </DocumentField>
        <DocumentField label="Дни недели">
          <span className="flex min-h-9 flex-wrap items-center gap-x-5 gap-y-2">{weekdays.map((label, i) => {
            const day = i + 1;
            const on = rule.weekdays.includes(day);
            return <label key={day} className="flex items-center gap-1.5">
              <input type="checkbox" className="h-4 w-4 accent-primary" checked={on}
                onChange={() => change({ weekdays: on ? rule.weekdays.filter(d => d !== day) : [...rule.weekdays, day].sort() })} />
              {label}
            </label>;
          })}</span>
        </DocumentField>
        <DocumentField label="Время по Бишкеку">
          <span className="flex items-center gap-2">
            <input className="input w-[120px] min-w-0" type="time" aria-label="Время начала" required value={rule.startTime}
              onChange={e => change({ startTime: e.target.value })} />—
            <input className="input w-[120px] min-w-0" type="time" aria-label="Время окончания" required value={rule.endTime}
              onChange={e => change({ endTime: e.target.value })} />
          </span>
          {rule.endTime < rule.startTime && <span className="mt-1 block text-xs text-text-muted">Окончание на следующий день</span>}
        </DocumentField>
        <h2 className="mb-4 mt-8 text-lg font-semibold">Условия акции</h2>
        <DocumentField label="Сумма чека от">
          <span className="poster-number-unit">
            <input className="input min-w-0" aria-label="Сумма чека от" inputMode="decimal" value={rule.minAmount} placeholder="0"
              onChange={e => change({ minAmount: e.target.value })} />
            <span>с</span>
          </span>
        </DocumentField>
        <Items {...shared} />
        <Items {...shared} exclude />
        <DocumentField label="Количество подходящих блюд от">
          <span className="poster-number-unit">
            <input className="input min-w-0" aria-label="Количество подходящих блюд от" type="number" required min="1" max="99999"
              value={rule.minQuantity || ''} onChange={e => change({ minQuantity: Number(e.target.value) })} />
            <span>шт</span>
          </span>
          <span className="mt-2 block text-xs leading-relaxed text-text-muted">На чек действует одна акция. Не участвуют блюда с уже сниженной ценой
            и блюда с отметкой «Не участвует в скидках» в карточке. Фиксированная скидка вычитается один раз.</span>
        </DocumentField>
      </fieldset>
    </form>
    {remove && existing && <Modal open kind="dialog" title="Удалить акцию?" onClose={() => setRemove(false)}
      footer={<div className="flex justify-end gap-3">
        <button type="button" className="btn-secondary btn-md" onClick={() => setRemove(false)}>Отмена</button>
        <button type="button" className="btn-danger btn-md" disabled={disabled}
          onClick={() => save.mutate({ remove: existing.id }, { onSuccess: done })}>Удалить</button>
      </div>}>
      Акция «{existing.name}» станет недоступна при оплате. Оплаченные чеки сохранятся.
      {save.error && <p className="mt-2 text-danger">{apiError(save.error)}</p>}
    </Modal>}
  </EditorPage>;
}
