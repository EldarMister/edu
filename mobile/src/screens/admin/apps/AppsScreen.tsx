// Port of PWA features/admin/pages/apps/AppsPage.tsx (+ apps.css). The cards are coloured and do not follow the
// light or dark theme of the cabinet.
import React, { useState } from 'react';
import { Image, Linking, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { BrandLogo } from '@/components/BrandLogo';
import { FastPressable } from '@/components/FastPressable';
import { ScrollView } from '@/components/themed';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { colors, ThemeScope } from '@/theme';
import type { AppKey } from '@/services/api/qrMenu';
import { AiHeroArt, AtlasArt, OnlineMenuArt, OrdoArt, QrMenuArt, QueueBoardArt, TillArt } from './AppArt';

const APP_STORE_URL = 'https://apps.apple.com/kg/app/edu-pos/id6843497085';

const AI_FEATURES = [
  'Переносит меню с фото по категориям',
  'Составляет техкарты и поставки по накладной',
  'Отвечает на вопросы о вашем заведении',
];

const APP_FEATURES = [
  'Официант принимает заказы у стола',
  'Кухня и бар видят заказы сразу',
  'Уведомления приходят на телефон',
];

const TILL_FEATURES = [
  'Продаёт, даже когда нет интернета',
  'Печатает чеки и бегунки без окна печати',
  'Открывается на весь экран вместе с Windows',
];

const menuShot = require('../../../../assets/apps/app-menu.webp');
const tablesShot = require('../../../../assets/apps/app-tables.webp');
/** The screenshots are 920×2000. */
const SHOT_RATIO = 920 / 2000;
const WHITE = '#fffffe';

/** CSS clamp(min, cqw% of the card, max). */
const clamp = (min: number, value: number, max: number) => Math.max(min, Math.min(max, value));

function Check({ ink, paper }: { ink: string; paper: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={10} fill={ink} />
      <Path d="m7.5 12.3 3 3 6-6.4" fill="none" stroke={paper} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function AppleLogo() {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path fill={WHITE} d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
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

function Arrow() {
  return (
    <View style={styles.arrow}>
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#b3b3c2" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M5 12h14M13 6l6 6-6 6" />
      </Svg>
    </View>
  );
}

/** PWA `.apps-card--link`: the title, the arrow and the app's picture; the whole card is one button. */
function LinkCard({ title, background, ink, art, style, onPress }: {
  title: string; background: string; ink: string; art: React.ReactNode; style?: StyleProp<ViewStyle>; onPress: () => void;
}) {
  const [width, setWidth] = useState(0);
  const size = clamp(22, (width || 328) * 0.066, 27);
  return (
    <FastPressable accessibilityRole="button" accessibilityLabel={title} style={[styles.card, { backgroundColor: background }, style]}
      onPress={onPress} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {art}
      <Text style={[styles.cardTitle, { color: ink, fontSize: size, lineHeight: size * 1.6 }]}>{title}</Text>
      <Arrow />
    </FastPressable>
  );
}

/**
 * «Все приложения»: EDU AI, мобильное приложение, касса для Windows, QR-меню, онлайн-меню, табло заказов, доставка Atlas и бонусы
 * ordo + — карточками, как каталог приложений в Poster. Карточка открывает страницу «О приложении».
 */
export function AppsScreen({ onInfo }: { onInfo: (app: AppKey) => void }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const [gridWidth, setGridWidth] = useState(0);
  const wide = width >= 1100;
  const artBeside = (gridWidth || width) >= 720;
  // CSS container units of the hero cards: two thirds of the grid in three columns, else the whole grid.
  const heroWidth = wide ? ((gridWidth || width) - 32) * (2 / 3) + 16 : gridWidth || width;

  const aiHero = (
    <View style={[styles.card, styles.hero, styles.aiHero, wide && styles.span2, artBeside && styles.heroRow]}>
      <View style={[styles.heroCopy, artBeside && styles.heroCopyRow]}>
        <Text accessibilityRole="header" style={[styles.heroTitleText, styles.aiTitle, { fontSize: clamp(32, heroWidth * 0.054, 48), lineHeight: clamp(32, heroWidth * 0.054, 48) * 1.16 }]}>
          EDU AI
        </Text>
        <View style={styles.features}>
          {AI_FEATURES.map((feature) => (
            <View key={feature} style={styles.feature}><Check ink="#2b2a30" paper="#e9e0f8" /><Text style={[styles.featureText, styles.aiText]}>{t(feature)}</Text></View>
          ))}
        </View>
        <View style={styles.stores}>
          <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Узнать больше')}: EDU AI`} style={styles.more} onPress={() => onInfo('ai')}>
            <Text style={styles.moreText}>{t('Узнать больше')}</Text>
          </FastPressable>
        </View>
      </View>
      <AiHeroArt beside={artBeside} />
    </View>
  );

  const qr = <LinkCard title={t('QR-меню, заказы, отзывы')} background="#5a22d6" ink={WHITE} art={<QrMenuArt />} style={wide && styles.span1}
    onPress={() => onInfo('qr')} />;

  const mobile = (
    <View style={[styles.card, styles.hero, wide && styles.span2, artBeside && styles.heroRow]}>
      <View style={[styles.heroCopy, artBeside && styles.heroCopyRow]}>
        <View style={styles.heroTitle} accessible accessibilityRole="header" accessibilityLabel={`EDU POS ${t('в телефоне')}`}>
          <BrandLogo height={clamp(28, heroWidth * 0.046, 38) * 0.92} />
          <Text style={[styles.heroTitleText, { fontSize: clamp(28, heroWidth * 0.046, 38), lineHeight: clamp(28, heroWidth * 0.046, 38) * 1.16 }]}>
            {t('в телефоне')}
          </Text>
        </View>
        <View style={styles.features}>
          {APP_FEATURES.map((feature) => (
            <View key={feature} style={styles.feature}><Check ink="#1d1d22" paper="#e6dff7" /><Text style={styles.featureText}>{t(feature)}</Text></View>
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
  );

  const online = <LinkCard title={t('Онлайн-меню для соцсетей')} background="#ffcfae" ink="#2a1608" art={<OnlineMenuArt />} style={wide && styles.span1}
    onPress={() => onInfo('online')} />;
  // The card takes the whole width of the grid. A phone cannot install the program: the PWA has no download button there either.
  const tillWidth = gridWidth || width;
  const tillTitle = clamp(28, tillWidth * 0.046, 38);
  const till = (
    <View style={[styles.card, styles.hero, styles.tillCard, artBeside && styles.heroRow]}>
      <View style={[styles.heroCopy, artBeside && styles.heroCopyRow]}>
        <Text accessibilityRole="header" style={[styles.heroTitleText, styles.tillText, { fontSize: tillTitle, lineHeight: tillTitle * 1.16 }]} translate>
          Касса для Windows
        </Text>
        <View style={styles.features}>
          {TILL_FEATURES.map((feature) => (
            <View key={feature} style={styles.feature}><Check ink={WHITE} paper="#1f5ad0" /><Text style={[styles.featureText, styles.tillText]}>{t(feature)}</Text></View>
          ))}
        </View>
        <View style={styles.stores}>
          <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Чем она лучше браузера')}: ${t('Касса для Windows')}`} style={[styles.more, styles.tillMore]}
            onPress={() => onInfo('till')}>
            <Text style={styles.moreText}>{t('Чем она лучше браузера')}</Text>
          </FastPressable>
        </View>
      </View>
      <View style={artBeside ? [styles.tillArtRow, { width: Math.min(tillWidth * 0.52, 620) }] : styles.tillArt}><TillArt /></View>
    </View>
  );
  const queue = <LinkCard title={t('Табло заказов для зала')} background="#c9efd9" ink="#0b2417" art={<QueueBoardArt />} style={wide && styles.span1}
    onPress={() => onInfo('queue')} />;
  const atlas = <LinkCard title={t('Доставка еды через Atlas')} background="#cfe2ff" ink="#0a1b33" art={<AtlasArt />} style={wide && styles.span1}
    onPress={() => onInfo('atlas')} />;
  const ordo = <LinkCard title={t('Бонусы и скидки гостям')} background="#e7e7ec" ink="#181818" art={<OrdoArt />} style={wide && styles.span1}
    onPress={() => onInfo('ordo')} />;

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <ThemeScope mode="light">
        <View style={styles.grid} onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}>
          {wide ? <>
            {/* PWA grid of three columns: the banners take two of them. */}
            <View style={styles.row}>{aiHero}{qr}</View>
            <View style={styles.row}>{mobile}{online}</View>
            {till}
            <View style={styles.row}>{queue}{atlas}{ordo}</View>
          </> : <>
            {aiHero}{qr}{mobile}{online}{till}{queue}{atlas}{ordo}
          </>}
        </View>
      </ThemeScope>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  content: { padding: 16, paddingBottom: 32 },
  grid: { gap: 16 },
  row: { flexDirection: 'row', gap: 16 },
  span1: { flex: 1, minWidth: 0 },
  span2: { flex: 2, minWidth: 0 },
  card: { minHeight: 324, overflow: 'hidden', borderRadius: 20 },

  phone: { position: 'absolute', overflow: 'hidden', borderWidth: 6, borderColor: '#111114', borderRadius: 30, backgroundColor: '#111114',
    shadowColor: '#241452', shadowOpacity: 0.28, shadowRadius: 17, shadowOffset: { width: 0, height: 18 }, elevation: 8 },
  shot: { width: '100%', height: undefined, aspectRatio: SHOT_RATIO, borderRadius: 24 },

  hero: { backgroundColor: '#e6dff7' },
  aiHero: { backgroundColor: '#e9e0f8' },
  heroRow: { flexDirection: 'row' },
  heroCopy: { paddingTop: 28, paddingHorizontal: 22, paddingBottom: 22 },
  heroCopyRow: { flex: 1, minWidth: 0, justifyContent: 'center', paddingVertical: 30, paddingLeft: 40, paddingRight: 16 },
  heroTitle: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2 },
  heroTitleText: { color: '#1d1d22', fontWeight: '700', letterSpacing: -0.6 },
  aiTitle: { color: '#2b2a30' },
  features: { gap: 10, marginTop: 18 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  featureText: { flex: 1, color: '#1d1d22', fontSize: 16, lineHeight: 22 },
  aiText: { color: '#2b2a30' },
  stores: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 22 },
  store: { minWidth: 150, height: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 12, paddingRight: 16, borderRadius: 10,
    backgroundColor: '#111114' },
  storeSmall: { color: WHITE, fontSize: 10.5, lineHeight: 13, opacity: 0.85 },
  storeName: { color: WHITE, fontSize: 17, lineHeight: 20, fontWeight: '600' },
  storeSoon: { backgroundColor: 'rgba(255, 255, 254, 0.6)', borderWidth: 1.5, borderColor: '#b9b1d6' },
  storeSoonText: { color: '#55516a' },
  more: { height: 46, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 10, backgroundColor: WHITE,
    shadowColor: '#14123a', shadowOpacity: 0.12, shadowRadius: 1, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  moreText: { color: '#14123a', fontSize: 17, lineHeight: 22, fontWeight: '500' },
  tillCard: { backgroundColor: '#1f5ad0' },
  tillText: { color: WHITE },
  tillMore: { height: 48 },
  tillArt: { marginHorizontal: 22, marginBottom: 24 },
  tillArtRow: { alignSelf: 'center', marginTop: 34, marginRight: 44, marginBottom: 30 },
  heroArt: { height: 230, alignItems: 'center' },
  heroArtCentre: { width: 300, height: 230 },
  heroArtRow: { width: 300 },
  heroArtFill: { flex: 1 },
  phoneBack: { left: 0, top: 44, width: 158 },
  phoneFront: { left: 124, top: 0, width: 164 },
  phoneBackRow: { top: 84 },
  phoneFrontRow: { top: 40 },

  cardTitle: { paddingTop: 22, paddingLeft: 24, paddingRight: 70, fontWeight: '700', letterSpacing: -0.25 },
  arrow: { position: 'absolute', right: 24, top: 24, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: WHITE },
});
