// Shared pieces of the «QR-меню», «Онлайн-меню» and «Табло заказов» cabinets (PWA qr-admin.css: .qr-empty, .qr-stars,
// .qr-my-menu, .online-link).
import React from 'react';
import { Linking, StyleSheet } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { FastPressable } from '@/components/FastPressable';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { settingsStyles } from '@/features/settings/SettingsLayout';
import { colors, useThemeColor } from '@/theme';
import { WorkspaceHeaderActions } from '../WorkspaceHeader';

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

/** PWA `.qr-my-menu`: the header link that opens the app's page in the browser. */
export function HeaderOpenLink({ label, href }: { label: string; href: string }) {
  const map = useThemeColor();
  return (
    <WorkspaceHeaderActions>
      <FastPressable accessibilityRole="link" style={styles.headerLink} onPress={() => { void Linking.openURL(href).catch(() => undefined); }}>
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={map(colors.textSecondary)} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M14 4h6v6M20 4l-9 9M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
        </Svg>
        <Text style={styles.headerLinkText} translate>{label}</Text>
      </FastPressable>
    </WorkspaceHeaderActions>
  );
}

/** PWA `.online-link`: the address as a link and «Скопировать». */
export function CopyLink({ link, onCopy, href = link }: { link: string; onCopy: () => void; href?: string }) {
  return (
    <View style={styles.link}>
      <FastPressable accessibilityRole="link" style={styles.linkBox} onPress={() => { void Linking.openURL(href).catch(() => undefined); }}>
        <Text numberOfLines={1} style={styles.linkText}>{link.replace(/^https?:\/\//, '')}</Text>
      </FastPressable>
      <Button title="Скопировать" size="md" onPress={onCopy} style={settingsStyles.button} />
    </View>
  );
}

const styles = StyleSheet.create({
  headerLink: { height: 36, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, borderRadius: 8 },
  headerLinkText: { color: colors.textSecondary, fontSize: 15, lineHeight: 20 },
  link: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  linkBox: { minWidth: 0, maxWidth: '100%', flexShrink: 1, paddingVertical: 9, paddingHorizontal: 14, borderRadius: 10, backgroundColor: colors.background },
  linkText: { color: colors.primary, fontSize: 15, lineHeight: 22, fontWeight: '500' },
  empty: { maxWidth: 903, paddingVertical: 48, paddingHorizontal: 16, alignItems: 'center' },
  emptyTitle: { marginBottom: 4, color: colors.textPrimary, fontSize: 16, fontWeight: '600', textAlign: 'center' },
  emptyText: { color: colors.textMuted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  stars: { flexDirection: 'row', gap: 1 },
});
