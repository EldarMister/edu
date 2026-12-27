import { useId, useState } from 'react';
import { Modal } from '@/components/Modal';
import { apiError } from '@/lib/api';
import { useIngredientCategoryMutations, type IngredientCategory } from './api';

export function NewIngredientCategory({ onClose, onSaved }: {
  onClose: () => void;
  onSaved?: (category: IngredientCategory) => void;
}) {
  const formId = useId();
  const [name, setName] = useState('');
  const { save } = useIngredientCategoryMutations();
  const close = () => { if (!save.isPending) onClose(); };
  return <Modal open kind="sheet" manageFocus title="Новая категория ингредиентов" onClose={close} footer={<div className="flex justify-end gap-2">
    <button type="button" className="btn-secondary btn-md" disabled={save.isPending} onClick={close}>Отмена</button>
    <button type="submit" form={formId} className="btn-primary btn-md" disabled={save.isPending || !name.trim()}>
      {save.isPending ? 'Сохранение…' : 'Добавить'}
    </button>
  </div>}>
    <form id={formId} onSubmit={(event) => {
      event.preventDefault();
      if (name.trim() && !save.isPending) save.mutate({ name }, { onSuccess: (category) => {
        onSaved?.(category);
        onClose();
      } });
    }}>
      <label className="grid gap-1.5 text-sm sm:grid-cols-[6rem_minmax(0,1fr)] sm:items-center sm:gap-4">
        <span className="text-text-secondary">Название</span>
        <input aria-label="Название категории" className="input w-full min-w-0" data-dialog-initial-focus
          placeholder="Например, «Овощи» или «Мясо»" value={name} maxLength={120} required disabled={save.isPending} onChange={(event) => setName(event.target.value)} />
      </label>
      {save.isError && <p role="alert" className="mt-2 text-sm text-danger">{apiError(save.error)}</p>}
    </form>
  </Modal>;
}
