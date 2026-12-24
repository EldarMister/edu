// Port of PWA features/admin/pages/qr/QrMenuEditors.tsx.
import React, { useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import { useCategoryMutations, useDishMutations } from '@/services/api/admin';
import { useMenuChannel, useRefreshMenuContent, type QrAdminCategory, type QrAdminDish } from '@/services/api/qrMenu';
import { downscaleToDataUrl, isSupportedImageType, pickImageFile, resolveApiImage } from '../menuImage';
import { DialogButtons, MenuDialog } from '../MenuWorkspaceUi';
import { PhotoGlyph } from './qrUi';
import { useQrNotify } from './useQrSettingsDraft';

const DESCRIPTION_MAX = 300;

/** Picks a PNG/JPG/WebP and returns it downscaled as a data URL; null when the picker was cancelled. */
export async function pickQrImage(maxDim?: number, quality?: number, background?: string): Promise<string | null> {
  const file = await pickImageFile();
  if (!file) return null;
  if (!isSupportedImageType(file.mimeType)) throw new Error('Фото можно загрузить в PNG, JPG или WEBP.');
  return downscaleToDataUrl(file.uri, maxDim, quality, background);
}

/** Several pictures at once, no more than `limit` (PWA `<input type="file" multiple>`); each comes when it is ready. */
export async function pickQrImages(limit: number, maxDim: number, quality: number, each: (image: string) => Promise<unknown>) {
  const result = await DocumentPicker.getDocumentAsync({ type: ['image/png', 'image/jpeg', 'image/webp'], copyToCacheDirectory: true, multiple: true });
  if (result.canceled) return;
  for (const file of result.assets.slice(0, Math.max(0, limit))) {
    if (!isSupportedImageType(file.mimeType)) throw new Error('Фото можно загрузить в PNG, JPG или WEBP.');
    await each(await downscaleToDataUrl(file.uri, maxDim, quality));
  }
}

function EditorFooter({ saving, canSave, onClose, onSave }: { saving: boolean; canSave: boolean; onClose: () => void; onSave: () => void }) {
  return (
    <DialogButtons>
      <Button title="Отмена" variant="secondary" size="md" onPress={onClose} style={styles.footerButton} />
      <Button title={saving ? 'Сохраняем…' : 'Сохранить'} size="md" disabled={!canSave || saving} onPress={onSave} style={styles.footerButton} />
    </DialogButtons>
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
  const [name, setName] = useState(dish.name);
  const [description, setDescription] = useState(dish.description ?? '');
  // undefined — фото не трогали, '' — убрать, data URL — новое.
  const [image, setImage] = useState<string | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const shownImage = image === undefined ? resolveApiImage(dish.imageUrl) : image || null;
  const changes = {
    ...(name.trim() !== dish.name ? { name: name.trim() } : {}),
    ...(description.trim() !== (dish.description ?? '').trim() ? { description: description.trim() } : {}),
    ...(image !== undefined ? { imageUrl: image } : {}),
  };
  const dirty = Object.keys(changes).length > 0;

  async function pick() {
    setPicking(true);
    try {
      const picked = await pickQrImage();
      if (picked) setImage(picked);
    } catch (failure) {
      notify.error(failure);
    } finally {
      setPicking(false);
    }
  }

  async function save() {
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
    <MenuDialog title={`${t('Блюдо в')} ${t(menuName)}`} onClose={onClose} dismissible={!update.isPending}
      footer={editable ? <EditorFooter saving={update.isPending} canSave={dirty && !!name.trim()} onClose={onClose} onSave={() => void save()} /> : undefined}>
      <View style={styles.photoRow}>
        {shownImage ? <Image source={{ uri: shownImage }} style={styles.photo} /> : <View style={styles.photo}><PhotoGlyph /></View>}
        <View style={styles.photoSide}>
          <View style={styles.photoButtons}>
            <Button title={shownImage ? 'Заменить фото' : 'Загрузить фото'} variant="secondary" size="md" disabled={!editable || picking}
              onPress={() => void pick()} style={styles.button} />
            {shownImage ? <Button title="Убрать" variant="secondary" danger size="md" disabled={!editable} onPress={() => setImage('')} style={styles.button} /> : null}
          </View>
          <Text style={styles.hint} translate>Квадратная картинка PNG, JPG или WebP.</Text>
        </View>
      </View>
      <View>
        <Text style={styles.label} translate>Название</Text>
        <TextInput accessibilityLabel="Название" style={styles.input} value={name} maxLength={120} editable={editable} onChangeText={setName} />
        <Text style={styles.hint} translate>Название общее для кассы, кухни и гостевых меню.</Text>
      </View>
      <View>
        <Text style={styles.label} translate>Описание</Text>
        <TextInput accessibilityLabel="Описание" style={[styles.input, styles.area]} multiline numberOfLines={4} value={description}
          maxLength={DESCRIPTION_MAX} editable={editable} placeholder="Состав, вес, подача — что гостю важно знать" onChangeText={setDescription} />
        <Text style={styles.hint}>{`${description.length} / ${DESCRIPTION_MAX}`}</Text>
      </View>
    </MenuDialog>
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

  async function save() {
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
    <MenuDialog title={`${t('Категория в')} ${t(menuName)}`} onClose={onClose} dismissible={!update.isPending}
      footer={editable ? <EditorFooter saving={update.isPending} canSave={dirty} onClose={onClose} onSave={() => void save()} /> : undefined}>
      <View>
        <Text style={styles.label} translate>Название</Text>
        <TextInput accessibilityLabel="Название" style={styles.input} value={name} maxLength={60} editable={editable} onChangeText={setName}
          onSubmitEditing={() => void save()} />
        <Text style={styles.hint} translate>Название общее для кассы, кухни и гостевых меню.</Text>
      </View>
    </MenuDialog>
  );
}

const styles = StyleSheet.create({
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  photo: { width: 112, height: 112, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  photoSide: { flex: 1, minWidth: 0, gap: 8 },
  photoButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { height: 36, borderRadius: 8 },
  footerButton: { flex: 1 },
  label: { marginBottom: 6, color: colors.textPrimary, fontSize: 14, fontWeight: '500', lineHeight: 20 },
  hint: { marginTop: 6, color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  input: { height: 40, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.white, paddingHorizontal: 10,
    paddingVertical: 0, fontSize: 14, color: colors.textPrimary },
  area: { height: 96, paddingVertical: 8, textAlignVertical: 'top' },
});
