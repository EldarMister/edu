// Port of PWA features/admin/pages/qr/QrDesignPage.tsx. The preview sits under the form (the PWA's narrow layout).
import React, { useMemo, useState } from 'react';
import { Image, StyleSheet, View as NativeView } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { FastPressable } from '@/components/FastPressable';
import { SettingsForm, SettingsGate, SettingsLink, SettingsRow, SettingsSection, settingsStyles } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import {
  DEFAULT_QR_ACCENT, normalizeAccent, QR_ACCENT_PRESETS, QR_HEX_RE, qrPreviewMenu, useMenuChannel, useQrMenuContent, useQrSlideMutations,
  type QrAdminSettings, type QrSettingsInput,
} from '@/services/api/qrMenu';
import { resolveApiImage } from '../menuImage';
import { pickQrImage, pickQrImages } from './QrMenuEditors';
import { conicColor, customColorPalette } from './customColor';
import { QrCafeLogo, QrPhonePreview, type QrTheme } from './QrPhonePreview';
import { useQrNotify, useQrSettingsDraft } from './useQrSettingsDraft';

const MAX_SLIDES = 8;

interface Form {
  displayName: string;
  accentColor: string;
  /** Ссылка на сохранённый логотип, новый логотип (data URL) или null. */
  logo: string | null;
}

function designForm(data: QrAdminSettings): Form {
  return { displayName: data.displayName, accentColor: normalizeAccent(data.accentColor), logo: data.logoUrl };
}

function designInput({ logo, ...rest }: Partial<Form>): QrSettingsInput {
  return logo === undefined ? rest : { ...rest, logo };
}

