// Port of PWA features/admin/pages/apps/AppsPage.tsx (+ apps.css). The cards are coloured and do not follow the
// light or dark theme of the cabinet.
import React, { useMemo, useState } from 'react';
import { Image, Linking, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import QRCode from 'react-native-qrcode-svg';
import { BrandLogo } from '@/components/BrandLogo';
import { FastPressable } from '@/components/FastPressable';
import { ScrollView } from '@/components/themed';
import { Text } from '@/components/typography';
import { WEB_URL } from '@/config/env';
import { useT } from '@/lib/i18n';
import { colors, ThemeScope } from '@/theme';
import {
  firstMenuLink, qrPreviewMenu, useQrAdminSettings, useQrCodeTables, useQrMenuContent, type AppsView,
} from '@/services/api/qrMenu';
import { QrGuestScreen, Scaled, SCREEN_W } from '../qr/QrPhonePreview';

const APP_STORE_URL = 'https://apps.apple.com/kg/app/edu-pos/id6843497085';

const APP_FEATURES = [
  'Официант принимает заказы у стола',
  'Кухня и бар видят заказы сразу',
  'Уведомления приходят на телефон',
];

/** В телефоне на карточке хватает нескольких блюд из каждой категории. */
const DISHES_PER_CATEGORY = 4;
const menuShot = require('../../../../assets/apps/app-menu.webp');
const tablesShot = require('../../../../assets/apps/app-tables.webp');
/** The screenshots are 920×2000. */
const SHOT_RATIO = 920 / 2000;

function Check() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={10} fill="#1d1d22" />
      <Path d="m7.5 12.3 3 3 6-6.4" fill="none" stroke="#e6dff7" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function AppleLogo() {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path fill="#fffffe" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </Svg>
  );
}

function GooglePlayLogo() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Path fill="#4285f4" d="M1.337.924a1.486 1.486 0 0 0-.112.568v21.017c0 .217.045.419.124.6l11.155-11.087L1.337.924z" />
      <Path fill="#ea4335" d="m13.544 10.989 3.258-3.238L3.45.195a1.466 1.466 0 0 0-.946-.179l11.04 10.973z" />
      <Path fill="#34a853" d="m13.544 13.056-11 10.933c.298.036.612-.016.906-.183l13.324-7.54-3.23-3.21z" />
      <Path fill="#fbbc04" d="m22.018 13.298-3.919 2.218-3.515-3.493 3.543-3.521 3.891 2.202a1.49 1.49 0 0 1 0 2.594z" />
    </Svg>
  );
}

/** Код на табличке настоящий: ведёт в меню первого стола, если столы уже заведены. */
function TentCode() {
  const tables = useQrCodeTables();
  const link = firstMenuLink(tables.data) ?? WEB_URL;
  return <View style={styles.tentCode}><QRCode value={link} size={62} quietZone={0} ecl="M" /></View>;
}

/**
 * Экран телефона на карточке QR-меню — экран гостя с меню и оформлением этого заведения, с блюд.
 * Только картинка: нажатия внутрь не проходят.
 */
function GuestScreen() {
  const settings = useQrAdminSettings();
  const content = useQrMenuContent();
  const menu = useMemo(() => {
    if (!settings.data || !content.data) return null;
    const full = qrPreviewMenu(settings.data, content.data);
    const taken = new Map<string, number>();
    const dishes = full.dishes.filter((dish) => {
      if (dish.isSet || !dish.isAvailable) return false;
      const count = taken.get(dish.categoryId) ?? 0;
      taken.set(dish.categoryId, count + 1);
      return count < DISHES_PER_CATEGORY;
    });
    return dishes.length > 0 ? { ...full, dishes } : null;
  }, [settings.data, content.data]);

  return (
    <View style={styles.screenClip} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Scaled width={SCREEN_W} height={883} scale={0.4122}>
        {menu ? <QrGuestScreen menu={menu} still /> : (
          // Меню ещё грузится или в нём пока нет блюд — показываем контур экрана.
          <View style={styles.stub}>
            <View style={[styles.stubBlock, styles.stubTitle]} />
            <View style={[styles.stubBlock, styles.stubTabs]} />
            <View style={styles.stubRow}><View style={styles.stubCard} /><View style={styles.stubCard} /></View>
            <View style={styles.stubRow}><View style={styles.stubCard} /><View style={styles.stubCard} /></View>
          </View>
        )}
      </Scaled>
    </View>
  );
}

