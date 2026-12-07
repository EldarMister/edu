import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { apiError } from '@/lib/api';
import { IconCheck, IconX } from '../components/icons';
import { salePrice } from './menu-sale-price';

const fields = {
  price: { noun: 'цену', title: 'Цена', parse: (draft: string) => { const value = salePrice(draft); return value != null && value > 0 ? value : null; },
    invalid: 'Введите цену больше нуля, до двух знаков после запятой.' },
  markup: { noun: 'наценку', title: 'Наценка', parse: markupValue, invalid: 'Введите наценку в процентах, например 250 или 120,5.' },
};

/** Markup in percent as typed in the list: «250», «120,5», «300 %». Below −100% the price would turn negative. */
export function markupValue(draft: string): number | null {
  const normalized = draft.trim().replace(/\s*%$/, '').replace(',', '.');
  if (!/^-?\d{1,6}(?:\.\d{1,2})?$/.test(normalized)) return null;
  const value = Number(normalized);
  return value > -100 ? value : null;
}

export function InlineMenuPrice({ name, price, display, onSave, kind = 'price' }: {
  name: string;
  price: number;
  display: string;
  onSave: (value: number) => Promise<void>;
  kind?: keyof typeof fields;
}) {
  const field = fields[kind];
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const errorId = useId();
  const editing = draft !== null;

  useLayoutEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    } else if (wasEditing.current) trigger.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  function close() {
    setDraft(null);
    setError('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || draft == null) return;
    const next = field.parse(draft);
    if (next == null) {
      setError(field.invalid);
      input.current?.focus();
      return;
    }
    if (next === price) {
      close();
      return;
    }
    submitting.current = true;
    setSaving(true);
    try {
      await onSave(next);
      close();
    } catch (failure) {
      setError(failure instanceof Error && !('isAxiosError' in failure) ? failure.message : apiError(failure));
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  if (draft == null) return <button ref={trigger} type="button" aria-label={`Изменить ${field.noun}: ${name}, ${display}`}
    className="rounded px-1 font-medium tabular-nums text-text-primary underline-offset-4 hover:underline" onClick={() => setDraft(String(price).replace('.', ','))}>
    {display}
  </button>;

  return <form aria-busy={saving} onSubmit={(event) => void save(event)} onKeyDown={(event) => {
    if (event.key === 'Escape' && !submitting.current) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }}>
    <div className="inline-flex items-center gap-1">
      <input ref={input} value={draft} onChange={(event) => { setDraft(event.target.value); setError(''); }}
        aria-label={`${field.title}: ${name}`} aria-invalid={!!error} aria-describedby={error ? errorId : undefined}
        type="text" inputMode="decimal" readOnly={saving} className="input h-9 w-24 px-2 text-right tabular-nums" />
      <button type="submit" aria-label={`Сохранить ${field.noun}`} title={`Сохранить ${field.noun}`} disabled={saving}
        className="btn-ghost inline-flex h-9 w-9 items-center justify-center p-0 text-primary"><IconCheck className="h-4 w-4" /></button>
      <button type="button" aria-label={`Отменить изменение: ${field.noun}`} title="Отменить" disabled={saving} onClick={close}
        className="btn-ghost inline-flex h-9 w-9 items-center justify-center p-0"><IconX className="h-4 w-4" /></button>
    </div>
    {error && <p id={errorId} role="alert" className="mt-1 max-w-44 whitespace-normal text-left text-xs text-danger">{error}</p>}
  </form>;
}
