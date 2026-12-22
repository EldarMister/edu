// Port of PWA MenuEntryPhoto.tsx: cover search on Wikimedia Commons, file upload and link; a small picture in a modifier row (thumb).
import React, { useState, type ReactNode } from 'react';
import { Image, StyleSheet } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';
import { useQuery } from '@tanstack/react-query';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, radius, spacing } from '@/theme';
import { downloadMenuPhoto, downscaleToDataUrl, isSupportedImageType, pickImageFile, resolveApiImage, searchMenuPhotos } from './menuImage';
import { nameInitials } from './menuCatalogue';
import { MenuDialog } from './MenuWorkspaceUi';

export function MenuEntryPhoto({ name, imageUrl, loading, onImage, onBusy, children, thumb = false, cover = false, disabled = false }: {
  name: string; imageUrl: string; loading: boolean; onImage: (value: string) => void; onBusy: (value: boolean) => void; children?: ReactNode;
  /** A small picture in a table row (modifier photo), as in Poster; a tap opens the same dialog. */
  thumb?: boolean;
  /** The cover tile of a card: the picture, or the initials of the name on grey; a tap opens the same dialog. */
  cover?: boolean;
  disabled?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'search' | 'upload'>('search');
  const [query, setQuery] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [error, setError] = useState('');
  const photos = useQuery({
    queryKey: ['menu-photos', searchTerm],
    queryFn: ({ signal }) => searchMenuPhotos(searchTerm, signal),
    enabled: open && tab === 'search' && !!searchTerm,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  function search() {
    const term = query.trim();
    setError('');
    if (term && term === searchTerm) void photos.refetch();
    else setSearchTerm(term);
  }
  async function loadImage(load: () => Promise<string | null>, closeAfter = false) {
    onBusy(true);
    setError('');
    try {
      const image = await load();
      if (image == null) return;
      onImage(image);
      setPhotoUrl('');
      if (closeAfter) setOpen(false);
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      onBusy(false);
    }
  }
  async function pickFile() {
    const file = await pickImageFile();
    if (!file) return null;
    if (!isSupportedImageType(file.mimeType)) throw new Error('Фото можно загрузить в PNG, JPG или WEBP.');
    return downscaleToDataUrl(file.uri);
  }
  function previewUrl() {
    if (loading || !photoUrl.trim()) return;
    if (!/^https?:\/\/\S+$/i.test(photoUrl.trim())) {
      setError('Укажите полную ссылку на фото, начинающуюся с https:// или http://.');
      return;
    }
    onImage(photoUrl.trim());
    setError('');
  }
  const close = () => { if (!loading) setOpen(false); };
  const preview = resolveApiImage(imageUrl);
  function openDialog() {
    setTab('search'); setQuery(name.trim()); setSearchTerm(name.trim());
    setPhotoUrl(imageUrl.startsWith('http') ? imageUrl : ''); setError(''); setOpen(true);
  }
  const initials = nameInitials(name);
  return <>
    {cover ? <FastPressable accessibilityRole="button" disabled={disabled} onPress={openDialog}
      accessibilityLabel={t(imageUrl ? 'Изменить фото' : 'Добавить фото')} style={styles.cover}>
      {preview ? <Image source={{ uri: preview }} style={styles.rowThumbImage} resizeMode="cover" />
        : initials ? <Text style={styles.coverText}>{initials}</Text> : <PwaIcon name="plus" size={24} color="#FFFFFF" />}
    </FastPressable> : thumb ? <FastPressable accessibilityRole="button" disabled={disabled} onPress={openDialog}
      accessibilityLabel={t(imageUrl ? 'Изменить фото' : 'Добавить фото') + ': ' + (name || t('модификатор'))}
      style={[styles.rowThumb, disabled && styles.rowThumbDisabled]}>
      {preview ? <Image source={{ uri: preview }} style={styles.rowThumbImage} resizeMode="cover" />
        : <Svg width={18} height={14} viewBox="0 0 18 14" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Rect x={0.5} y={0.5} width={17} height={13} rx={3} fill="none" stroke={colors.primary} />
          <Circle cx={9} cy={7} r={3.5} fill="none" stroke={colors.primary} />
        </Svg>}
    </FastPressable> : <View style={styles.row}>
      {preview ? <Image source={{ uri: preview }} accessibilityLabel={name || t('Фото позиции')} style={styles.thumb} /> : null}
      <Button title={imageUrl ? 'Изменить фото' : '+ Добавить фото'} variant="secondary" size="md" onPress={openDialog} />
      {children}
    </View>}
    {open ? <MenuDialog title="Фото позиции" tall dismissible={!loading} onClose={close}
      footer={<Button title="Готово" size="md" disabled={loading} onPress={close} />}>
      <View style={styles.tabs} accessibilityLabel={t('Источник фотографии')}>
        <FastPressable accessibilityRole="button" accessibilityState={{ selected: tab === 'search' }} disabled={loading}
          onPress={() => { setTab('search'); setError(''); }} style={[styles.tab, tab === 'search' && styles.tabActive]}>
          <Text style={[styles.tabText, tab === 'search' && styles.tabTextActive]} translate>Поиск картинок</Text></FastPressable>
        <FastPressable accessibilityRole="button" accessibilityState={{ selected: tab === 'upload' }} disabled={loading}
          onPress={() => { setTab('upload'); setError(''); }} style={[styles.tab, tab === 'upload' && styles.tabActive]}>
          <Text style={[styles.tabText, tab === 'upload' && styles.tabTextActive]} translate>Загрузка</Text></FastPressable>
        {imageUrl ? <FastPressable accessibilityRole="button" disabled={loading} style={styles.removeTab}
          onPress={() => { onImage(''); setPhotoUrl(''); setError(''); }}><Text style={styles.danger} translate>Удалить фото</Text></FastPressable> : null}
      </View>
      {tab === 'search' ? <>
        <View style={styles.searchRow}>
          <TextInput style={[styles.input, styles.flex]} accessibilityLabel={t('Поиск фото')} placeholder={t('Например, бутерброд')}
            placeholderTextColor={colors.textLight} value={query} maxLength={120} editable={!loading} returnKeyType="search"
            onChangeText={setQuery} onSubmitEditing={search} />
          <Button title="Найти" size="md" disabled={loading || !query.trim()} onPress={search} />
        </View>
        {!searchTerm ? <Text style={styles.secondary} translate>Введите название блюда или продукта.</Text>
          : photos.isFetching ? <Text style={styles.secondary} translate>Ищем фотографии…</Text>
          : photos.isError ? <Text accessibilityRole="alert" style={styles.danger} translate>Поиск недоступен. Повторите запрос или загрузите фото с компьютера.</Text>
          : !photos.data?.length ? <Text style={styles.secondary} translate>Фото не нашлись. Попробуйте другой запрос.</Text>
          : <>
            <View style={styles.grid}>
              {photos.data.map((photo) => <FastPressable key={photo.id} accessibilityRole="button" accessibilityLabel={photo.title} disabled={loading}
                style={styles.photo} onPress={() => void loadImage(() => downloadMenuPhoto(photo.url), true)}>
                <Image source={{ uri: photo.url }} style={styles.photoImage} resizeMode="cover" />
              </FastPressable>)}
            </View>
            <Text style={styles.muted} translate>Источник фото · Wikimedia Commons</Text>
          </>}
        {loading ? <Text style={styles.secondary} translate>Загружаем выбранное фото…</Text> : null}
      </> : <>
        {preview ? <Image source={{ uri: preview }} accessibilityLabel={name || t('Фото позиции')} style={styles.largeThumb} /> : null}
        <Button title={loading ? 'Загрузка…' : 'Выбрать файл'} variant="secondary" size="md" disabled={loading} onPress={() => void loadImage(pickFile)} />
        <FastPressable accessibilityRole="button" accessibilityState={{ expanded: linkOpen }} onPress={() => setLinkOpen(!linkOpen)}>
          <Text style={styles.link} translate>Добавить по ссылке</Text></FastPressable>
        {linkOpen ? <View style={styles.searchRow}>
          <TextInput style={[styles.input, styles.flex]} accessibilityLabel={t('Ссылка на фото')} placeholder="https://…" autoCapitalize="none"
            keyboardType="url" placeholderTextColor={colors.textLight} value={photoUrl} editable={!loading} onChangeText={setPhotoUrl}
            onSubmitEditing={previewUrl} />
          <Button title="По ссылке" variant="secondary" size="md" disabled={loading || !photoUrl.trim()} onPress={previewUrl} />
        </View> : null}
      </>}
      {error ? <Text accessibilityRole="alert" style={styles.danger} translate>{error}</Text> : null}
    </MenuDialog> : null}
  </>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.lg, rowGap: spacing.md },
  thumb: { width: 96, height: 72, borderRadius: 6, borderWidth: 1, borderColor: colors.border },
  // PWA .poster-techcard-cover: 109 × 79, grey with white initials.
  cover: { width: 109, height: 79, borderRadius: 6, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#A1A1A1' },
  coverText: { fontSize: 36, lineHeight: 42, color: '#FFFFFF' },
  // PWA .modifier-photo > button: 46 × 38, the control border; a picture outline while there is no photo.
  rowThumb: { width: 46, maxWidth: '100%', height: 38, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1,
    borderColor: colors.border, borderRadius: 4, backgroundColor: colors.white },
  rowThumbDisabled: { opacity: 0.6 },
  rowThumbImage: { width: '100%', height: '100%' },
  largeThumb: { width: 128, height: 96, borderRadius: 6, borderWidth: 1, borderColor: colors.border },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  tab: { height: 40, paddingHorizontal: 14, borderRadius: radius.sm, justifyContent: 'center' },
  tabActive: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  tabText: { fontSize: 14, color: colors.textSecondary },
  tabTextActive: { color: colors.primary },
  removeTab: { marginLeft: 'auto', height: 40, justifyContent: 'center', paddingHorizontal: 8 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: { height: 40, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, fontSize: 14,
    color: colors.textPrimary, backgroundColor: colors.white },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  photo: { width: '48%', aspectRatio: 4 / 3, borderRadius: 6, borderWidth: 1, borderColor: colors.border, overflow: 'hidden', backgroundColor: colors.background },
  photoImage: { width: '100%', height: '100%' },
  secondary: { fontSize: 14, color: colors.textSecondary },
  muted: { fontSize: 12, color: colors.textSecondary },
  link: { fontSize: 14, color: colors.primary },
  danger: { fontSize: 14, color: colors.danger },
});
