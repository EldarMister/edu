import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Select } from '@/components/Select';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { parseMoney } from '../finance/finance-format';
import { DocumentField, QueryState } from '../warehouse/WarehouseUi';
import { Radios } from './PromotionEditor';
import { failure, percentText, usePrograms, useSavePrograms, type ClientGroup, type Program, type Programs } from './loyalty-api';

type Level = { groupId: string; threshold: string };
const amountText = (value: number) => String(value).replace('.', ',');

function draftOf(programs: Programs) {
  const levels = (program: Program): Level[] => programs.groups.filter((group) => group.program === program && group.threshold != null)
    .sort((a, b) => a.threshold! - b.threshold!).map((group) => ({ groupId: group.id, threshold: amountText(group.threshold!) }));
  return { maxBonusPercent: String(programs.maxBonusPercent), welcomeBonus: amountText(programs.welcomeBonus),
    on: { bonus: programs.bonusLevels, discount: programs.discountLevels }, levels: { bonus: levels('bonus'), discount: levels('discount') } };
}

/** «Программы лояльности»: how bonuses are earned and spent, and when a guest moves to a better group. */
export function LoyaltyProgramsPage() {
  const query = usePrograms();
  if (!query.data) return <QueryState pending={query.isPending} error={query.error} />;
  // After saving the form starts again from what the server keeps; a repeated answer leaves the draft alone.
  return <ProgramsForm key={JSON.stringify(query.data)} programs={query.data} />;
}

function ProgramsForm({ programs }: { programs: Programs }) {
  const editable = usePermissions().canEditSection('marketing');
  const [initial] = useState(() => draftOf(programs));
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const save = useSavePrograms();
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const { markSaved } = useEditorDirty(editable && dirty);
  const disabled = !editable || save.isPending;
  function change(patch: Partial<typeof form>) {
    setError('');
    save.reset();
    setForm((current) => ({ ...current, ...patch }));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled || !dirty) return;
    const maxBonusPercent = Number(form.maxBonusPercent), welcomeBonus = parseMoney(form.welcomeBonus || '0');
    if (!/^\d{1,3}$/.test(form.maxBonusPercent.trim()) || maxBonusPercent > 100) return setError('Оплата бонусами: целое число от 0 до 100%');
    if (welcomeBonus == null || welcomeBonus < 0) return setError('Проверьте приветственный бонус');
    const rows = [...form.levels.bonus, ...form.levels.discount].filter((level) => level.groupId || level.threshold.trim());
    const levels = rows.map(({ groupId, threshold }) => ({ groupId, threshold: parseMoney(threshold) ?? 0 }));
    if (levels.some(({ groupId, threshold }) => !groupId || threshold <= 0)) return setError('В условиях перехода укажите сумму покупок и группу');
    if (new Set(levels.map(({ groupId }) => groupId)).size !== levels.length) return setError('Одна группа указана в условиях дважды');
    save.mutate({ maxBonusPercent, welcomeBonus, bonusLevels: form.on.bonus, discountLevels: form.on.discount, levels }, { onSuccess: () => markSaved() });
  }
  const problem = error || failure(save.error);
  const levels = (program: Program) => <Levels program={program} groups={programs.groups.filter((group) => group.program === program)}
    on={form.on[program]} levels={form.levels[program]} disabled={disabled}
    onSwitch={(on) => change({ on: { ...form.on, [program]: on } })} onChange={(next) => change({ levels: { ...form.levels, [program]: next } })} />;
  const max = Number(form.maxBonusPercent);
  return <form onSubmit={submit} noValidate>
    <fieldset className="poster-form min-w-0 pt-2" disabled={disabled}>
      <h2 className="mb-1 text-lg font-semibold">Бонусная система</h2>
      <p className="mb-5 max-w-2xl text-sm leading-relaxed text-text-muted">
        Клиенты копят бонусы и оплачивают ими заказы или их часть. Один бонус равен одному сому.{' '}
        <Link className="text-primary hover:underline" to="?section=marketing&view=clientGroups">Процент начисления</Link> задаётся в группе клиента.
      </p>
      <DocumentField label="Максимальный %">
        <span className="poster-number-unit">
          <input className="input min-w-0" aria-label="Максимальный процент оплаты чека бонусами" inputMode="numeric" value={form.maxBonusPercent}
            onChange={(event) => change({ maxBonusPercent: event.target.value })} />
          <span>%</span>
        </span>
        <span className="mt-1 block text-xs text-text-muted">Какую часть чека можно оплатить бонусами.
          {max > 0 && max <= 100 && ` С чека на 1 000 с — до ${(max * 10).toLocaleString('ru-RU')} с.`}</span>
      </DocumentField>
      <DocumentField label="Приветственный бонус">
        <span className="poster-number-unit">
          <input className="input min-w-0" aria-label="Приветственный бонус" inputMode="decimal" value={form.welcomeBonus} placeholder="0"
            onChange={(event) => change({ welcomeBonus: event.target.value })} />
          <span>с</span>
        </span>
        <span className="mt-1 block text-xs text-text-muted">Начисляется один раз: когда гость выберет ваше заведение в ordo + или впервые покажет карту на кассе.</span>
      </DocumentField>
      {levels('bonus')}

      <h2 className="mb-1 mt-9 text-lg font-semibold">Скидочная система</h2>
      <p className="mb-5 max-w-2xl text-sm leading-relaxed text-text-muted">Клиенты сразу получают скидку от суммы чека. Размер скидки задаётся в группе клиента.</p>
      {levels('discount')}
    </fieldset>
    {editable && <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border px-2 pt-4">
      <button className="btn-primary btn-md min-w-32 font-semibold" disabled={disabled || !dirty}>{save.isPending ? 'Сохраняем…' : 'Сохранить'}</button>
      {problem ? <p role="alert" className="min-w-0 grow text-sm text-danger">{problem}</p>
        : dirty && <p className="text-sm text-text-muted">Есть несохранённые изменения</p>}
    </div>}
  </form>;
}

