import { StyleSheet, useWindowDimensions, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fade } from '@/components/Fade';
import { Icon } from '@/components/icons';
import { LiquidBar } from '@/components/LiquidBar';
import { GlassButton } from '@/components/Press';
import { T } from '@/components/Text';
import { useStrings } from '@/settings';
import { layout } from '@/theme';
import { useOpenQr } from './qr';

const TABS: Record<string, 'home' | 'history' | 'restaurants'> = { Home: 'home', History: 'history', Restaurants: 'restaurants' };

const GAP = 8;

/** The tabs on glass, and beside them the button that matters most at the till: the QR code. */
export function TabBar({ state, navigation }: BottomTabBarProps) {
  const openQr = useOpenQr();
  const t = useStrings();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const height = layout.tabBarHeight;
  const bottom = Math.max(insets.bottom, layout.tabBarBottom);
  const whole = Math.min(width - layout.margin * 2, 400);

  return (
    <View style={[styles.place, { height: height + bottom }]}>
      <Fade edge="bottom" height={height + bottom + 16} strength={0.3} />
      <View style={styles.row}>
        <LiquidBar
          role="tab"
          index={state.index}
          // With its own params a tab opens as it was left: the map stays a map.
          onChange={(i) => navigation.navigate(state.routes[i]!.name, state.routes[i]!.params)}
          items={state.routes.map((route) => {
            const icon = TABS[route.name]!;
            const label = t.tabs[icon];
            return {
              key: route.key,
              label,
              render: (active) => (
                <View style={styles.item}>
                  <Icon name={icon} filled={active} />
                  <T variant="tab" numberOfLines={1}>{label}</T>
                </View>
              ),
            };
          })}
          width={whole - height - GAP}
          height={height}
        />
        <GlassButton bar radius={height / 2} label={t.showQr} onPress={openQr} style={{ width: height, height }}>
          <Icon name="qr" size={28} />
        </GlassButton>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', left: 0, right: 0, bottom: 0, pointerEvents: 'box-none' },
  row: { flexDirection: 'row', justifyContent: 'center', gap: GAP, pointerEvents: 'box-none' },
  item: { alignItems: 'center', gap: 2 },
});
