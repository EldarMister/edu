import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Modal } from '@/components/Modal';
import { downscaleToDataUrl, resolveApiImage } from '@/lib/image';
import { useT } from '@/lib/i18n';
import { useCategoryMutations, useDishMutations } from '../../api';
import { useMenuChannel, useRefreshMenuContent, type QrAdminCategory, type QrAdminDish } from './api';
import { useQrNotify } from './useQrSettingsDraft';

const DESCRIPTION_MAX = 300;

function EditorFooter({ saving, canSave, onClose }: { saving: boolean; canSave: boolean; onClose: () => void }) {
  const t = useT();
  return (
    <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
      <button type="button" className="btn-secondary btn-md" onClick={onClose}>{t('Отмена')}</button>
      <button type="submit" className="btn-primary btn-md" disabled={!canSave || saving}>{t(saving ? 'Сохраняем…' : 'Сохранить')}</button>
    </div>
  );
}

/** Название приложения в подписях редакторов: блюдо общее, а окно открыто из своего кабинета. */
function useMenuName() {
  const channel = useMenuChannel();
  return channel === 'online' ? 'онлайн-меню' : channel === 'ordo' ? 'ordo +' : 'QR-меню';
}

/** Карточка блюда для гостевого меню: фото, название и описание, которые видит гость. */
export function QrDishEditor({ dish, editable, onClose }: { dish: QrAdminDish; editable: boolean; onClose: () => void }) {
  const t = useT();
  const refreshContent = useRefreshMenuContent();
  const menuName = useMenuName();
  const notify = useQrNotify();
  const { update } = useDishMutations();
  const fileInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(dish.name);
  const [description, setDescription] = useState(dish.description ?? '');
  // undefined — фото не трогали, '' — убрать, data URL — новое.
  const [image, setImage] = useState<string | undefined>(undefined);
  const shownImage = image === undefined ? resolveApiImage(dish.imageUrl) : image || null;
  const changes = {
    ...(name.trim() !== dish.name ? { name: name.trim() } : {}),
    ...(description.trim() !== (dish.description ?? '').trim() ? { description: description.trim() } : {}),
    ...(image !== undefined ? { imageUrl: image } : {}),
  };
  const dirty = Object.keys(changes).length > 0;

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      setImage(await downscaleToDataUrl(file));
    } catch (failure) {
      notify.error(failure);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editable || !dirty || !name.trim() || update.isPending) return;
    try {
      await update.mutateAsync({ id: dish.id, ...changes });
      await refreshContent();
      notify.success(t('Блюдо сохранено'));
      onClose();
    } catch (failure) {
      notify.error(failure);
    }
  }

  return (
    <Modal open kind="screen" onClose={onClose} title={`${t('Блюдо в')} ${t(menuName)}`} panelClassName="max-w-lg" manageFocus>
      <form className="flex min-h-0 flex-col" noValidate onSubmit={save}>
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <div className="flex items-center gap-4">
            {shownImage ? <img className="qr-editor-photo" src={shownImage} alt="" /> : <span className="qr-editor-photo"><PhotoGlyph /></span>}
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-secondary btn-md" disabled={!editable} onClick={() => fileInput.current?.click()}>
                  {t(shownImage ? 'Заменить фото' : 'Загрузить фото')}
                </button>
                {shownImage && (
                  <button type="button" className="btn-ghost btn-md text-danger" disabled={!editable} onClick={() => setImage('')}>
                    {t('Убрать')}
                  </button>
                )}
              </div>
              <p className="text-[13px] leading-[18px] text-text-muted">{t('Квадратная картинка PNG, JPG или WebP.')}</p>
              <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pick} />
            </div>
          </div>
          <label className="block">
            <span className="qr-editor-label">{t('Название')}</span>
            <input className="input w-full" data-dialog-initial-focus value={name} maxLength={120} disabled={!editable}
              onChange={(event) => setName(event.target.value)} />
            <span className="qr-editor-hint">{t('Название общее для кассы, кухни и гостевых меню.')}</span>
          </label>
          <label className="block">
            <span className="qr-editor-label">{t('Описание')}</span>
            <textarea className="input w-full resize-none" rows={4} value={description} maxLength={DESCRIPTION_MAX} disabled={!editable}
              placeholder={t('Состав, вес, подача — что гостю важно знать')} onChange={(event) => setDescription(event.target.value)} />
            <span className="qr-editor-hint">{`${description.length} / ${DESCRIPTION_MAX}`}</span>
          </label>
        </div>
        {editable && <EditorFooter saving={update.isPending} canSave={dirty && !!name.trim()} onClose={onClose} />}
      </form>
    </Modal>
  );
}

/** Название категории — то же, что в кассе и в общем меню. */
export function QrCategoryEditor({ category, editable, onClose }: { category: QrAdminCategory; editable: boolean; onClose: () => void }) {
  const t = useT();
  const refreshContent = useRefreshMenuContent();
  const menuName = useMenuName();
  const notify = useQrNotify();
  const { update } = useCategoryMutations();
  const [name, setName] = useState(category.name);
  const dirty = name.trim() !== category.name && !!name.trim();

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editable || !dirty || update.isPending) return;
    try {
      await update.mutateAsync({ id: category.id, name: name.trim() });
      await refreshContent();
      notify.success(t('Категория сохранена'));
      onClose();
    } catch (failure) {
      notify.error(failure);
    }
  }

  return (
    <Modal open kind="screen" onClose={onClose} title={`${t('Категория в')} ${t(menuName)}`} manageFocus>
      <form className="flex min-h-0 flex-col" noValidate onSubmit={save}>
        <div className="px-5 py-4">
          <label className="block">
            <span className="qr-editor-label">{t('Название')}</span>
            <input className="input w-full" data-dialog-initial-focus value={name} maxLength={60} disabled={!editable}
              onChange={(event) => setName(event.target.value)} />
            <span className="qr-editor-hint">{t('Название общее для кассы, кухни и гостевых меню.')}</span>
          </label>
        </div>
        {editable && <EditorFooter saving={update.isPending} canSave={dirty} onClose={onClose} />}
      </form>
    </Modal>
  );
}

export function PhotoGlyph() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <circle cx="8.5" cy="9.5" r="1.6" />
      <path d="m4 18 5.2-5.2a1.5 1.5 0 0 1 2.1 0L14 15.5l1.7-1.7a1.5 1.5 0 0 1 2.1 0L20 16" />
    </svg>
  );
}
