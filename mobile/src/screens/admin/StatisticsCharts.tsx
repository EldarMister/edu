import React from 'react';
import { PanResponder, StyleSheet, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { colors, radius, useThemeColors, useThemeMode } from '@/theme';
import { columnHigh, donutArcs, sharePercent, shortNumber, smoothPath, thinned, trendScale, vizPalette } from './statisticsOverview';

/**
 * Native counterparts of PWA StatisticsCharts. On a phone a finger covers what it holds, so a tap pins the tooltip:
 * it stays after the finger is lifted, a tap on the same mark or anywhere outside the chart takes it away.
 */

/** Series colours of the charts for the current theme (PWA --viz-1..8 and --viz-other). */
export function useViz() {
  return vizPalette(useThemeMode());
}

type Scope = { register: (id: object, clear: () => void) => () => void; claim: (id: object) => void };
const ChartScope = React.createContext<Scope | null>(null);

/** Wraps the charts of a screen: a touch anywhere outside a chart takes its pinned tooltip away. */
export function ChartTouchScope({ children }: { children: React.ReactNode }) {
  const charts = React.useRef(new Map<object, () => void>());
  const claimed = React.useRef<object | null>(null);
  const scope = React.useMemo<Scope>(() => ({
    register: (id, clear) => { charts.current.set(id, clear); return () => { charts.current.delete(id); }; },
    // A touch reaches the chart before this scope: the chart under the finger keeps its tooltip.
    claim: (id) => { claimed.current = id; },
  }), []);
  return <ChartScope.Provider value={scope}>
    <View style={styles.scope} onTouchStart={() => {
      const keep = claimed.current;
      claimed.current = null;
      charts.current.forEach((clear, id) => { if (id !== keep) clear(); });
    }}>{children}</View>
  </ChartScope.Provider>;
}

/** A pinned mark of one chart, cleared by a touch outside it. */
function usePin<T>() {
  const scope = React.useContext(ChartScope);
  const id = React.useRef({}).current;
  const [pin, setPin] = React.useState<T | null>(null);
  const active = pin != null;
  React.useEffect(() => active && scope ? scope.register(id, () => setPin(null)) : undefined, [active, scope, id]);
  return { pin, setPin, claim: () => scope?.claim(id) };
}

function useWidth(initial: number) {
  const [width, setWidth] = React.useState(initial);
  const onLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    if (next > 0) setWidth(next);
  };
  return [Math.max(260, width), onLayout] as const;
}

function Empty({ children, tall = false }: { children: string; tall?: boolean }) {
  return <Text style={[styles.empty, tall && styles.emptyTall]}>{children}</Text>;
}

/** A legend whose entries switch a series on and off; the last one shown cannot be switched off. */
export function LegendToggle({ items, onToggle }: { items: { key: string; name: string; color: string; on: boolean }[]; onToggle: (key: string) => void }) {
  const shown = items.filter(({ on }) => on).length;
  return <View style={styles.legend}>
    {items.map(({ key, name, color, on }) => <FastPressable key={key} accessibilityRole="switch" accessibilityState={{ checked: on, disabled: on && shown === 1 }}
      accessibilityLabel={name} disabled={on && shown === 1} onPress={() => onToggle(key)} style={[styles.legendItem, on && styles.legendItemOn]}>
      <View style={[styles.swatch, { backgroundColor: on ? color : colors.border }]} />
      <Text style={[styles.legendText, !on && styles.legendTextOff]}>{name}</Text>
    </FastPressable>)}
  </View>;
}

type TrendSeries = { name: string; color: string; values: number[] };