/** «Все приложения»: мобильное приложение и QR-меню — карточками, как каталог приложений в Poster. */
export function AppsScreen({ onOpen }: { onOpen: (view: AppsView) => void }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const [gridWidth, setGridWidth] = useState(0);
  const wide = width >= 1100;
  const artBeside = (gridWidth || width) >= 720;
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <ThemeScope mode="light">
        <View style={[styles.grid, wide && styles.gridWide]} onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}>
          <View style={[styles.card, styles.hero, wide && styles.heroWide, artBeside && styles.heroRow]}>
            <View style={[styles.heroCopy, artBeside && styles.heroCopyRow]}>
              <View style={styles.heroTitle} accessible accessibilityRole="header" accessibilityLabel={`EDU POS ${t('в телефоне')}`}>
                <BrandLogo height={30} />
                <Text style={styles.heroTitleText}>{t('в телефоне')}</Text>
              </View>
              <View style={styles.features}>
                {APP_FEATURES.map((feature) => (
                  <View key={feature} style={styles.feature}><Check /><Text style={styles.featureText}>{t(feature)}</Text></View>
                ))}
              </View>
              <View style={styles.stores}>
                <FastPressable accessibilityRole="link" accessibilityLabel={`${t('Загрузите в')} App Store`} style={styles.store}
                  onPress={() => { void Linking.openURL(APP_STORE_URL).catch(() => undefined); }}>
                  <AppleLogo />
                  <View><Text style={styles.storeSmall}>{t('Загрузите в')}</Text><Text style={styles.storeName}>App Store</Text></View>
                </FastPressable>
                <View style={[styles.store, styles.storeSoon]} accessibilityState={{ disabled: true }}>
                  <GooglePlayLogo />
                  <View><Text style={[styles.storeSmall, styles.storeSoonText]}>{t('Скоро в')}</Text><Text style={[styles.storeName, styles.storeSoonText]}>Google Play</Text></View>
                </View>
              </View>
            </View>
            <View style={artBeside ? styles.heroArtRow : styles.heroArt} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <View style={artBeside ? styles.heroArtFill : styles.heroArtCentre}>
                <View style={[styles.phone, styles.phoneBack, artBeside && styles.phoneBackRow]}><Image source={menuShot} style={styles.shot} /></View>
                <View style={[styles.phone, styles.phoneFront, artBeside && styles.phoneFrontRow]}><Image source={tablesShot} style={styles.shot} /></View>
              </View>
            </View>
          </View>

          <FastPressable accessibilityRole="button" accessibilityLabel={t('QR-меню, заказы, отзывы')} style={[styles.card, styles.qr, wide && styles.qrWide]}
            onPress={() => onOpen('qr')}>
            <Text style={styles.qrTitle}>{t('QR-меню, заказы, отзывы')}</Text>
            <View style={styles.arrow}>
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#b3b3c2" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M5 12h14M13 6l6 6-6 6" />
              </Svg>
            </View>
            <View style={styles.qrArt} pointerEvents="none">
              <View style={styles.qrArtCentre}>
                <View style={styles.tent}>
                  <Text style={styles.tentLabel}>QR-МЕНЮ</Text>
                  <TentCode />
                  <BrandLogo height={9} />
                </View>
                <View style={[styles.phone, styles.phoneMenu]}>
                  <View style={styles.status}>
                    <Text style={styles.statusTime}>9:41</Text>
                    <View style={styles.island} />
                    <View style={styles.battery} />
                  </View>
                  <GuestScreen />
                </View>
              </View>
            </View>
          </FastPressable>
        </View>
      </ThemeScope>
    </ScrollView>
  );
}

