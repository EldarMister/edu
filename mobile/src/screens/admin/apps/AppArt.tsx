// Port of PWA features/admin/pages/apps/AppArt.tsx (+ the art rules of apps.css): the pictures of the app cards
// in «Все приложения» and on the app info pages, and the app icons. The pictures keep their own colours in the dark
// theme of the cabinet ('#fffffe' stands for white: the dark theme repaints pure white surfaces).
import React, { useMemo, useState } from 'react';
import { Image, StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import QRCode from 'react-native-qrcode-svg';
import { BrandLogo } from '@/components/BrandLogo';
import { Text } from '@/components/typography';
import { WEB_URL } from '@/config/env';
import { BRAND, E_PATH } from '@/features/splash/brand';
import { ThemeScope } from '@/theme';
import {
  firstMenuLink, MenuChannelProvider, onlineMenuLink, qrPreviewMenu, useOnlineMenuStatus, useQrAdminSettings, useQrCodeTables,
  useQrMenuContent, type AppKey, type MenuChannel,
} from '@/services/api/qrMenu';
import { Scaled, SCREEN_W } from '../qr/PhoneStage';
import { QrGuestScreen } from '../qr/QrPhonePreview';

const WHITE = '#fffffe';
/** В телефоне на карточке хватает нескольких блюд из каждой категории. */
const DISHES_PER_CATEGORY = 4;
/** Экран гостя нарисован в настоящую ширину телефона (393 × 883) и уменьшен до рамки. */
const SCREEN_SCALE = 0.4122;
const SCREEN_H = 883;
export const atlasIcon = require('../../../../assets/apps/app-atlas.png');
const tillShot = require('../../../../assets/apps/app-till.webp');

/** Art text keeps its pixel size: it is part of a picture, not of the page. */
function T({ style, children, numberOfLines }: { style?: StyleProp<TextStyle>; children: React.ReactNode; numberOfLines?: number }) {
  return <Text allowFontScaling={false} numberOfLines={numberOfLines} style={style}>{children}</Text>;
}

/** PWA `.apps-art`: the picture covers the card; positions are worked out from its width as in the CSS. */
function ArtFrame({ children, style }: { children: (width: number) => React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const [width, setWidth] = useState(0);
  return (
    <View style={[StyleSheet.absoluteFill, style]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <ThemeScope mode="light">{width > 0 ? children(width) : null}</ThemeScope>
    </View>
  );
}

/** Знак ordo +: кольцо и плюс, как на значке приложения. */
export function OrdoMark({ size = 24, color = '#181818' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 96 96" fill="none" stroke={color}>
      <Circle cx={37} cy={58} r={16.4} strokeWidth={11} />
      <Path d="M68.500 20.200v17M60 28.700h17" strokeWidth={7.3} strokeLinecap="round" />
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
 * Экран телефона на карточке приложения — экран гостя с меню и оформлением этого заведения, с блюд.
 * Только картинка: нажатия внутрь не проходят. mode — как меню видит гость: со столом и «+» (qr) или только просмотр (online).
 */
function GuestScreenView({ mode }: { mode: MenuChannel }) {
  const settings = useQrAdminSettings();
  const content = useQrMenuContent();
  const menu = useMemo(() => {
    if (!settings.data || !content.data) return null;
    const full = qrPreviewMenu(settings.data, content.data, undefined, mode);
    const taken = new Map<string, number>();
    const dishes = full.dishes.filter((dish) => {
      if (dish.isSet || !dish.isAvailable) return false;
      const count = taken.get(dish.categoryId) ?? 0;
      taken.set(dish.categoryId, count + 1);
      return count < DISHES_PER_CATEGORY;
    });
    return dishes.length > 0 ? { ...full, dishes } : null;
  }, [settings.data, content.data, mode]);

  return (
    <Scaled width={SCREEN_W} height={SCREEN_H} scale={SCREEN_SCALE}>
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
  );
}

/** PWA `.apps-phone--menu`: the phone frame with the status bar; its screen is drawn at 393 dp and shrunk. */
function PhoneFrame({ left, top, shadow, children }: { left: number; top: number; shadow: string; children: React.ReactNode }) {
  return (
    <View style={[styles.phone, styles.phoneMenu, { left, top, shadowColor: shadow }]}>
      <View style={styles.status}>
        <T style={styles.statusTime}>9:41</T>
        <View style={styles.island} />
        <View style={styles.battery} />
      </View>
      <View style={styles.screenClip}>{children}</View>
    </View>
  );
}

/** Телефон с гостевым меню. source — из какого кабинета брать меню и оформление. */
function MenuPhone({ source, mode, left, top, shadow }: { source: MenuChannel; mode: MenuChannel; left: number; top: number; shadow: string }) {
  return (
    <PhoneFrame left={left} top={top} shadow={shadow}>
      <MenuChannelProvider value={source}>
        <GuestScreenView mode={mode} />
      </MenuChannelProvider>
    </PhoneFrame>
  );
}

/** Рисунок приложения «QR-меню»: табличка с кодом стола и телефон с меню гостя. `shot` — на странице «О приложении». */
export function QrMenuArt({ shot = false }: { shot?: boolean }) {
  return (
    <ArtFrame>
      {(width) => <>
        <View style={[styles.tent, { left: width / 2 - 124, top: shot ? 76 : 164 }]}>
          <T style={styles.tentLabel}>QR-МЕНЮ</T>
          <TentCode />
          <BrandLogo height={9} />
        </View>
        <MenuPhone source="qr" mode="qr" left={width / 2 - 55} top={shot ? 44 : 145} shadow="#14083c" />
      </>}
    </ArtFrame>
  );
}

const ART_SOCIALS: Array<{ key: string; icon: React.ReactNode }> = [
  { key: 'instagram', icon: <><Rect x={3.5} y={3.5} width={17} height={17} rx={5} /><Circle cx={12} cy={12} r={4} /><Circle cx={17.2} cy={6.8} r={0.9} fill={WHITE} /></> },
  { key: 'tiktok', icon: <Path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5M14 3c.3 2.6 2 4.5 4.5 4.8" /> },
  { key: 'telegram', icon: <Path d="m3 11.5 17.5-7-3 15.5-5.5-4-3 3v-5l8-7-10 6-4-1.5Z" /> },
];

/**
 * Рисунок приложения «Онлайн-меню»: карточка со ссылкой для соцсетей и телефон с меню.
 * Пока приложение не подключено, в телефоне меню из QR-меню — именно оно скопируется при подключении.
 */
export function OnlineMenuArt({ shot = false }: { shot?: boolean }) {
  const status = useOnlineMenuStatus();
  const connected = !!status.data?.connected;
  const link = (onlineMenuLink(connected ? status.data?.slug : null) ?? `${WEB_URL}/m/vashe-kafe`).replace(/^https?:\/\//, '');
  return (
    <ArtFrame>
      {(width) => <>
        <View style={[styles.linkcard, { left: width / 2 - 172, top: shot ? 88 : 176 }]}>
          <T style={styles.tentLabel}>ОНЛАЙН-МЕНЮ</T>
          <View style={styles.linkcardUrl}><T numberOfLines={1} style={styles.linkcardUrlText}>{link}</T></View>
          <View style={styles.socials}>
            {ART_SOCIALS.map(({ key, icon }) => (
              <View key={key} style={styles.social}>
                <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={WHITE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{icon}</Svg>
              </View>
            ))}
          </View>
        </View>
        <MenuPhone source={connected ? 'online' : 'qr'} mode="online" left={width / 2 - 55} top={shot ? 44 : 145} shadow="#783408" />
      </>}
    </ArtFrame>
  );
}

const BOARD_PREPARING = [['4 мин', 'Готовится', '12'], ['2 мин', 'Принят', '07'], ['сейчас', 'Новый', '15']] as const;
const BOARD_READY = [['сейчас', '09'], ['1 мин', '04']] as const;

function BoardRow({ time, status, number, ready = false, fresh = false }: { time: string; status: string; number: string; ready?: boolean; fresh?: boolean }) {
  return (
    <View style={[styles.tvRow, fresh && styles.tvRowNew]}>
      <T numberOfLines={1} style={[styles.tvTime, fresh && styles.tvNewText]}>{time}</T>
      <T numberOfLines={1} style={[styles.tvStatus, fresh && styles.tvNewText]}>{status}</T>
      <T style={[styles.tvNumber, ready && styles.tvNumberReady, fresh && styles.tvNewText]}>{number}</T>
    </View>
  );
}

/** Рисунок приложения «Табло заказов»: монитор в зале с колонками «Готовятся» и «Готовы». */
export function QueueBoardArt({ shot = false }: { shot?: boolean }) {
  return (
    <ArtFrame>
      {(width) => {
        const tv = Math.min(width - (shot ? 64 : 48), shot ? 420 : 340);
        return (
          <View style={[styles.tv, { left: (width - tv) / 2, top: shot ? 72 : 112, width: tv }]}>
            <View style={styles.tvScreen}>
              <View style={styles.tvHead}>
                <T style={[styles.tvHeadTitle, styles.tvHeadSide]}>Готовятся</T>
                <T style={styles.tvClock}>12:45</T>
                <T style={[styles.tvHeadTitle, styles.tvHeadSide, styles.tvHeadRight]}>Готовы</T>
              </View>
              <View style={styles.tvCols}>
                <View style={[styles.tvCol, styles.tvColFirst]}>
                  {BOARD_PREPARING.map(([time, status, number]) => <BoardRow key={number} time={time} status={status} number={number} />)}
                </View>
                <View style={styles.tvCol}>
                  {BOARD_READY.map(([time, number], index) => (
                    <BoardRow key={number} time={time} status="Готов" number={number} ready fresh={index === 0} />
                  ))}
                </View>
              </View>
              <View style={styles.tvFoot}><T style={styles.tvFootText}>Очередь заказов</T></View>
            </View>
            <View style={styles.tvNeck} />
            <View style={styles.tvBase} />
          </View>
        );
      }}
    </ArtFrame>
  );
}

const ATLAS_ITEMS = [['Борщ', '×2', '360 с'], ['Плов с говядиной', '×1', '400 с']] as const;
const ATLAS_STEPS = [['Принят', 'done'], ['Готовится', 'done'], ['В пути', 'now'], ['У вас', 'next']] as const;

/** Карта доставки в телефоне гостя: путь от кафе до дома, пройденная часть бледнее, курьер на дороге. */
function AtlasMap() {
  return (
    <View style={styles.trackMap}>
      <Svg width={361} height={380} viewBox="0 0 361 380">
        <Rect width={361} height={380} fill="#e9edf2" />
        <Rect x={268} y={74} width={80} height={112} rx={18} fill="#d3ecd6" />
        <Rect x={14} y={214} width={84} height={94} rx={18} fill="#d3ecd6" />
        <G fill="none" stroke={WHITE} strokeLinecap="round">
          <Path d="M0 58H361M0 200H361M0 336H361M110 0V380M250 0V380" strokeWidth={18} />
          <Path d="M180 0V200M0 130H110M0 262H361M310 200V380" strokeWidth={9} />
        </G>
        <Path d="M60 58H250V112" fill="none" stroke="#087fff" strokeOpacity={0.35} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M250 112V262H310" fill="none" stroke="#087fff" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
        <G transform="translate(60 58)">
          <Circle r={18} fill="#111318" stroke={WHITE} strokeWidth={4} />
          <Path d="M-8-2h16a8 8 0 0 1-16 0zM-3-6v-4M3-6v-4" fill={WHITE} stroke={WHITE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </G>
        <G transform="translate(310 262)">
          <Circle r={16} fill={WHITE} stroke="#087fff" strokeWidth={5} />
          <Circle r={5} fill="#087fff" />
        </G>
        <G transform="translate(250 112)">
          <Circle r={32} fill="#087fff" fillOpacity={0.16} />
          <Circle r={19} fill="#087fff" stroke={WHITE} strokeWidth={4} />
          <Path d="M0 9 7-8 0-4-7-8z" fill={WHITE} />
        </G>
        <G transform="translate(140 94)">
          <Rect width={78} height={34} rx={17} fill="#111318" />
          <SvgText x={39} y={23} fill={WHITE} fontSize={16} fontWeight="700" textAnchor="middle">12 мин</SvgText>
        </G>
      </Svg>
    </View>
  );
}

/** Экран отслеживания доставки в приложении Atlas — в настоящих пикселях телефона (393 × 883). */
function AtlasTrackScreen() {
  return (
    <Scaled width={SCREEN_W} height={SCREEN_H} scale={SCREEN_SCALE}>
      <View style={styles.track}>
        <View style={styles.trackBar}>
          <Image source={atlasIcon} style={styles.trackBarIcon} />
          <T style={styles.trackBarTitle}>Заказ №A33FB0</T>
          <View style={styles.trackClose}>
            <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#5b6270" strokeWidth={2.6} strokeLinecap="round">
              <Path d="M6 6l12 12M18 6 6 18" />
            </Svg>
          </View>
        </View>
        <View style={styles.trackCopy}>
          <T style={styles.trackCopyTitle}>Курьер везёт заказ</T>
          <T style={styles.trackCopyText}>Будет у вас через 12 мин</T>
        </View>
        <View style={styles.trackSteps}>
          {ATLAS_STEPS.map(([label, state]) => (
            <View key={label} style={styles.trackStep}>
              <View style={[styles.trackStepBar, state !== 'next' && styles.trackStepBarOn]} />
              <T style={[styles.trackStepText, state === 'now' && styles.trackStepTextNow]}>{label}</T>
            </View>
          ))}
        </View>
        <AtlasMap />
        <View style={styles.courier}>
          <View style={styles.courierAvatar}>
            <Svg width={24} height={24} viewBox="0 0 24 24" fill="#087fff">
              <Circle cx={12} cy={8} r={4.5} />
              <Path d="M3.5 21a8.5 8.5 0 0 1 17 0z" />
            </Svg>
          </View>
          <View style={styles.courierText}>
            <T style={styles.courierName}>Азамат</T>
            <T style={styles.courierRole}>Курьер Atlas · скутер</T>
          </View>
          <View style={styles.courierCall}>
            <Svg width={22} height={22} viewBox="0 0 24 24" fill={WHITE}>
              <Path d="M6.6 10.8a15.2 15.2 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" />
            </Svg>
          </View>
        </View>
        <View style={styles.trackOrder}>
          <T style={styles.trackOrderTitle}>Ваш заказ</T>
          {ATLAS_ITEMS.map(([name, count, price]) => (
            <View key={name} style={styles.trackLine}>
              <T style={styles.trackLineName}>{name}</T>
              <T style={styles.trackLineCount}>{count}</T>
              <T style={styles.trackLinePrice}>{price}</T>
            </View>
          ))}
          <View style={[styles.trackLine, styles.trackTotal]}>
            <T style={[styles.trackLineName, styles.trackTotalText]}>Итого</T>
            <T style={[styles.trackLinePrice, styles.trackTotalText]}>760 с</T>
          </View>
        </View>
      </View>
    </Scaled>
  );
}

/**
 * Рисунок приложения «Atlas»: заказ доставки пришёл в EDU POS (чек со знаком Atlas),
 * а гость в приложении Atlas видит на карте, как курьер везёт его заказ.
 */
export function AtlasArt({ shot = false }: { shot?: boolean }) {
  return (
    <ArtFrame>
      {(width) => <>
        <View style={[styles.ticket, { left: Math.max(12, width / 2 - 172), top: shot ? 88 : 172 }]}>
          <View style={styles.ticketHead}>
            <Image source={atlasIcon} style={styles.ticketIcon} />
            <T style={styles.ticketHeadText}>ДОСТАВКА</T>
          </View>
          <T style={styles.ticketNo}>№A33FB0</T>
          {ATLAS_ITEMS.map(([name, count, price]) => (
            <View key={name} style={styles.ticketLine}>
              <T numberOfLines={1} style={styles.ticketLineName}>{`${name} ${count}`}</T>
              <T style={styles.ticketLinePrice}>{price}</T>
            </View>
          ))}
          <View style={styles.ticketFoot}>
            <T style={styles.ticketTotal}>760 с</T>
            <View style={styles.ticketAccept}><T style={styles.ticketAcceptText}>Принять</T></View>
          </View>
        </View>
        <PhoneFrame left={width / 2 - 48} top={shot ? 44 : 145} shadow="#0a3278">
          <AtlasTrackScreen />
        </PhoneFrame>
      </>}
    </ArtFrame>
  );
}

const ORDO_LINES = [['Вчера, 19:40', '+38 с'], ['12 декабря, 13:05', '+24 с'], ['8 декабря, 20:15', '−150 с']] as const;

/** Главный экран гостя в ordo + — в настоящих пикселях телефона (393 × 883). */
function OrdoHomeScreen() {
  const settings = useQrAdminSettings();
  const name = settings.data?.cafeName || 'Ваше кафе';
  return (
    <Scaled width={SCREEN_W} height={SCREEN_H} scale={SCREEN_SCALE}>
      <View style={styles.ordo}>
        <View style={styles.ordoTop}><OrdoMark size={30} /><T style={styles.ordoTopText}>Айгуль</T></View>
        <View style={styles.ordoSum}>
          <T numberOfLines={1} style={styles.ordoSumLabel}>{`Бонусы в ${name}`}</T>
          <T style={styles.ordoSumValue}>412 с</T>
        </View>
        <View style={styles.ordoCard}>
          {/* Код в телефоне только нарисован: карту гостя он не открывает. */}
          <View style={styles.ordoCode}><QRCode value="ordo +" size={110} quietZone={0} ecl="M" color="#181818" backgroundColor={WHITE} /></View>
          <View style={styles.ordoCardText}>
            <T style={styles.ordoCardTitle}>Моя карта</T>
            <T style={styles.ordoCardNote}>Покажите код на кассе</T>
            <View style={styles.ordoCardButton}><T style={styles.ordoCardButtonText}>Показать QR</T></View>
          </View>
        </View>
        <T style={styles.ordoTitle}>Этот месяц</T>
        <View style={styles.ordoList}>
          {ORDO_LINES.map(([when, amount], index) => (
            <View key={when} style={[styles.ordoLine, index > 0 && styles.ordoLineNext]}>
              <View style={styles.ordoLineText}>
                <T numberOfLines={1} style={styles.ordoLineName}>{name}</T>
                <T style={styles.ordoLineWhen}>{when}</T>
              </View>
              <T style={[styles.ordoLineName, styles.ordoStrong]}>{amount}</T>
            </View>
          ))}
        </View>
      </View>
    </Scaled>
  );
}

/** Рисунок приложения «ordo +»: главный экран гостя с картой этого заведения и чек, оплаченный частью бонусами. */
export function OrdoArt({ shot = false }: { shot?: boolean }) {
  return (
    <ArtFrame>
      {(width) => <>
        <View style={[styles.ordoCheck, { left: Math.max(12, width / 2 - 172), top: shot ? 88 : 172 }]}>
          <T style={[styles.ordoCheckText, styles.ordoStrong]}>Чек №128</T>
          <View style={styles.ordoCheckLine}><T style={styles.ordoCheckSoft}>Сумма</T><T style={styles.ordoCheckSoft}>910 с</T></View>
          <View style={styles.ordoCheckLine}><T style={styles.ordoCheckSoft}>Бонусами</T><T style={styles.ordoCheckSoft}>−150 с</T></View>
          <View style={[styles.ordoCheckLine, styles.ordoCheckTotal]}>
            <T style={[styles.ordoCheckTotalText, styles.ordoStrong]}>К оплате</T><T style={[styles.ordoCheckTotalText, styles.ordoStrong]}>760 с</T>
          </View>
          <View style={styles.ordoCheckBonus}><T style={styles.ordoCheckBonusText}>+38 бонусов</T></View>
        </View>
        <PhoneFrame left={width / 2 - 48} top={shot ? 44 : 145} shadow="#14141e">
          <OrdoHomeScreen />
        </PhoneFrame>
      </>}
    </ArtFrame>
  );
}

/** Чат EDU AI: запрос владельца и превью изменения с кнопкой «Подтвердить». */
export function AiArt() {
  return (
    <ArtFrame>
      {() => (
        <View style={styles.aiChat}>
          <View style={styles.aiChatColumn}>
            <View style={styles.aiAsk}><T style={styles.aiAskText}>Добавь в «Пиццу Пепперони» 50 г пепперони</T></View>
            <View style={styles.aiCard}>
              <T style={styles.aiCardKind}>Изменение техкарты</T>
              <T style={styles.aiCardTitle}>Пицца Пепперони</T>
              <View style={styles.aiCardRow}>
                <T style={[styles.aiCardText, styles.aiCardName]}>Пепперони</T>
                <T style={styles.aiCardText}>50 г</T>
                <View style={styles.aiAdded}><T style={styles.aiAddedText}>добавлено</T></View>
              </View>
              <View style={styles.aiCardRow}>
                <T style={[styles.aiCardText, styles.aiCardName]}>Сыр моцарелла</T>
                <T style={styles.aiCardText}>120 г</T>
              </View>
              <View style={styles.aiCardRow}>
                <T style={[styles.aiCardText, styles.aiCardName, styles.aiCost]}>Фудкост</T>
                <T style={[styles.aiCardText, styles.aiCost]}>31,4%</T>
              </View>
              <View style={styles.aiConfirm}><T style={styles.aiConfirmText}>Подтвердить</T></View>
            </View>
          </View>
        </View>
      )}
    </ArtFrame>
  );
}

const AI_CHART = [38, 52, 30, 92, 46, 64, 58, 78];
const AI_PHONE_ACTIONS = [['Распознать накладную', 'Фото или PDF'], ['Добавить блюдо', 'Блюдо и техкарта'], ['Показать отчёт', 'Выручка, фудкост']] as const;
const LAPTOP_SCREEN = 10.3 / 16;
const AI_PHONE_W = 92;
const AI_PHONE_H = (AI_PHONE_W * 19) / 9;

/**
 * Баннер каталога: ноутбук с отчётом в чате и телефон с превью накладной.
 * `beside` — рисунок справа от текста (от 720 dp), иначе под текстом во всю ширину.
 */
export function AiHeroArt({ beside }: { beside: boolean }) {
  return (
    <View style={beside ? styles.aiHeroBeside : styles.aiHeroBelow} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <ArtFrame>
        {(width) => {
          const laptop = beside ? 440 - 92 - 30 : 250;
          const screenH = laptop * LAPTOP_SCREEN;
          return <>
            <View style={[styles.aiLaptop, { left: beside ? 92 : width / 2 - 96, width: laptop, marginTop: -(screenH + 10) / 2 }]}>
              <View style={[styles.aiScreen, { height: screenH }]}>
                <View style={styles.aiBar}>
                  <View style={styles.aiBarDot} /><View style={styles.aiBarDot} /><View style={styles.aiBarDot} />
                  <View style={styles.aiBarUrl} />
                </View>
                <View style={styles.aiApp}>
                  <View style={styles.aiNav}>
                    {Array.from({ length: 9 }, (_, index) => (
                      <View key={index} style={[styles.aiNavItem, (index + 1) % 3 === 0 && styles.aiNavShort, index === 7 && styles.aiNavOn]} />
                    ))}
                  </View>
                  <View style={styles.aiMain}>
                    <T style={styles.aiMainTitle}>Что принесло больше всего выручки за прошлую неделю?</T>
                    <View style={styles.aiInput}>
                      <T style={styles.aiInputText}>Спросите EDU AI…</T>
                      <View style={styles.aiAskButton}><T style={styles.aiAskButtonText}>Спросить</T></View>
                    </View>
                    <View style={styles.aiAnswer}>
                      <T style={[styles.aiTiny, styles.aiAnswerText]}>
                        <T style={styles.aiAnswerTitle}>{'Пицца Пепперони принесла больше всего\n'}</T>
                        9 880 сом — 52,8% выручки недели. На втором месте Пицца Маргарита: 4 500 сом.
                      </T>
                      <View style={styles.aiChart}>
                        {AI_CHART.map((height, index) => (
                          <View key={index} style={[styles.aiChartBar, { height: `${height}%` }, index % 2 === 1 && styles.aiChartBarAlt]} />
                        ))}
                      </View>
                    </View>
                    <View style={styles.aiResults}>
                      <T style={[styles.aiTiny, styles.aiResultsTitle]}>Продажи по блюдам</T>
                      <T style={[styles.aiTiny, styles.aiResultsMeta]}>сом · прошлая неделя</T>
                    </View>
                  </View>
                </View>
                <View style={styles.aiNotch} />
              </View>
              <View style={[styles.aiBase, { marginHorizontal: -laptop * 0.09 }]}>
                <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 10">
                  <Defs>
                    <LinearGradient id="apps-ai-base" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0" stopColor="#d4d4dc" />
                      <Stop offset="0.55" stopColor="#a1a1ad" />
                      <Stop offset="1" stopColor="#7c7c88" />
                    </LinearGradient>
                  </Defs>
                  <Rect width={100} height={10} fill="url(#apps-ai-base)" />
                </Svg>
                <View style={styles.aiBaseNotch} />
              </View>
            </View>
            <View style={[styles.aiPhone, { left: beside ? 46 : width / 2 - 150, marginTop: -AI_PHONE_H * 0.36 }]}>
              <View style={styles.aiPhoneIsland} />
              <View style={styles.aiPhoneBody}>
                <T style={styles.aiPhoneTitle}>Чем помочь?</T>
                <T style={[styles.aiPhoneText, styles.aiPhoneMuted]}>Изменения сохраняются после подтверждения</T>
                {AI_PHONE_ACTIONS.map(([title, text]) => (
                  <View key={title} style={styles.aiPhoneAction}>
                    <T style={[styles.aiPhoneText, styles.aiPhoneStrong]}>{title}</T>
                    <T style={[styles.aiPhoneText, styles.aiPhoneMuted]}>{text}</T>
                    <View style={styles.aiPhoneStart}><T style={[styles.aiPhoneText, styles.aiPhoneStartText]}>Начать</T></View>
                  </View>
                ))}
                <View style={styles.aiPhoneInput}><T style={[styles.aiPhoneText, styles.aiPhoneInputText]}>Спросите EDU AI…</T></View>
              </View>
            </View>
          </>;
        }}
      </ArtFrame>
    </View>
  );
}

const TILL_TICKET = ['2 × Борщ', '1 × Стейк', '1 × Паста Карбонара'];
/** The torn edge of the ticket: 20 teeth, twice as wide as they are high. */
const TILL_TEETH = `M0 0${'l1 1l1 -1'.repeat(20)}Z`;

/** Касса для Windows: монитор с настоящей кассой без интернета и бегунок, который она напечатала. */
export function TillArt() {
  const [width, setWidth] = useState(0);
  // PWA cqw: a hundredth of the picture's width.
  const u = width / 100;
  const line = (size: number, height: number) => ({ fontSize: size * u, lineHeight: size * height * u });
  return (
    <View style={styles.till} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {width > 0 ? <>
        <View style={{ marginRight: 7 * u, paddingBottom: 6 * u }}>
          <View style={[styles.tillScreen, { padding: 1.7 * u, borderRadius: 2.2 * u }]}><Image source={tillShot} style={styles.tillShot} /></View>
          <View style={[styles.tillStand, { bottom: 1.4 * u, width: 15 * u, height: 4.8 * u }]} />
          <View style={[styles.tillBase, { bottom: 0, width: 32 * u, height: 1.6 * u, borderTopLeftRadius: 0.8 * u, borderTopRightRadius: 0.8 * u }]} />
        </View>
        <View style={[styles.tillTicket, { width: 30 * u }]}>
          <View style={[styles.tillPaper, { paddingTop: 2.4 * u, paddingHorizontal: 2 * u, paddingBottom: 2.65 * u }]}>
            <T style={[styles.tillText, line(2.1, 1.35)]}>Кухня</T>
            <T style={[styles.tillText, styles.tillStrong, line(3.7, 1.2)]}>Стол 3</T>
            <T style={[styles.tillText, line(2.1, 1.35)]}>№А1 · 12:45</T>
            <Svg width="100%" height={1.5} style={{ marginVertical: 1.2 * u }}>
              <Path d="M0 0.75H1000" stroke="#9aa0ab" strokeWidth={1.5} strokeDasharray="4 3" />
            </Svg>
            {TILL_TICKET.map((dish) => <T key={dish} numberOfLines={1} style={[styles.tillText, styles.tillDish, line(2.2, 1.5)]}>{dish}</T>)}
          </View>
          <Svg width={30 * u} height={0.75 * u} viewBox="0 0 40 1" preserveAspectRatio="none" style={styles.tillEdge}><Path d={TILL_TEETH} fill={WHITE} /></Svg>
        </View>
      </> : null}
    </View>
  );
}

/** Значки приложений — плитки, как в каталоге приложений. */
export function AppIcon({ app, size = 96 }: { app: AppKey; size?: number }) {
  // Тот же значок, что у программы на рабочем столе (assets/brand/edupos-app-icon.svg).
  if (app === 'till') {
    return (
      <Svg width={size} height={size} viewBox="0 0 1024 1024">
        <Rect width={1024} height={1024} rx={235.5} fill={BRAND.background} />
        <Path d={E_PATH} transform="translate(200.9009 188.7556) scale(2.933)" fill={BRAND.blue} fillRule="evenodd" />
      </Svg>
    );
  }
  if (app === 'ordo') {
    return <View style={[styles.iconOrdo, { width: size, height: size, borderRadius: size * 0.23 }]}><OrdoMark size={size} color={WHITE} /></View>;
  }
  if (app === 'ai') {
    return (
      <Svg width={size} height={size} viewBox="0 0 96 96">
        <Defs>
          <LinearGradient id="apps-ai-icon" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#2f6bff" />
            <Stop offset="1" stopColor="#7a5af8" />
          </LinearGradient>
        </Defs>
        <Rect width={96} height={96} rx={22} fill="url(#apps-ai-icon)" />
        <SvgText x={45} y={61} textAnchor="middle" fill={WHITE} fontSize={38} fontWeight="700" letterSpacing={-1}>AI</SvgText>
        <Path fill={WHITE} d="M73 15c.8 5.6 5.2 10 10.8 10.8C78.2 26.6 73.8 31 73 36.6c-.8-5.6-5.2-10-10.8-10.8C67.8 25 72.2 20.6 73 15Z" />
        <Path fill={WHITE} opacity={0.8} d="M21 64c.5 3.6 3.4 6.5 7 7-3.6.5-6.5 3.4-7 7-.5-3.6-3.4-6.5-7-7 3.6-.5 6.5-3.4 7-7Z" />
        <Path fill={WHITE} opacity={0.7} d="M24 17c.4 2.6 2.4 4.6 5 5-2.6.4-4.6 2.4-5 5-.4-2.6-2.4-4.6-5-5 2.6-.4 4.6-2.4 5-5Z" />
      </Svg>
    );
  }
  // У Atlas свой знак — словесный, на чёрной плитке.
  if (app === 'atlas') return <Image source={atlasIcon} style={{ width: size, height: size, borderRadius: size * 0.23 }} />;
  if (app === 'queue') {
    return (
      <Svg width={size} height={size} viewBox="0 0 96 96">
        <Rect width={96} height={96} rx={22} fill="#12a15a" />
        <G fill="none" stroke={WHITE} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round">
          <Rect x={20} y={24} width={56} height={38} rx={6} />
          <Path d="M48 62v10M36 72h24M48 24v38" />
        </G>
        <G fill={WHITE}>
          <Rect x={27} y={33} width={14} height={5} rx={2.5} />
          <Rect x={27} y={44} width={14} height={5} rx={2.5} />
          <Rect x={55} y={33} width={14} height={5} rx={2.5} />
        </G>
      </Svg>
    );
  }
  return app === 'qr' ? (
    <Svg width={size} height={size} viewBox="0 0 96 96">
      <Rect width={96} height={96} rx={22} fill="#111114" />
      <G fill="none" stroke={WHITE} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M24 38V30a6 6 0 0 1 6-6h8M58 24h8a6 6 0 0 1 6 6v8M72 58v8a6 6 0 0 1-6 6h-8M38 72h-8a6 6 0 0 1-6-6v-8" />
      </G>
      <G fill={WHITE}>
        <Rect x={35} y={35} width={11} height={11} rx={2.5} />
        <Rect x={50} y={35} width={11} height={11} rx={2.5} />
        <Rect x={35} y={50} width={11} height={11} rx={2.5} />
        <Rect x={50} y={50} width={4.5} height={4.5} rx={1} />
        <Rect x={56.5} y={56.5} width={4.5} height={4.5} rx={1} />
      </G>
    </Svg>
  ) : (
    <Svg width={size} height={size} viewBox="0 0 96 96">
      <Rect width={96} height={96} rx={22} fill="#ff7a2f" />
      <G fill="none" stroke={WHITE} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round">
        <Circle cx={48} cy={48} r={24} />
        <Path d="M24 48h48M48 24c7 6.5 10.5 14.5 10.5 24S55 65.5 48 72c-7-6.5-10.5-14.5-10.5-24S41 30.5 48 24Z" />
      </G>
    </Svg>
  );
}

const shadow = (color: string, opacity: number, radius: number, y: number, elevation: number) => ({
  shadowColor: color, shadowOpacity: opacity, shadowRadius: radius, shadowOffset: { width: 0, height: y }, elevation,
});

const styles = StyleSheet.create({
  // PWA `.apps-till`: every size inside is a share of the picture's width.
  till: { width: '100%' },
  tillScreen: { backgroundColor: '#0b0b0d', ...shadow('#061846', 0.38, 19, 18, 10) },
  tillShot: { width: '100%', height: undefined, aspectRatio: 1280 / 719 },
  tillStand: { position: 'absolute', alignSelf: 'center', backgroundColor: '#1b1b20' },
  tillBase: { position: 'absolute', alignSelf: 'center', backgroundColor: '#0b0b0d' },
  tillTicket: { position: 'absolute', right: 0, bottom: 0, transform: [{ rotate: '4deg' }] },
  tillPaper: { backgroundColor: WHITE, ...shadow('#061846', 0.35, 14, 8, 8) },
  // Half a pixel over the paper: no seam between them.
  tillEdge: { marginTop: -0.5 },
  tillText: { color: '#111318', textAlign: 'center' },
  tillStrong: { fontWeight: '700' },
  tillDish: { fontWeight: '700', textAlign: 'left' },

  // PWA `.apps-phone` + `.apps-phone--menu`.
  phone: { position: 'absolute', overflow: 'hidden', borderWidth: 6, borderColor: '#111114', borderRadius: 30 },
  phoneMenu: { width: 174, height: 400, backgroundColor: WHITE, ...shadow('#14083c', 0.4, 17, 18, 8) },
  status: { height: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 3, paddingLeft: 18, paddingRight: 14,
    backgroundColor: WHITE },
  statusTime: { color: '#111318', fontSize: 9, lineHeight: 12, fontWeight: '600' },
  island: { position: 'absolute', left: 58, top: 6, width: 46, height: 13, borderRadius: 7, backgroundColor: '#111114' },
  battery: { width: 17, height: 8, borderRadius: 2.5, backgroundColor: '#111318' },
  screenClip: { width: 162, height: 364, overflow: 'hidden', backgroundColor: '#f5f4f2' },
  stub: { flex: 1, gap: 22, paddingVertical: 26, paddingHorizontal: 16, backgroundColor: WHITE },
  stubBlock: { borderRadius: 22, backgroundColor: '#eeedeb' },
  stubTitle: { width: '62%', height: 38 },
  stubTabs: { width: '86%', height: 22 },
  stubRow: { flexDirection: 'row', gap: 12 },
  stubCard: { flex: 1, aspectRatio: 1, borderRadius: 26, backgroundColor: '#eeedeb' },

  tent: { position: 'absolute', width: 104, alignItems: 'center', gap: 7, paddingTop: 11, paddingHorizontal: 10, paddingBottom: 10,
    borderRadius: 8, backgroundColor: WHITE, transform: [{ rotate: '-5deg' }], ...shadow('#14083c', 0.3, 11, 10, 6) },
  tentLabel: { color: '#111318', fontSize: 9, lineHeight: 12, fontWeight: '700', letterSpacing: 0.36 },
  tentCode: { width: 62, height: 62, borderRadius: 3, overflow: 'hidden', backgroundColor: WHITE },

  linkcard: { position: 'absolute', width: 128, alignItems: 'flex-start', gap: 7, paddingTop: 11, paddingHorizontal: 10, paddingBottom: 10,
    borderRadius: 12, backgroundColor: WHITE, transform: [{ rotate: '-5deg' }], ...shadow('#783408', 0.24, 11, 10, 6) },
  linkcardUrl: { maxWidth: '100%', paddingVertical: 4, paddingHorizontal: 7, borderRadius: 6, backgroundColor: '#f1f2f5' },
  linkcardUrlText: { color: '#2664d8', fontSize: 8.5, lineHeight: 12, fontWeight: '600' },
  socials: { flexDirection: 'row', gap: 5 },
  social: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#111318' },

  tv: { position: 'absolute' },
  tvScreen: { overflow: 'hidden', borderWidth: 6, borderColor: '#111114', borderRadius: 12, backgroundColor: WHITE, ...shadow('#083c22', 0.3, 17, 18, 8) },
  tvHead: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 12, borderBottomWidth: 2, borderBottomColor: '#e6e8ec' },
  tvHeadTitle: { color: '#111318', fontSize: 13, lineHeight: 16, fontWeight: '800', letterSpacing: -0.13 },
  tvHeadSide: { flex: 1 },
  tvHeadRight: { textAlign: 'right' },
  tvClock: { color: '#5b6270', fontSize: 11, lineHeight: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  tvCols: { flexDirection: 'row', minHeight: 111 },
  tvCol: { flex: 1, minWidth: 0 },
  tvColFirst: { borderRightWidth: 2, borderRightColor: '#e6e8ec' },
  tvRow: { height: 37, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: '#e6e8ec' },
  tvRowNew: { backgroundColor: '#12a15a' },
  tvTime: { width: 30, color: '#8a909c', fontSize: 9.5, lineHeight: 12 },
  tvStatus: { flex: 1, minWidth: 0, color: '#5b6270', fontSize: 9.5, lineHeight: 12 },
  tvNumber: { color: '#111318', fontSize: 22, lineHeight: 24, fontWeight: '800', letterSpacing: -0.44, fontVariant: ['tabular-nums'] },
  tvNumberReady: { color: '#12a15a' },
  tvNewText: { color: WHITE },
  tvFoot: { padding: 6, backgroundColor: '#111318' },
  tvFootText: { color: WHITE, fontSize: 10, lineHeight: 12, fontWeight: '600', textAlign: 'center' },
  tvNeck: { alignSelf: 'center', width: 31, height: 6.6, backgroundColor: '#111114' },
  tvBase: { alignSelf: 'center', width: 96, height: 5.4, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, backgroundColor: '#111114' },

  ticket: { position: 'absolute', width: 122, gap: 6, padding: 10, borderRadius: 12, backgroundColor: WHITE, transform: [{ rotate: '-5deg' }],
    ...shadow('#0a3278', 0.24, 11, 10, 6) },
  ticketHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ticketIcon: { width: 20, height: 20, borderRadius: 5 },
  ticketHeadText: { color: '#111318', fontSize: 9, lineHeight: 12, fontWeight: '700', letterSpacing: 0.36 },
  ticketNo: { color: '#5b6270', fontSize: 9, lineHeight: 12, fontWeight: '600' },
  ticketLine: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  ticketLineName: { flexShrink: 1, color: '#111318', fontSize: 9, lineHeight: 12 },
  ticketLinePrice: { color: '#5b6270', fontSize: 9, lineHeight: 12, fontVariant: ['tabular-nums'] },
  ticketFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 6, borderTopWidth: 1, borderTopColor: '#e6e8ec' },
  ticketTotal: { color: '#111318', fontSize: 11, lineHeight: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  ticketAccept: { paddingVertical: 3, paddingHorizontal: 8, borderRadius: 6, backgroundColor: '#087fff' },
  ticketAcceptText: { color: WHITE, fontSize: 9, lineHeight: 12, fontWeight: '600' },

  track: { width: SCREEN_W, height: SCREEN_H, backgroundColor: WHITE },
  trackBar: { height: 56, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8, paddingHorizontal: 20 },
  trackBarIcon: { width: 38, height: 38, borderRadius: 10 },
  trackBarTitle: { flex: 1, color: '#111318', fontSize: 18, lineHeight: 24, fontWeight: '700' },
  trackClose: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f1f2f5' },
  trackCopy: { gap: 4, paddingTop: 16, paddingHorizontal: 20 },
  trackCopyTitle: { color: '#111318', fontSize: 29, lineHeight: 34, fontWeight: '800', letterSpacing: -0.58 },
  trackCopyText: { color: '#5b6270', fontSize: 17, lineHeight: 24 },
  trackSteps: { flexDirection: 'row', gap: 6, paddingTop: 18, paddingHorizontal: 20 },
  trackStep: { flex: 1 },
  trackStepBar: { height: 6, marginBottom: 8, borderRadius: 3, backgroundColor: '#e3e6ea' },
  trackStepBarOn: { backgroundColor: '#087fff' },
  trackStepText: { color: '#8a909c', fontSize: 13, lineHeight: 18, fontWeight: '600' },
  trackStepTextNow: { color: '#111318' },
  trackMap: { width: 361, height: 380, marginTop: 18, marginHorizontal: 16, borderRadius: 24, overflow: 'hidden' },
  courier: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, marginHorizontal: 16, paddingVertical: 14, paddingHorizontal: 16,
    borderRadius: 20, backgroundColor: '#f4f5f7' },
  courierAvatar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: '#dbe9ff' },
  courierText: { flex: 1, minWidth: 0 },
  courierName: { color: '#111318', fontSize: 17, lineHeight: 24, fontWeight: '700' },
  courierRole: { color: '#5b6270', fontSize: 14, lineHeight: 20 },
  courierCall: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#087fff' },
  trackOrder: { gap: 10, paddingTop: 18, paddingHorizontal: 20 },
  trackOrderTitle: { color: '#5b6270', fontSize: 14, lineHeight: 22, fontWeight: '700' },
  trackLine: { flexDirection: 'row', gap: 8 },
  trackLineName: { flex: 1, minWidth: 0, color: '#111318', fontSize: 16, lineHeight: 22 },
  trackLineCount: { color: '#8a909c', fontSize: 16, lineHeight: 22 },
  trackLinePrice: { width: 64, color: '#111318', fontSize: 16, lineHeight: 22, textAlign: 'right', fontVariant: ['tabular-nums'] },
  trackTotal: { paddingTop: 10, borderTopWidth: 1, borderTopColor: '#e6e8ec' },
  trackTotalText: { fontWeight: '700' },

  iconOrdo: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.12)', backgroundColor: '#181818' },
  ordoStrong: { fontWeight: '700' },
  ordoCheck: { position: 'absolute', width: 122, gap: 6, padding: 10, borderRadius: 12, backgroundColor: WHITE, transform: [{ rotate: '-5deg' }],
    ...shadow('#14141e', 0.2, 11, 10, 6) },
  ordoCheckText: { color: '#181818', fontSize: 9, lineHeight: 12 },
  ordoCheckSoft: { color: '#6b6b6b', fontSize: 9, lineHeight: 12, fontVariant: ['tabular-nums'] },
  ordoCheckLine: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  ordoCheckTotal: { paddingTop: 6, borderTopWidth: 1, borderTopColor: '#e8e8e8' },
  ordoCheckTotalText: { color: '#181818', fontSize: 10, lineHeight: 12, fontVariant: ['tabular-nums'] },
  ordoCheckBonus: { alignSelf: 'flex-start', paddingVertical: 2, paddingHorizontal: 7, borderRadius: 6, backgroundColor: '#181818' },
  ordoCheckBonusText: { color: WHITE, fontSize: 9, lineHeight: 12, fontWeight: '600' },
  ordo: { width: SCREEN_W, height: SCREEN_H, paddingTop: 14, paddingHorizontal: 16, backgroundColor: WHITE },
  ordoTop: { alignSelf: 'flex-start', height: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: 22, borderRadius: 26,
    backgroundColor: WHITE, ...shadow('#000000', 0.1, 11, 8, 4) },
  ordoTopText: { color: '#181818', fontSize: 17, lineHeight: 24, fontWeight: '600' },
  ordoSum: { alignItems: 'center', gap: 4, paddingTop: 34, paddingBottom: 28 },
  ordoSumLabel: { color: '#6b6b6b', fontSize: 16, lineHeight: 22 },
  ordoSumValue: { color: '#181818', fontSize: 52, lineHeight: 60, fontWeight: '700', letterSpacing: -1.56 },
  ordoCard: { flexDirection: 'row', gap: 16, padding: 14, borderRadius: 24, backgroundColor: '#f5f5f5' },
  ordoCode: { width: 132, height: 132, padding: 11, borderRadius: 18, backgroundColor: WHITE },
  ordoCardText: { flex: 1, minWidth: 0, alignItems: 'flex-start', paddingVertical: 5 },
  ordoCardTitle: { color: '#181818', fontSize: 19, lineHeight: 26, fontWeight: '700' },
  ordoCardNote: { color: '#6b6b6b', fontSize: 15, lineHeight: 21 },
  ordoCardButton: { marginTop: 'auto', paddingVertical: 8, paddingHorizontal: 18, borderRadius: 20, backgroundColor: '#181818' },
  ordoCardButtonText: { color: WHITE, fontSize: 15, lineHeight: 22, fontWeight: '600' },
  ordoTitle: { paddingTop: 30, paddingHorizontal: 4, paddingBottom: 12, color: '#181818', fontSize: 21, lineHeight: 28, fontWeight: '700' },
  ordoList: { paddingHorizontal: 16, borderRadius: 24, backgroundColor: '#f5f5f5' },
  ordoLine: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 15 },
  ordoLineNext: { borderTopWidth: 1, borderTopColor: '#e8e8e8' },
  ordoLineText: { flex: 1, minWidth: 0 },
  ordoLineName: { color: '#181818', fontSize: 17, lineHeight: 23 },
  ordoLineWhen: { color: '#6b6b6b', fontSize: 14, lineHeight: 19 },

  aiChat: { position: 'absolute', left: 24, right: 24, bottom: -18, alignItems: 'center' },
  aiChatColumn: { width: '100%', maxWidth: 330, alignItems: 'flex-end', gap: 10 },
  aiAsk: { maxWidth: '88%', paddingVertical: 8, paddingHorizontal: 13, borderTopLeftRadius: 15, borderTopRightRadius: 15, borderBottomRightRadius: 4,
    borderBottomLeftRadius: 15, backgroundColor: '#4a3fd6', ...shadow('#322896', 0.22, 9, 8, 4) },
  aiAskText: { color: WHITE, fontSize: 13.5, lineHeight: 18 },
  aiCard: { width: '100%', gap: 5, paddingTop: 14, paddingHorizontal: 16, paddingBottom: 26, borderTopLeftRadius: 16, borderTopRightRadius: 16,
    backgroundColor: WHITE, ...shadow('#322896', 0.2, 15, 14, 6) },
  aiCardKind: { color: '#7d7a99', fontSize: 11, lineHeight: 14 },
  aiCardTitle: { color: '#14123a', fontSize: 15, lineHeight: 20, fontWeight: '700' },
  aiCardRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 5, borderTopWidth: 1, borderTopColor: '#ecebf7' },
  aiCardText: { color: '#14123a', fontSize: 13, lineHeight: 18 },
  aiCardName: { flex: 1 },
  aiCost: { color: '#7d7a99' },
  aiAdded: { paddingHorizontal: 7, borderRadius: 999, backgroundColor: '#d9f5e5' },
  aiAddedText: { color: '#0b7a43', fontSize: 10.5, lineHeight: 16, fontWeight: '600' },
  aiConfirm: { alignSelf: 'flex-start', marginTop: 6, paddingVertical: 6, paddingHorizontal: 14, borderRadius: 9, backgroundColor: '#2f6bff' },
  aiConfirmText: { color: WHITE, fontSize: 12.5, lineHeight: 18, fontWeight: '600' },

  aiHeroBeside: { width: 440, alignSelf: 'stretch' },
  aiHeroBelow: { width: '100%', height: 240 },
  aiLaptop: { position: 'absolute', top: '50%' },
  aiScreen: { overflow: 'hidden', borderWidth: 6, borderBottomWidth: 7, borderColor: '#1a1a1e', borderTopLeftRadius: 11, borderTopRightRadius: 11,
    borderBottomLeftRadius: 3, borderBottomRightRadius: 3, backgroundColor: WHITE },
  aiNotch: { position: 'absolute', top: 0, left: '50%', marginLeft: -17, width: 34, height: 5, borderBottomLeftRadius: 4, borderBottomRightRadius: 4,
    backgroundColor: '#1a1a1e' },
  aiBar: { height: 13, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, backgroundColor: '#ececf1' },
  aiBarDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#c3c3cc' },
  aiBarUrl: { width: '38%', height: 6, marginHorizontal: 'auto', borderRadius: 3, backgroundColor: WHITE },
  aiApp: { flex: 1, minHeight: 0, flexDirection: 'row' },
  aiNav: { width: '21%', gap: 5, paddingVertical: 8, paddingHorizontal: 6, borderRightWidth: 1, borderRightColor: '#ececf1' },
  aiNavItem: { height: 3.5, borderRadius: 2, backgroundColor: '#d9d9e2' },
  aiNavShort: { width: '70%' },
  aiNavOn: { backgroundColor: '#4a3fd6' },
  aiMain: { flex: 1, minWidth: 0, gap: 6, paddingVertical: 8, paddingHorizontal: 10 },
  aiMainTitle: { color: '#1d1d22', fontSize: 8.5, lineHeight: 11, fontWeight: '700' },
  aiTiny: { color: '#1d1d22', fontSize: 6.5, lineHeight: 9 },
  aiInput: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, paddingVertical: 4, paddingHorizontal: 6,
    borderWidth: 1, borderColor: '#e3e3ea', borderRadius: 5 },
  aiInputText: { color: '#9a9aa6', fontSize: 6.5, lineHeight: 9 },
  aiAskButton: { paddingVertical: 2, paddingHorizontal: 7, borderRadius: 4, backgroundColor: '#7aa5ff' },
  aiAskButtonText: { color: WHITE, fontSize: 5.5, lineHeight: 7 },
  aiAnswer: { flexDirection: 'row', gap: 10, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#ececf1' },
  aiAnswerText: { flex: 1, color: '#55556a' },
  aiAnswerTitle: { color: '#1d1d22', fontSize: 7, lineHeight: 12, fontWeight: '700' },
  aiChart: { flex: 1, height: 62, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-around', gap: 3, paddingHorizontal: 2,
    borderBottomWidth: 1, borderBottomColor: '#dcdce4' },
  aiChartBar: { width: '9%', borderTopLeftRadius: 2, borderTopRightRadius: 2, backgroundColor: '#6f7cf2' },
  aiChartBarAlt: { backgroundColor: '#ff7a45' },
  aiResults: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 5, borderTopWidth: 1, borderTopColor: '#ececf1' },
  aiResultsTitle: { fontWeight: '600' },
  aiResultsMeta: { color: '#9a9aa6' },
  aiBase: { height: 10, overflow: 'hidden', borderTopLeftRadius: 2, borderTopRightRadius: 2, borderBottomLeftRadius: 10, borderBottomRightRadius: 10 },
  aiBaseNotch: { position: 'absolute', top: 0, left: '42.5%', width: '15%', height: 4, borderBottomLeftRadius: 5, borderBottomRightRadius: 5,
    backgroundColor: '#b3b3bf' },
  aiPhone: { position: 'absolute', top: '50%', width: AI_PHONE_W, height: AI_PHONE_H, overflow: 'hidden', borderWidth: 4, borderColor: '#121215',
    borderRadius: 17, backgroundColor: WHITE, ...shadow('#241452', 0.22, 11, 10, 6) },
  aiPhoneIsland: { position: 'absolute', top: 4, left: '50%', marginLeft: -13, width: 26, height: 7, borderRadius: 4, backgroundColor: '#121215', zIndex: 1 },
  aiPhoneBody: { gap: 5, paddingTop: 17, paddingHorizontal: 6, paddingBottom: 6 },
  aiPhoneTitle: { color: '#1d1d22', fontSize: 6.5, lineHeight: 8.5, fontWeight: '700' },
  aiPhoneText: { color: '#1d1d22', fontSize: 5.5, lineHeight: 7.5 },
  aiPhoneMuted: { color: '#8b8b98' },
  aiPhoneStrong: { fontWeight: '600' },
  aiPhoneAction: { gap: 2, paddingTop: 5, borderTopWidth: 1, borderTopColor: '#ececf1' },
  aiPhoneStart: { marginTop: 2, paddingVertical: 2.5, borderWidth: 1, borderColor: '#9db9ff', borderRadius: 4 },
  aiPhoneStartText: { color: '#2f6bff', fontWeight: '500', textAlign: 'center' },
  aiPhoneInput: { marginTop: 2, paddingVertical: 3, paddingHorizontal: 5, borderWidth: 1, borderColor: '#e3e3ea', borderRadius: 6 },
  aiPhoneInputText: { color: '#9a9aa6' },
});