/** «Дизайн»: название, логотип, акцентный цвет и слайдер — с живым предпросмотром в рамке телефона. */
export function QrDesignPage() {
  const t = useT();
  const channel = useMenuChannel();
  const draft = useQrSettingsDraft(designForm, designInput);
  const { form, set, data } = draft;
  const content = useQrMenuContent();
  const slides = useQrSlideMutations();
  const notify = useQrNotify();
  const [hex, setHex] = useState<string | null>(null);
  const [theme, setTheme] = useState<QrTheme>('light');
  const [picking, setPicking] = useState(false);
  const [customColor, setCustomColor] = useState(false);
  const slidesBusy = picking || slides.add.isPending || slides.remove.isPending || slides.reorder.isPending;

  async function pickLogo() {
    try {
      const logo = await pickQrImage(320, 0.9);
      if (logo) set('logo', logo);
    } catch (failure) {
      notify.error(failure);
    }
  }

  async function pickSlides() {
    const room = MAX_SLIDES - (data?.slides.length ?? 0);
    if (room <= 0) return;
    setPicking(true);
    try {
      await pickQrImages(room, 1280, 0.84, (image) => slides.add.mutateAsync(image));
    } catch (failure) {
      notify.error(failure);
    } finally {
      setPicking(false);
    }
  }

  function moveSlide(index: number, delta: number) {
    if (!data) return;
    const ids = data.slides.map((slide) => slide.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    slides.reorder.mutate(ids, { onError: notify.error });
  }

  // Предпросмотр: экран гостя на текущем меню и несохранённом черновике.
  const previewMenu = useMemo(
    () => (data && form ? qrPreviewMenu(data, content.data, { name: form.displayName, logoUrl: form.logo, accentColor: form.accentColor }, channel) : null),
    [data, form, content.data, channel],
  );
  const toggleTheme = () => setTheme((current) => (current === 'dark' ? 'light' : 'dark'));

  return (
    <SettingsGate query={draft.query}>
      {() =>
        form && data && (
          <SettingsForm editable={draft.editable} dirty={draft.dirty} saving={draft.saving} onSave={draft.save}>
            <SettingsSection title="Заведение">
              <SettingsRow label="Название" hint="Показывается гостю в шапке меню. Пустое поле — название из общих настроек.">
                <TextInput
                  accessibilityLabel="Название"
                  style={settingsStyles.input}
                  value={form.displayName}
                  maxLength={60}
                  placeholder={data.cafeName}
                  onChangeText={(value) => set('displayName', value)}
                />
              </SettingsRow>
              <SettingsRow label="Логотип" hint="Квадратная картинка PNG, JPG или WebP. Без логотипа показывается знак EDU POS.">
                <View style={styles.logoRow}>
                  <QrCafeLogo url={form.logo} size={56} />
                  <Button title={form.logo ? 'Заменить' : 'Загрузить'} variant="secondary" size="md" onPress={() => void pickLogo()} style={settingsStyles.button} />
                  {form.logo ? <Button title="Убрать" variant="secondary" danger size="md" onPress={() => set('logo', null)} style={settingsStyles.button} /> : null}
                </View>
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Цвет">
              <SettingsRow label="Акцентный цвет" hint={channel === 'online' ? 'Цвет скидок и акцентов на странице гостя.'
                : 'Цвет основных кнопок, корзины и активной категории на странице гостя.'}>
                <View style={styles.swatches} accessibilityRole="radiogroup" accessibilityLabel={t('Акцентный цвет')}>
                  {QR_ACCENT_PRESETS.map((color) => {
                    const checked = form.accentColor === color;
                    return <FastPressable
                      key={color}
                      accessibilityRole="radio"
                      accessibilityState={{ checked }}
                      accessibilityLabel={color}
                      hitSlop={4}
                      style={[styles.swatchRing, checked && styles.swatchRingChecked]}
                      onPress={() => {
                        setHex(null);
                        set('accentColor', color);
                      }}
                    >
                      <View style={styles.swatch}><Swatch color={color} /></View>
                    </FastPressable>;
                  })}
                  {/* PWA: a rainbow swatch over a native colour input; here it opens a palette. */}
                  <FastPressable accessibilityRole="button" accessibilityLabel={t('Свой цвет')} hitSlop={4} style={styles.swatchRing}
                    onPress={() => setCustomColor(true)}>
                    <View style={styles.swatch}><RainbowSwatch /></View>
                  </FastPressable>
                  <TextInput
                    accessibilityLabel="HEX"
                    style={[settingsStyles.input, styles.hex, hex !== null && !QR_HEX_RE.test(hex) && settingsStyles.invalid]}
                    value={hex ?? form.accentColor}
                    maxLength={7}
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    onChangeText={(text) => {
                      const value = text.trim();
                      setHex(value);
                      if (QR_HEX_RE.test(value)) set('accentColor', value.toLowerCase());
                    }}
                    onBlur={() => setHex(null)}
                  />
                  {form.accentColor !== DEFAULT_QR_ACCENT ? (
                    <SettingsLink onPress={() => { setHex(null); set('accentColor', DEFAULT_QR_ACCENT); }}>Сбросить</SettingsLink>
                  ) : null}
                </View>
              </SettingsRow>
            </SettingsSection>

            <SettingsSection
              title="Слайдер"
              intro="Баннеры сверху меню: акции, новинки, фото зала. Лучше горизонтальные картинки 16:9. Слайды сохраняются сразу."
            >
              <View style={styles.slides}>
                {data.slides.map((slide, index) => (
                  <View key={slide.id} style={styles.slide}>
                    <Image source={{ uri: resolveApiImage(slide.imageUrl) ?? undefined }} style={StyleSheet.absoluteFill} resizeMode="cover"
                      accessibilityLabel={`${t('Слайд')} ${index + 1}`} />
                    <View style={styles.slideActions}>
                      <SlideAction label="Сдвинуть влево" glyph="←" disabled={index === 0 || slidesBusy} onPress={() => moveSlide(index, -1)} />
                      <SlideAction label="Сдвинуть вправо" glyph="→" disabled={index === data.slides.length - 1 || slidesBusy} onPress={() => moveSlide(index, 1)} />
                      <SlideAction label="Удалить слайд" glyph="✕" disabled={slidesBusy} onPress={() => slides.remove.mutate(slide.id, { onError: notify.error })} />
                    </View>
                  </View>
                ))}
                {data.slides.length < MAX_SLIDES ? (
                  <FastPressable accessibilityRole="button" disabled={slidesBusy} style={[styles.slide, styles.slideAdd]} onPress={() => void pickSlides()}>
                    <Text style={[styles.slideAddText, slidesBusy && styles.slideAddBusy]}>
                      {picking || slides.add.isPending ? t('Загружаем…') : `+ ${t('Добавить слайд')}`}
                    </Text>
                  </FastPressable>
                ) : null}
              </View>
            </SettingsSection>

            <SettingsSection>
              <View style={styles.previewHead}>
                <Text accessibilityRole="header" style={styles.previewTitle} translate>Предпросмотр</Text>
                <SettingsLink onPress={toggleTheme}>{theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}</SettingsLink>
              </View>
              {previewMenu ? <QrPhonePreview menu={previewMenu} theme={theme} onToggleTheme={toggleTheme} /> : null}
              <Text style={styles.previewNote} translate>
                {channel === 'online' ? 'Так меню увидит гость, открыв ссылку на телефоне.' : 'Так меню увидит гость на телефоне. Заказ из предпросмотра не отправляется.'}
              </Text>
            </SettingsSection>
            {customColor ? <CustomColorSheet value={form.accentColor} onClose={() => setCustomColor(false)} onPick={(color) => {
              setHex(null);
              set('accentColor', color);
              setCustomColor(false);
            }} /> : null}
          </SettingsForm>
        )
      }
    </SettingsGate>
  );
}

/** PWA `.qr-swatch--custom`: the conic gradient drawn as thin wedges. */
function RainbowSwatch() {
  const wedges = 48;
  const point = (index: number) => {
    const angle = (index / wedges) * 2 * Math.PI;
    return `${16 + 17 * Math.sin(angle)} ${16 - 17 * Math.cos(angle)}`;
  };
  return <Svg width={32} height={32}>
    {Array.from({ length: wedges }, (_, index) => <Path key={index} fill={conicColor((index + 0.5) / wedges)}
      d={`M16 16L${point(index)}L${point(index + 1.05)}Z`} />)}
  </Svg>;
}

const PALETTE = customColorPalette();

/** The palette «Свой цвет» opens: a tap picks the colour, as the PWA's native colour input. */
function CustomColorSheet({ value, onPick, onClose }: { value: string; onPick: (color: string) => void; onClose: () => void }) {
  const t = useT();
  return <BottomSheet visible modal={448} title="Свой цвет" onClose={onClose}>
    <SheetScrollView contentContainerStyle={styles.palette}>
      {PALETTE.map((row, rowIndex) => <View key={rowIndex} style={styles.paletteRow}>
        {row.map((color) => <FastPressable key={color} accessibilityRole="radio" accessibilityState={{ checked: value === color }}
          accessibilityLabel={color} onPress={() => onPick(color)}
          style={[styles.paletteCell, { backgroundColor: color }, value === color && styles.paletteCellChecked]} />)}
      </View>)}
      <Text style={styles.paletteHint}>{t('Свой цвет')}: {value}</Text>
    </SheetScrollView>
  </BottomSheet>;
}

/** A plain native view, so the app's dark theme leaves the guest's colour alone. */
function Swatch({ color }: { color: string }) {
  return <NativeView style={[styles.swatchFill, { backgroundColor: color }]} />;
}

function SlideAction({ label, glyph, disabled, onPress }: { label: string; glyph: string; disabled: boolean; onPress: () => void }) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} hitSlop={3}
    style={[styles.slideAction, disabled && styles.slideActionDisabled]} onPress={onPress}>
    <Text style={styles.slideGlyph}>{glyph}</Text>
  </FastPressable>;
}