// '#fffffe' stands for white: the app's dark theme repaints pure white surfaces, and these cards keep their colours.
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  content: { padding: 16, paddingBottom: 32 },
  grid: { gap: 16 },
  gridWide: { flexDirection: 'row' },
  card: { minHeight: 324, overflow: 'hidden', borderRadius: 20 },

  phone: { position: 'absolute', overflow: 'hidden', borderWidth: 6, borderColor: '#111114', borderRadius: 30, backgroundColor: '#111114',
    shadowColor: '#241452', shadowOpacity: 0.28, shadowRadius: 17, shadowOffset: { width: 0, height: 18 }, elevation: 8 },
  shot: { width: '100%', height: undefined, aspectRatio: SHOT_RATIO, borderRadius: 24 },

  hero: { backgroundColor: '#e6dff7' },
  heroWide: { flex: 2 },
  heroRow: { flexDirection: 'row' },
  heroCopy: { paddingTop: 28, paddingHorizontal: 22, paddingBottom: 22 },
  heroCopyRow: { flex: 1, minWidth: 0, justifyContent: 'center', paddingVertical: 30, paddingLeft: 40, paddingRight: 16 },
  heroTitle: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2 },
  heroTitleText: { color: '#1d1d22', fontSize: 30, lineHeight: 36, fontWeight: '700', letterSpacing: -0.6 },
  features: { gap: 10, marginTop: 18 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  featureText: { flex: 1, color: '#1d1d22', fontSize: 16, lineHeight: 22 },
  stores: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 22 },
  store: { minWidth: 150, height: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 12, paddingRight: 16, borderRadius: 10,
    backgroundColor: '#111114' },
  storeSmall: { color: '#fffffe', fontSize: 10.5, lineHeight: 13, opacity: 0.85 },
  storeName: { color: '#fffffe', fontSize: 17, lineHeight: 20, fontWeight: '600' },
  storeSoon: { backgroundColor: 'rgba(255, 255, 254, 0.6)', borderWidth: 1.5, borderColor: '#b9b1d6' },
  storeSoonText: { color: '#55516a' },
  heroArt: { height: 230, alignItems: 'center' },
  heroArtCentre: { width: 300, height: 230 },
  heroArtRow: { width: 300 },
  heroArtFill: { flex: 1 },
  phoneBack: { left: 0, top: 44, width: 158 },
  phoneFront: { left: 124, top: 0, width: 164 },
  phoneBackRow: { top: 84 },
  phoneFrontRow: { top: 40 },

  qr: { backgroundColor: '#5a22d6' },
  qrWide: { flex: 1 },
  qrTitle: { paddingTop: 22, paddingLeft: 24, paddingRight: 70, color: '#fffffe', fontSize: 24, lineHeight: 38, fontWeight: '700', letterSpacing: -0.2 },
  arrow: { position: 'absolute', right: 24, top: 24, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fffffe' },
  qrArt: { ...StyleSheet.absoluteFill, alignItems: 'center' },
  qrArtCentre: { width: 248, height: '100%' },
  tent: { position: 'absolute', left: 0, top: 164, width: 104, alignItems: 'center', gap: 7, paddingTop: 11, paddingHorizontal: 10, paddingBottom: 10,
    borderRadius: 8, backgroundColor: '#fffffe', transform: [{ rotate: '-5deg' }],
    shadowColor: '#14083c', shadowOpacity: 0.3, shadowRadius: 11, shadowOffset: { width: 0, height: 10 }, elevation: 6 },
  tentLabel: { color: '#111318', fontSize: 9, lineHeight: 12, fontWeight: '700', letterSpacing: 0.4 },
  tentCode: { width: 62, height: 62, backgroundColor: '#fffffe' },
  phoneMenu: { left: 69, top: 145, width: 174, height: 400, backgroundColor: '#fffffe' },
  status: { height: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 3, paddingLeft: 18, paddingRight: 14,
    backgroundColor: '#fffffe', borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  statusTime: { color: '#111318', fontSize: 9, lineHeight: 12, fontWeight: '600' },
  island: { position: 'absolute', left: 58, top: 6, width: 46, height: 13, borderRadius: 7, backgroundColor: '#111114' },
  battery: { width: 17, height: 8, borderRadius: 2.5, backgroundColor: '#111318' },
  screenClip: { width: 162, height: 364, overflow: 'hidden', backgroundColor: '#f5f4f2' },
  stub: { flex: 1, gap: 22, paddingVertical: 26, paddingHorizontal: 16, backgroundColor: '#fffffe' },
  stubBlock: { borderRadius: 22, backgroundColor: '#eeedeb' },
  stubTitle: { width: '62%', height: 38 },
  stubTabs: { width: '86%', height: 22 },
  stubRow: { flexDirection: 'row', gap: 12 },
  stubCard: { flex: 1, aspectRatio: 1, borderRadius: 26, backgroundColor: '#eeedeb' },
});
