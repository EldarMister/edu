import { Linking, Pressable, View } from 'react-native';
import type { Menu, Restaurant } from '@/api';
import { socialLink } from '@/lib/menu';
import { makeStyles, useStrings } from '@/settings';
import { fonts } from '@/theme';
import { Icon } from './icons';
import { Section, Tile } from './parts';
import { Sheet } from './Sheet';
import { T } from './Text';

export const callTo = (phone: string) => void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`).catch(() => {});

/** Where the restaurant is and how to reach it: as much as it has told of itself. */
export function AboutSheet({ restaurant: r, menu, onMap, onClose }: { restaurant: Restaurant; menu?: Menu; onMap?: () => void; onClose: () => void }) {
  const styles = useStyles();
  const t = useStrings();
  const open = (url: string) => void Linking.openURL(url).catch(() => {});
  const lines = [
    r.address || onMap ? { label: t.address, value: r.address || t.showOnMap, onPress: onMap, hint: t.showOnMap } : null,
    menu?.phone ? { label: t.phoneNumber, value: menu.phone, onPress: () => callTo(menu.phone!), hint: t.call } : null,
    menu?.email ? { label: t.email, value: menu.email, onPress: () => open(`mailto:${menu.email}`) } : null,
    ...(menu?.socials ?? []).map(socialLink).map(({ site, shown, url }) => ({ label: site, value: shown, onPress: () => open(url), hint: undefined })),
  ].filter((line) => line !== null);
  return (
    <Sheet label={t.aboutPlace} onClose={onClose}>
      <View style={styles.body}>
        <Tile name={r.name} logo={r.logo} round={64} />
        <T accessibilityRole="header" style={styles.name}>{r.name}</T>
        <Section>
          {lines.map(({ label, value, onPress, hint }, i) => (
            <Pressable
              key={label}
              accessibilityRole={onPress ? 'link' : undefined}
              accessibilityHint={hint}
              disabled={!onPress}
              onPress={onPress}
              style={({ pressed }) => [styles.line, pressed ? styles.pressed : null]}
            >
              <View style={styles.words}>
                <T variant="small" soft>{label}</T>
                <T>{value}</T>
              </View>
              {onPress ? <Icon name="next" size={17} /> : null}
              {i ? <View style={styles.rule} /> : null}
            </Pressable>
          ))}
        </Section>
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((colors) => ({
  body: { paddingHorizontal: 14, paddingTop: 22 },
  name: { ...fonts.bold, fontSize: 24, lineHeight: 30, letterSpacing: -0.4, marginTop: 12, marginLeft: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, paddingHorizontal: 4 },
  words: { flex: 1, minWidth: 0, gap: 1 },
  rule: { position: 'absolute', top: 0, left: 4, right: 4, height: 1, backgroundColor: colors.line },
  pressed: { opacity: 0.55 },
}));
