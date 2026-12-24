// Port of PWA features/admin/pages/qr/PhoneStage.tsx: the phone frame of the «Дизайн» previews.
import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

/** Экран среднего телефона и толщина рамки вокруг него (как в PWA). */
export const SCREEN_W = 393;
export const SCREEN_H = 852;
const BEZEL = 9;
const PHONE_W = SCREEN_W + BEZEL * 2;
const PHONE_H = SCREEN_H + BEZEL * 2;
/** Сколько высоты окна занято шапкой кабинета, заголовком предпросмотра и подписью под телефоном. */
const RESERVED_H = 190;
const MIN_SCALE = 0.45;

/** A view drawn at its real size and shrunk as a whole, anchored to the top left corner. */
export function Scaled({ width, height, scale, children }: { width: number; height: number; scale: number; children: React.ReactNode }) {
  return <View style={{ width: width * scale, height: height * scale, overflow: 'hidden' }}>
    <View style={{ width, height, transform: [{ translateX: -(width * (1 - scale)) / 2 }, { translateY: -(height * (1 - scale)) / 2 }, { scale }] }}>
      {children}
    </View>
  </View>;
}

/** Рамка телефона 393×852, уменьшенная под место на экране. */
export function PhoneStage({ children }: { children: React.ReactNode }) {
  const window = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const scale = Math.max(MIN_SCALE, Math.min(1, (width || PHONE_W) / PHONE_W, (window.height - RESERVED_H) / PHONE_H));
  return <View style={styles.stage} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
    {width > 0 ? <Scaled width={PHONE_W} height={PHONE_H} scale={scale}>
      <View style={styles.phone}>
        <View style={styles.screen}>{children}</View>
      </View>
    </Scaled> : null}
  </View>;
}

const styles = StyleSheet.create({
  stage: { width: '100%', alignItems: 'center' },
  phone: { width: PHONE_W, height: PHONE_H, borderWidth: BEZEL, borderColor: '#17181c', borderRadius: 52, backgroundColor: '#17181c', overflow: 'hidden' },
  screen: { flex: 1, borderRadius: 43, overflow: 'hidden' },
});
