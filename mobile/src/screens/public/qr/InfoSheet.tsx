// Port of PWA features/qr/InfoSheet.tsx.
import React from 'react';
import { Clipboard, Linking, StyleSheet, View } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { menuDesign, menuInfo, type QrMenu } from '@/services/api/qr';
import { IconCheck, IconCopy, IconLock, IconMail, IconPhone, IconPin, IconWifi, SocialIcon, type IconProps } from './icons';
import { QR_SOCIALS, phoneUrl, socialUrl } from './social';
import { useQr } from './theme';
import { CafeLogo, Display, QrSheet, press } from './ui';

const openLink = (url: string) => void Linking.openURL(url).catch(() => undefined);

/** Шторка «О заведении»: адрес, телефон, почта, Wi-Fi и соцсети из настроек QR-меню. */
export function InfoSheet({ open, menu, onClose }: { open: boolean; menu: QrMenu; onClose: () => void }) {
  const { t, c } = useQr();
  const design = menuDesign(menu);
  const info = menuInfo(menu);
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  // Индекс и страну гостю не показываем: заведения работают в Кыргызстане.
  const address = [info.address, info.city].filter(Boolean).join(', ');
  const socials = QR_SOCIALS.filter(({ key }) => info.socials?.[key]?.trim());
  const card = [styles.card, { backgroundColor: c.surface }];

  return <QrSheet open={open} onClose={onClose} bottomInset={socials.length > 0 ? 20 : 10}>
    <View style={[styles.head, { backgroundColor: c.surface }]}>
      <CafeLogo src={design.logoUrl} size={52} />
      <View style={styles.flex}>
        <Display size={24} line={30} spacing={-0.4}>{design.name}</Display>
        {menu.table ? <Text style={[styles.table, { color: c.muted }]}>{`${t('Стол')} ${menu.table.number}`}{menu.table.hall ? ` · ${menu.table.hall}` : ''}</Text> : null}
      </View>
    </View>

    {address || info.phone || info.email ? <View style={card}>
      {address ? <InfoRow Icon={IconPin} label={t('Адрес')} value={address} /> : null}
      {info.phone ? <InfoRow Icon={IconPhone} label={t('Телефон')} value={info.phone} href={phoneUrl(info.phone)} /> : null}
      {info.email ? <InfoRow Icon={IconMail} label={t('Эл. почта')} value={info.email} href={`mailto:${info.email}`} /> : null}
    </View> : null}

    {info.wifiName ? <View style={card}>
      <InfoRow Icon={IconWifi} label={`Wi-Fi · ${t('Сеть')}`} value={info.wifiName} />
      {info.wifiPassword ? <View style={[styles.row, { borderTopWidth: 1, borderTopColor: c.line }]}>
        <View style={[styles.icon, { backgroundColor: c.soft }]}><IconLock size={20} color={c.ink} /></View>
        <View style={styles.flex}>
          <Text style={[styles.label, { color: c.muted }]}>{t('Пароль')}</Text>
          <Text selectable style={[styles.value, { color: c.ink }]}>{info.wifiPassword}</Text>
        </View>
        <FastPressable accessibilityRole="button" onPress={() => { Clipboard.setString(info.wifiPassword ?? ''); setCopied(true); }} style={press([styles.copy, { backgroundColor: c.pill }])}>
          {copied ? <IconCheck size={17} color={c.ink} /> : <IconCopy size={17} color={c.ink} />}
          <Text style={[styles.copyText, { color: c.ink }]}>{t(copied ? 'Скопировано' : 'Скопировать')}</Text>
        </FastPressable>
      </View> : null}
    </View> : null}

    {socials.length > 0 ? <View style={[styles.socials, { backgroundColor: c.surface }]}>
      <Display size={25} line={31} spacing={-0.5}>{t('Мы в соцсетях')}</Display>
      <View style={styles.socialRow}>
        {socials.map(({ key, label, base }) => <FastPressable key={key} accessibilityRole="link" accessibilityLabel={label}
          onPress={() => openLink(socialUrl(base, info.socials?.[key] ?? ''))} style={press([styles.social, { backgroundColor: c.soft }])}>
          <SocialIcon name={key} size={22} color={c.ink} />
        </FastPressable>)}
      </View>
    </View> : null}
  </QrSheet>;
}

function InfoRow({ Icon, label, value, href }: { Icon: (props: IconProps) => React.ReactElement; label: string; value: string; href?: string }) {
  const { c } = useQr();
  const body = <>
    <View style={[styles.icon, { backgroundColor: c.soft }]}><Icon size={20} color={c.ink} /></View>
    <View style={styles.flex}>
      <Text style={[styles.label, { color: c.muted }]}>{label}</Text>
      <Text style={[styles.value, { color: c.ink }]}>{value}</Text>
    </View>
  </>;
  return href ? <FastPressable accessibilityRole="link" accessibilityLabel={`${label}: ${value}`} onPress={() => openLink(href)} style={press(styles.row)}>{body}</FastPressable>
    : <View style={styles.row}>{body}</View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomLeftRadius: 24, borderBottomRightRadius: 24, paddingHorizontal: 16, paddingTop: 31, paddingBottom: 20 },
  table: { fontSize: 13, lineHeight: 20 },
  card: { marginTop: 4, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  label: { fontSize: 12, lineHeight: 16 },
  value: { fontSize: 15, lineHeight: 20 },
  copy: { height: 40, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 14, paddingHorizontal: 12 },
  copyText: { fontSize: 13, fontWeight: '500' },
  socials: { marginTop: 4, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingTop: 12 },
  socialRow: { marginTop: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  social: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
});
