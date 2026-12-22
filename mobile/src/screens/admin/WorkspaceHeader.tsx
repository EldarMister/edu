import React from 'react';
import { StyleSheet, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { createStore, useStore, type StoreApi } from 'zustand';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';

/**
 * Port of PWA pages/WorkspaceHeader.tsx: a page renders its toolbar (period, columns, export, print)
 * and record count into the admin workspace header. Without a host (terminal), the actions stay inline.
 */
type Entry<T> = { owner: object; value: T } | null;
/**
 * PWA WorkspaceHeaderTitle: a page names itself in the header, with a back button when it has one or a button of its own
 * before the name (`leading`); `compact` is the smaller name of a phone.
 */
export type WorkspaceTitle = { title: string; onBack?: () => void; backLabel?: string; backHint?: string; leading?: React.ReactNode; compact?: boolean };
type HeaderState = { actions: Entry<React.ReactNode>; count: Entry<number>; title?: Entry<WorkspaceTitle>; oneRow?: Entry<boolean>; tabs?: Entry<React.ReactNode> };
const HeaderContext = React.createContext<StoreApi<HeaderState> | null>(null);

export function WorkspaceHeaderProvider({ children }: { children: React.ReactNode }) {
  const [store] = React.useState(() => createStore<HeaderState>(() => ({ actions: null, count: null })));
  return <HeaderContext.Provider value={store}>{children}</HeaderContext.Provider>;
}

function usePublish<K extends keyof HeaderState>(key: K, value: NonNullable<HeaderState[K]>['value'] | undefined) {
  const store = React.useContext(HeaderContext);
  const owner = React.useRef({}).current;
  React.useLayoutEffect(() => {
    if (!store) return;
    store.setState({ [key]: value === undefined ? null : { owner, value } } as Partial<HeaderState>);
  });
  React.useLayoutEffect(() => () => {
    if (store?.getState()[key]?.owner === owner) store.setState({ [key]: null } as Partial<HeaderState>);
  }, [key, owner, store]);
  return !!store;
}

export function WorkspaceHeaderActions({ children, style, oneRow }: {
  children: React.ReactNode; style?: StyleProp<ViewStyle>;
  /** On a phone the actions stay beside the title instead of taking a row of their own. */
  oneRow?: boolean;
}) {
  const hosted = usePublish('actions', children);
  usePublish('oneRow', oneRow);
  return hosted ? null : <View style={[styles.inline, style]}>{children}</View>;
}

export function WorkspaceHeaderCount({ count }: { count?: number }) {
  usePublish('count', count);
  return null;
}

/** The page's own header title (PWA WorkspaceHeaderTitle); the admin header shows it instead of the section's. */
export function WorkspaceHeaderTitle(title: WorkspaceTitle) {
  usePublish('title', title);
  return null;
}

export function useWorkspaceHeaderTitle() {
  const store = React.useContext(HeaderContext);
  return useStore(store ?? emptyStore, (state) => state.title?.value);
}

/** PWA .qr-head: from 900 px an app's sections stand beside its name; without room or a header they stay in the page. */
export function WorkspaceHeaderTabs({ children }: { children: React.ReactNode }) {
  const wide = useWindowDimensions().width > 900;
  const hosted = usePublish('tabs', wide ? children : undefined);
  return hosted && wide ? null : <>{children}</>;
}

export function useWorkspaceHeaderTabs() {
  const store = React.useContext(HeaderContext);
  return useStore(store ?? emptyStore, (state) => state.tabs?.value);
}

/** The page keeps its actions beside the title on a phone too. */
export function useWorkspaceHeaderOneRow() {
  const store = React.useContext(HeaderContext);
  return useStore(store ?? emptyStore, (state) => !!state.oneRow?.value);
}

export function WorkspaceActionsSlot({ style }: { style?: StyleProp<ViewStyle> }) {
  const store = React.useContext(HeaderContext);
  const actions = useStore(store ?? emptyStore, (state) => state.actions?.value);
  if (actions == null || actions === false) return null;
  return <View style={[styles.slot, style]}>{actions}</View>;
}

export function useWorkspaceHeaderCount() {
  const store = React.useContext(HeaderContext);
  return useStore(store ?? emptyStore, (state) => state.count?.value);
}

const emptyStore = createStore<HeaderState>(() => ({ actions: null, count: null }));

/** PWA ToolButton: an icon-only 36px toolbar action; the label is the accessibility name and long-press hint. */
export function ToolButton({ icon, label, onPress, disabled, expanded, disclosure }: {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  expanded?: boolean;
  disclosure?: boolean;
}) {
  const t = useT();
  const [hint, setHint] = React.useState(false);
  return <View>
    <FastPressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, expanded }} onLongPress={() => setHint(true)}
      onPressOut={() => setHint(false)} delayLongPress={350}
      style={[styles.tool, disclosure && styles.toolDisclosure, expanded && styles.toolExpanded, disabled && styles.toolDisabled]}>
      {icon}
      {disclosure ? <View style={[styles.caret, expanded && styles.caretOpen]} /> : null}
    </FastPressable>
    {hint ? <View pointerEvents="none" style={styles.hint}><Text style={styles.hintText} numberOfLines={1}>{t(label)}</Text></View> : null}
  </View>;
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  slot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, minWidth: 0 },
  title: { marginBottom: 20 },
  tool: { height: 36, minWidth: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' },
  toolDisclosure: { gap: 4, paddingLeft: 8, paddingRight: 7 },
  toolExpanded: { backgroundColor: '#E8F0FF' },
  toolDisabled: { opacity: 0.56 },
  caret: { width: 0, height: 0, borderLeftWidth: 3, borderRightWidth: 3, borderTopWidth: 3, borderLeftColor: 'transparent',
    borderRightColor: 'transparent', borderTopColor: colors.primary },
  caretOpen: { transform: [{ rotate: '180deg' }] },
  hint: { position: 'absolute', top: 42, right: 0, zIndex: 20, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8,
    borderWidth: 1, borderColor: '#E3E8EF', backgroundColor: colors.card, shadowColor: '#0F172A', shadowOpacity: 0.14,
    shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  hintText: { fontSize: 14, lineHeight: 18, color: colors.textPrimary },
});