/** Lines over time on one axis; the first series also gets a soft area. A tap pins every series of the day, sliding moves it. */
export function TrendChart({ labels, series, format, empty }: {
  labels: string[]; series: TrendSeries[]; format: (value: number) => string; empty: string;
}) {
  const palette = useThemeColors();
  const [W, onLayout] = useWidth(600);
  const { pin: hover, setPin: setHover, claim } = usePin<number>();
  // An SVG reference takes plain characters only.
  const gradient = 'trend' + React.useId().replace(/[^\w-]/g, '');
  const count = labels.length;
  const H = W < 480 ? 240 : 290, left = 48, right = 16, top = 14, bottom = 32;
  const x = (index: number) => count === 1 ? (left + W - right) / 2 : left + index * (W - left - right) / (count - 1);
  // The responder lives as long as the chart: it reads the current layout from here.
  const geometry = React.useRef({ x, count });
  geometry.current = { x, count };
  const gesture = React.useRef({ start: 0, index: -1, moved: false });
  const nearest = (at: number) => {
    const { x: place, count: total } = geometry.current;
    let index = 0;
    for (let next = 1; next < total; next++) if (Math.abs(place(next) - at) < Math.abs(place(index) - at)) index = next;
    return index;
  };
  const responder = React.useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => geometry.current.count > 0,
    onPanResponderGrant: (event) => {
      const start = event.nativeEvent.locationX;
      gesture.current = { start, index: nearest(start), moved: false };
    },
    onPanResponderMove: (_, state) => {
      // A finger sliding along the chart moves the pin; a tremble on the same day does not undo the tap.
      if (!gesture.current.moved && (Math.abs(state.dx) < 6 || Math.abs(state.dx) < Math.abs(state.dy))) return;
      const index = nearest(gesture.current.start + state.dx);
      if (index !== gesture.current.index || gesture.current.moved) { gesture.current.moved = true; setHover(index); }
    },
    onPanResponderRelease: () => {
      if (gesture.current.moved) return;
      const index = gesture.current.index;
      setHover((current) => current === index ? null : index);
    },
    // A vertical swipe scrolls the screen; a finger sliding along the days keeps the chart.
    onPanResponderTerminationRequest: () => !gesture.current.moved,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  if (!count || series.every(({ values }) => values.every((value) => !value))) return <Empty tall>{empty}</Empty>;
  const { high, low, ticks } = trendScale(series.flatMap(({ values }) => values));
  const y = (value: number) => top + (high - value) / (high - low) * (H - top - bottom);
  const show = thinned(count, W - left - right);
  const lines = series.map(({ values }) => values.map((value, index) => [x(index), y(value)] as const));
  const first = lines[0];
  const active = hover == null ? null : Math.min(hover, count - 1);
  const tipWidth = 184;
  const tipLeft = active == null ? 0 : Math.min(Math.max(x(active) - tipWidth / 2, 0), W - tipWidth);
  return <View style={styles.chart} onLayout={onLayout} onTouchStart={claim} {...responder.panHandlers}>
    <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`}>
      <Defs>
        <LinearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0%" stopColor={series[0].color} stopOpacity="0.2" />
          <Stop offset="100%" stopColor={series[0].color} stopOpacity="0" />
        </LinearGradient>
      </Defs>
      {ticks.map((tick) => <G key={tick}>
        <Line x1={left} x2={W - right} y1={y(tick)} y2={y(tick)} stroke={palette.raised} strokeWidth={1} />
        <SvgText x={left - 10} y={y(tick) + 4} textAnchor="end" fontSize={11} fontFamily="Inter_500Medium" fill={palette.textLight}>{shortNumber(tick)}</SvgText>
      </G>)}
      {low < 0 ? <Line x1={left} x2={W - right} y1={y(0)} y2={y(0)} stroke={palette.border} strokeWidth={1} /> : null}
      {count > 1 ? <Path d={`${smoothPath(first)} L ${x(count - 1)} ${y(0)} L ${x(0)} ${y(0)} Z`} fill={`url(#${gradient})`} /> : null}
      {lines.map((points, index) => count > 1
        ? <Path key={series[index].name} d={smoothPath(points)} fill="none" stroke={series[index].color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        : <Circle key={series[index].name} cx={points[0][0]} cy={points[0][1]} r={5} fill={series[index].color} stroke={palette.card} strokeWidth={2} />)}
      {labels.map((label, index) => show(index)
        ? <SvgText key={index} x={x(index)} y={H - 8} textAnchor="middle" fontSize={11} fontFamily="Inter_500Medium" fill={palette.textLight}>{label}</SvgText>
        : null)}
      {active != null ? <G>
        <Line x1={x(active)} x2={x(active)} y1={top} y2={H - bottom} stroke={palette.border} strokeWidth={1} strokeDasharray="3 5" />
        {lines.map((points, index) => <Circle key={index} cx={points[active][0]} cy={points[active][1]} r={4.5} fill={series[index].color}
          stroke={palette.card} strokeWidth={2} />)}
      </G> : null}
    </Svg>
    {active != null ? <View pointerEvents="none" style={[styles.tooltip, { left: tipLeft, top: 4, width: tipWidth }]}>
      <Text style={styles.tooltipLabel} numberOfLines={1}>{labels[active]}</Text>
      {series.map(({ name, color, values }) => <View key={name} style={styles.tooltipRow}>
        <View style={[styles.tooltipSwatch, { backgroundColor: color }]} />
        <Text style={styles.tooltipName} numberOfLines={1}>{name}</Text>
        <Text style={styles.tooltipFigure} numberOfLines={1}>{format(values[active])}</Text>
      </View>)}
    </View> : null}
  </View>;
}

/** Vertical bars of one measure; a tap on a column pins its value and a second line of context. */
export function ColumnChart({ data, color, format, empty, values }: {
  data: { label: string; value: number; note?: string }[]; color?: string; format: (value: number) => string; empty: string;
  /** Print the value above every column; only for a handful of columns. */
  values?: boolean;
}) {
  const palette = useThemeColors();
  const viz = useViz();
  const fill = color ?? viz.viz[0];
  const [W, onLayout] = useWidth(420);
  const { pin: hover, setPin: setHover, claim } = usePin<number>();
  if (!data.length || data.every(({ value }) => !value)) return <Empty>{empty}</Empty>;
  const labelled = !!values && data.length <= 8;
  const H = 220, left = 44, right = 8, top = labelled ? 24 : 12, bottom = 28;
  const high = columnHigh(data.map(({ value }) => value));
  const band = (W - left - right) / data.length;
  const bar = Math.max(3, Math.min(labelled ? 56 : 30, band - (labelled ? 12 : 2)));
  const y = (value: number) => top + (1 - Math.max(0, value) / high) * (H - top - bottom);
  const show = thinned(data.length, W - left - right, 44);
  const active = hover == null ? null : data[hover];
  const tap = (event: GestureResponderEvent) => {
    const index = Math.floor((event.nativeEvent.locationX - left) / band);
    if (index < 0 || index >= data.length) return;
    setHover((current) => current === index ? null : index);
  };
  const tipWidth = 140;
  const centre = hover == null ? 0 : left + band * (hover + 0.5);
  return <View style={styles.chart} onLayout={onLayout} onTouchStart={claim}>
    <FastPressable onPress={tap} accessibilityRole="image" accessibilityLabel={data.map(({ label, value }) => `${label}: ${format(value)}`).join(', ')}>
      <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`}>
        {[0, 0.5, 1].map((step) => <G key={step}>
          <Line x1={left} x2={W - right} y1={y(high * step)} y2={y(high * step)} stroke={palette.raised} strokeWidth={1} />
          <SvgText x={left - 8} y={y(high * step) + 4} textAnchor="end" fontSize={11} fontFamily="Inter_500Medium" fill={palette.textLight}>{shortNumber(high * step)}</SvgText>
        </G>)}
        {data.map(({ label, value }, index) => {
          const middle = left + band * (index + 0.5), height = H - bottom - y(value);
          const corner = Math.min(4, bar / 2, height);
          return <G key={index}>
            {height > 0 ? <Path fill={fill} opacity={hover == null || hover === index ? 1 : 0.45}
              d={`M ${middle - bar / 2} ${H - bottom} V ${y(value) + corner} Q ${middle - bar / 2} ${y(value)} ${middle - bar / 2 + corner} ${y(value)}
                H ${middle + bar / 2 - corner} Q ${middle + bar / 2} ${y(value)} ${middle + bar / 2} ${y(value) + corner} V ${H - bottom} Z`} /> : null}
            {labelled && value > 0 ? <SvgText x={middle} y={y(value) - 6} textAnchor="middle" fontSize={11} fontFamily="Inter_600SemiBold"
              fill={palette.textSecondary}>{shortNumber(value)}</SvgText> : null}
            {labelled || show(index) ? <SvgText x={middle} y={H - 8} textAnchor="middle" fontSize={11} fontFamily="Inter_500Medium"
              fill={palette.textLight}>{label}</SvgText> : null}
          </G>;
        })}
      </Svg>
    </FastPressable>
    {active && hover != null ? <View pointerEvents="none" style={[styles.tooltip, {
      left: Math.min(Math.max(centre - tipWidth / 2, 0), W - tipWidth), width: tipWidth,
      bottom: H - y(active.value) + 10,
    }]}>
      <Text style={styles.tooltipLabel} numberOfLines={1}>{active.label}</Text>
      <Text style={styles.tooltipValue} numberOfLines={1}>{format(active.value)}</Text>
      {active.note ? <Text style={styles.tooltipNote} numberOfLines={2}>{active.note}</Text> : null}
    </View> : null}
  </View>;
}

const RING = { size: 184, radius: 70, width: 26 };

/** An arc of the ring between two fractions of a turn, clockwise from the top. */
function ringArc(centre: number, ring: number, from: number, to: number) {
  const point = (turn: number) => {
    const angle = turn * 2 * Math.PI;
    return `${centre + ring * Math.sin(angle)} ${centre - ring * Math.cos(angle)}`;
  };
  return `M ${point(from)} A ${ring} ${ring} 0 ${to - from > 0.5 ? 1 : 0} 1 ${point(to)}`;
}

/** A ring of shares with the total in the middle and every part named beside it; a tap on a part puts it in the middle. */
export function DonutChart({ parts, format, total: caption, wide = false }: {
  parts: { name: string; value: number; color: string; note?: string }[]; format: (value: number) => string; total: string;
  /** Notes beside the parts fit from a tablet's width (PWA sm:). */
  wide?: boolean;
}) {
  const { pin: hover, setPin: setHover, claim } = usePin<string>();
  const { size, radius: ring, width } = RING;
  const round = 2 * Math.PI * ring;
  const { total, arcs } = donutArcs(parts, round);
  const active = arcs.find(({ part }) => part.name === hover)?.part;
  const toggle = (name: string) => setHover((current) => current === name ? null : name);
  // The ring is hit by its distance from the middle and its angle from the top, clockwise.
  const tapRing = (event: GestureResponderEvent) => {
    const dx = event.nativeEvent.locationX - size / 2, dy = event.nativeEvent.locationY - size / 2;
    const distance = Math.hypot(dx, dy);
    if (Math.abs(distance - ring) > width / 2 + 4) return;
    const along = ((Math.atan2(dy, dx) + Math.PI / 2 + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI) * round;
    const arc = arcs.find(({ offset, dash }) => along >= offset && along <= offset + dash + 2.5);
    if (arc) toggle(arc.part.name);
  };
  return <View style={styles.donut} onTouchStart={claim}>
    <FastPressable onPress={tapRing} style={{ width: size, height: size }} accessibilityRole="image"
      accessibilityLabel={arcs.map(({ part }) => `${part.name}: ${format(part.value)}`).join(', ')}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* Arcs as paths: a dashed circle starts and turns differently on iOS and Android. */}
        {arcs.map(({ part, offset, dash }) => {
          const props = { stroke: part.color, fill: 'none', strokeWidth: hover === part.name ? width + 4 : width,
            opacity: !hover || hover === part.name ? 1 : 0.4 };
          return dash >= round - 0.01 ? <Circle key={part.name} cx={size / 2} cy={size / 2} r={ring} {...props} />
            : <Path key={part.name} d={ringArc(size / 2, ring, offset / round, (offset + dash) / round)} {...props} />;
        })}
      </Svg>
      <View pointerEvents="none" style={styles.donutMiddle}>
        <Text style={styles.donutCaption} numberOfLines={1}>{active ? active.name : caption}</Text>
        <Text style={styles.donutTotal} numberOfLines={1} adjustsFontSizeToFit>{format(active ? active.value : total)}</Text>
        {active ? <Text style={styles.donutShare}>{Math.round(active.value / total * 100)}%</Text> : null}
      </View>
    </FastPressable>
    <View style={styles.donutLegend}>
      {parts.map(({ name, value, color, note }) => <FastPressable key={name} disabled={value <= 0} onPress={() => toggle(name)}
        accessibilityState={{ selected: hover === name }} style={[styles.donutRow, hover && hover !== name ? styles.dimmed : null]}>
        <View style={[styles.swatch, { backgroundColor: color }]} />
        <Text style={styles.donutName} numberOfLines={1}>{name}</Text>
        {note && wide ? <Text style={styles.donutNote}>{note}</Text> : null}
        <Text style={styles.donutValue}>{format(value)}</Text>
        <Text style={styles.donutPercent}>{sharePercent(value, total)}%</Text>
      </FastPressable>)}
    </View>
  </View>;
}

/** Ranked rows: a name, its figures and a thin bar of the leading measure. */
export function RankBars({ rows, color }: { rows: { key: string; name: string; note?: string; value: number; text: string; extra?: string }[]; color?: string }) {
  const viz = useViz();
  const high = Math.max(1, ...rows.map(({ value }) => value));
  return <View style={styles.rank}>
    {rows.map(({ key, name, note, value, text, extra }) => <View key={key}>
      <View style={styles.rankHead}>
        <Text style={styles.rankName} numberOfLines={1}>{name}</Text>
        {note ? <Text style={styles.rankNote}>{note}</Text> : null}
        <Text style={styles.rankValue}>{text}</Text>
        {extra ? <Text style={styles.rankExtra} numberOfLines={2}>{extra}</Text> : null}
      </View>
      <View style={styles.rankTrack}>
        <View style={[styles.rankBar, { width: `${Math.max(2, value / high * 100)}%`, backgroundColor: color ?? viz.viz[0] }]} />
      </View>
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  scope: { flexGrow: 1 },
  chart: { width: '100%' },
  empty: { paddingVertical: 64, textAlign: 'center', fontSize: 14, color: colors.textMuted },
  emptyTall: { paddingVertical: 80 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  legendItem: { height: 28, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: radius.pill,
    borderWidth: 1, borderColor: 'transparent' },
  legendItemOn: { borderColor: colors.border, backgroundColor: colors.background },
  legendText: { fontSize: 12, fontWeight: '500', color: colors.textPrimary },
  legendTextOff: { color: colors.textMuted, textDecorationLine: 'line-through' },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  tooltip: { position: 'absolute', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, borderRadius: radius.md,
    paddingHorizontal: 14, paddingVertical: 10, shadowColor: '#0F172A', shadowOpacity: 0.12, shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  tooltipLabel: { fontSize: 11, lineHeight: 13, fontWeight: '500', color: colors.textMuted },
  tooltipRow: { marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 8 },
  tooltipSwatch: { width: 8, height: 8, borderRadius: 2 },
  tooltipName: { flexShrink: 1, fontSize: 13, color: colors.textSecondary },
  tooltipFigure: { marginLeft: 'auto', paddingLeft: 12, fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  tooltipValue: { marginTop: 6, fontSize: 15, lineHeight: 17, fontWeight: '600', color: colors.textPrimary },
  tooltipNote: { marginTop: 6, fontSize: 11, lineHeight: 13, color: colors.textMuted },
  donut: { alignItems: 'center', gap: 20 },
  donutMiddle: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 36 },
  donutCaption: { maxWidth: '100%', fontSize: 11, fontWeight: '500', color: colors.textMuted, textAlign: 'center' },
  donutTotal: { marginTop: 4, maxWidth: '100%', fontSize: 17, lineHeight: 19, fontWeight: '600', color: colors.textPrimary, textAlign: 'center' },
  donutShare: { marginTop: 4, fontSize: 11, color: colors.textMuted },
  donutLegend: { alignSelf: 'stretch', gap: 8 },
  donutRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 22 },
  dimmed: { opacity: 0.5 },
  donutName: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  donutNote: { fontSize: 12, color: colors.textMuted },
  donutValue: { fontSize: 14, color: colors.textSecondary },
  donutPercent: { width: 40, textAlign: 'right', fontSize: 12, color: colors.textMuted },
  rank: { gap: 12 },
  rankHead: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  rankName: { flexShrink: 1, minWidth: 0, fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  rankNote: { flexShrink: 0, fontSize: 12, color: colors.textMuted },
  rankValue: { marginLeft: 'auto', flexShrink: 0, fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  rankExtra: { width: 96, flexShrink: 0, textAlign: 'right', fontSize: 12, color: colors.textMuted },
  rankTrack: { marginTop: 6, height: 6, width: '100%', borderRadius: radius.pill, backgroundColor: colors.background },
  rankBar: { height: '100%', borderRadius: radius.pill },
});