function Levels({ program, groups, on, levels, disabled, onSwitch, onChange }: {
  program: Program; groups: ClientGroup[]; on: boolean; levels: Level[]; disabled: boolean;
  onSwitch: (on: boolean) => void; onChange: (levels: Level[]) => void;
}) {
  const used = new Set(levels.map(({ groupId }) => groupId));
  const options = (own: string) => groups.filter(({ id }) => id === own || !used.has(id))
    .map((group) => ({ value: group.id, label: `${group.name} · ${percentText(group.percent)}` }));
  const set = (index: number, patch: Partial<Level>) => onChange(levels.map((level, i) => i === index ? { ...level, ...patch } : level));
  return <>
    <DocumentField label="Переход между группами">
      <Radios labels={{ yes: 'Есть', no: 'Нет' }} value={on ? 'yes' : 'no'} disabled={disabled} onChange={(value) => {
        onSwitch(value === 'yes');
        if (value === 'yes' && !levels.length) onChange([{ groupId: '', threshold: '' }]);
      }} />
      <span className="mt-1 block text-xs text-text-muted">{on ? 'Клиент перейдёт в группу сам, когда сумма его покупок дойдёт до условия. Назад группа не меняется.'
        : 'Группу клиента меняет только сотрудник.'}</span>
    </DocumentField>
    {on && <DocumentField label="Условия перехода">
      {!groups.length ? <span className="block py-2 text-sm text-text-muted">{program === 'bonus' ? 'Нет групп с бонусами.' : 'Нет групп со скидкой.'}{' '}
        <Link className="text-primary hover:underline" to="?section=marketing&view=clientGroups&editor=clientGroup">Добавить группу</Link></span>
      : <span className="grid gap-2">
        {levels.map((level, index) => <span key={index} className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-text-secondary">от</span>
          <span className="poster-number-unit">
            <input className="input min-w-0" aria-label="Сумма покупок" inputMode="decimal" placeholder="10000" value={level.threshold}
              onChange={(event) => set(index, { threshold: event.target.value })} />
            <span>с</span>
          </span>
          <span aria-hidden="true" className="text-text-muted">→</span>
          <Select ariaLabel="Группа" className="w-56 max-w-full" placeholder="Выберите группу" disabled={disabled} value={level.groupId}
            options={options(level.groupId)} onChange={(groupId) => set(index, { groupId })} />
          {!disabled && <button type="button" className="row-action-icon" aria-label="Убрать условие" onClick={() => onChange(levels.filter((_, i) => i !== index))}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
          </button>}
        </span>)}
        {!disabled && levels.length < groups.length && <button type="button" className="w-fit py-1 text-sm font-medium text-primary hover:underline"
          onClick={() => onChange([...levels, { groupId: '', threshold: '' }])}>Добавить</button>}
      </span>}
    </DocumentField>}
  </>;
}
