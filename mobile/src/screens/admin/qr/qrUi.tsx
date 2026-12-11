// Shared pieces of the «QR-меню» cabinet (PWA qr-admin.css: .qr-empty, .qr-stars).
import React from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { colors, useThemeColor } from '@/theme';

export function QrEmpty({ title, text }: { title: string; text: string }) {
  return <View style={styles.empty}>
    <Text style={styles.emptyTitle} translate>{title}</Text>
    <Text style={styles.emptyText} translate>{text}</Text>
  </View>;
}

const STAR = 'm12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8L12 2.8Z';

export function QrStars({ rating, size = 16 }: { rating: number; size?: number }) {
  const map = useThemeColor();
  const off = map(colors.border, 'borderColor');
  return <View style={styles.stars} accessible accessibilityRole="image" accessibilityLabel={`${rating} / 5`}>
    {[1, 2, 3, 4, 5].map((value) => <Svg key={value} width={size} height={size} viewBox="0 0 24 24">
      <Path d={STAR} fill={value > Math.round(rating) ? off : '#f5a524'} />
    </Svg>)}
  </View>;
}

/** PWA PhotoGlyph: the placeholder of a dish without a photo. */
export function PhotoGlyph({ size = 26 }: { size?: number }) {
  const map = useThemeColor();
  const stroke = map(colors.textLight);
  const common = { stroke, strokeWidth: 1.6, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Rect x={3} y={4} width={18} height={16} rx={2.5} {...common} />
    <Circle cx={8.5} cy={9.5} r={1.6} {...common} />
    <Path d="m4 18 5.2-5.2a1.5 1.5 0 0 1 2.1 0L14 15.5l1.7-1.7a1.5 1.5 0 0 1 2.1 0L20 16" {...common} />
  </Svg>;
}

const styles = StyleSheet.create({
  empty: { maxWidth: 903, paddingVertical: 48, paddingHorizontal: 16, alignItems: 'center' },
  emptyTitle: { marginBottom: 4, color: colors.textPrimary, fontSize: 16, fontWeight: '600', textAlign: 'center' },
  emptyText: { color: colors.textMuted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  stars: { flexDirection: 'row', gap: 1 },
});