const styles = StyleSheet.create({
  logoRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  swatchRing: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  swatchRingChecked: { borderColor: colors.textPrimary },
  swatch: { width: 32, height: 32, borderRadius: 16, overflow: 'hidden' },
  swatchFill: { width: 32, height: 32 },
  palette: { gap: 6, paddingBottom: 8 },
  paletteRow: { flexDirection: 'row', gap: 6 },
  paletteCell: { flex: 1, aspectRatio: 1, maxWidth: 36, borderRadius: 6, borderWidth: 1, borderColor: 'rgba(0,0,0,0.12)' },
  paletteCellChecked: { borderWidth: 2, borderColor: colors.textPrimary },
  paletteHint: { marginTop: 6, fontSize: 13, color: colors.textMuted },
  hex: { width: 104 },
  slides: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, maxWidth: 903, paddingTop: 8 },
  slide: { flexGrow: 1, flexBasis: 150, maxWidth: 300, aspectRatio: 16 / 9, overflow: 'hidden', borderRadius: 12, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.background },
  slideActions: { position: 'absolute', right: 6, bottom: 6, flexDirection: 'row', gap: 4 },
  // Not #FFFFFF: the buttons lie on a photo and stay light in the dark theme.
  slideAction: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255, 255, 254, 0.94)' },
  slideActionDisabled: { opacity: 0.45 },
  slideGlyph: { color: '#17181c', fontSize: 14, lineHeight: 16 },
  slideAdd: { alignItems: 'center', justifyContent: 'center', borderStyle: 'dashed' },
  slideAddText: { color: colors.primary, fontSize: 14 },
  slideAddBusy: { color: colors.textMuted },
  previewHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  previewTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', lineHeight: 20 },
  previewNote: { marginTop: 12, color: colors.textMuted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
});
