// Port of PWA EduAiPage HistoryDrawer: the dialogues, sliding out from the left by the button in the header.
import React, { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { Easing, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, FlatList, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { useRadioOverlayBlocker } from '@/features/ptt/radioVisibility';
import { HandPointer } from '@/features/hand-control/HandPointer';
import { HandTargetModal } from '@/features/hand-control/targets';
import { useT } from '@/lib/i18n';
import { colors, radius, useThemedStyle } from '@/theme';
import type { AiConversationRow } from '@/services/api/ai';
import { AI_ICON, AiButton, AiIcon } from './aiUi';

const SLIDE = { duration: 200, easing: Easing.out(Easing.ease) };

export function AiHistoryDrawer({ rows, loading, current, removing, onOpen, onNew, onRemove, onMemory, onClose }: {
  rows: AiConversationRow[]; loading: boolean; current: string | null; removing: boolean;
  onOpen: (id: string) => void; onNew: () => void; onRemove: (row: AiConversationRow, done: () => void) => void; onMemory?: () => void; onClose: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const width = Math.min(330, screen.width - 48);
  const [search, setSearch] = useState('');
  const [focused, setFocused] = useState(false);
  const [asking, setAsking] = useState<AiConversationRow | null>(null);
  useRadioOverlayBlocker(true);

  const offset = useSharedValue(reduceMotion ? 0 : -width);
  useEffect(() => { offset.value = reduceMotion ? 0 : withTiming(0, SLIDE); }, [offset, reduceMotion]);
  const close = useCallback(() => {
    if (reduceMotion) { onClose(); return; }
    offset.value = withTiming(-width, SLIDE, (finished) => { if (finished) runOnJS(onClose)(); });
  }, [offset, onClose, reduceMotion, width]);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: offset.value }] }));
  const fade = useAnimatedStyle(() => ({ opacity: 1 + offset.value / width }));
  // The panel follows a finger pushing it back, like the workspace's own drawer.
  const push = React.useMemo(() => Gesture.Pan().maxPointers(1).activeOffsetX(-10).failOffsetY([-10, 10])
    .onUpdate((event) => { offset.value = Math.min(0, Math.max(-width, event.translationX)); })
    .onEnd((event) => {
      if (offset.value < -width * 0.35 || event.velocityX < -550) runOnJS(close)();
      else offset.value = withTiming(0, SLIDE);
    }), [close, offset, width]);

  const panel = useThemedStyle(styles.panel);
  const wanted = search.trim().toLowerCase();
  const found = wanted ? rows.filter((row) => row.title.toLowerCase().includes(wanted)) : rows;

  return <Modal visible transparent animationType="none" statusBarTranslucent hardwareAccelerated onRequestClose={close}
    supportedOrientations={['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right']}>
    <HandTargetModal>
      <GestureHandlerRootView style={styles.root}>
        <Animated.View style={[styles.backdrop, fade]}>
          <FastPressable accessibilityLabel={t('Закрыть')} onPress={close} style={StyleSheet.absoluteFill} />
        </Animated.View>
        <GestureDetector gesture={push}>
          <Animated.View accessibilityViewIsModal accessibilityLabel={t('Диалоги')}
            style={[panel, { width, paddingTop: 14 + insets.top, paddingBottom: 12 + insets.bottom }, slide]}>
            <KeyboardAvoidingView style={styles.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
              <View style={styles.head}>
                <Text style={styles.title} accessibilityRole="header">{t('Диалоги')}</Text>
                <FastPressable accessibilityRole="button" accessibilityLabel={t('Закрыть')} onPress={close} style={styles.iconButton}>
                  <AiIcon d={AI_ICON.close} width={2.2} color={colors.textMuted} />
                </FastPressable>
              </View>
              <FastPressable accessibilityRole="button" onPress={onNew} style={styles.fresh}>
                <AiIcon d={AI_ICON.compose} />
                <Text style={styles.freshText}>{t('Новый диалог')}</Text>
              </FastPressable>
              {rows.length > 8 ? <TextInput value={search} onChangeText={setSearch} placeholder="Поиск по диалогам" accessibilityLabel={t('Поиск по диалогам')}
                returnKeyType="search" autoCorrect={false} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
                style={[styles.search, focused && styles.searchFocused]} /> : null}
              {loading ? <View style={styles.empty}><ActivityIndicator color={colors.primary} /></View>
                : found.length === 0 ? <View style={styles.empty}><Text style={styles.emptyText}>{t(rows.length ? 'Ничего не найдено' : 'Диалогов пока нет')}</Text></View>
                  : <FlatList data={found} keyExtractor={(row: AiConversationRow) => row.id} style={styles.list} keyboardShouldPersistTaps="handled"
                    initialNumToRender={20} renderItem={({ item: row }: { item: AiConversationRow }) => <View style={[styles.row, row.id === current && styles.rowCurrent]}>
                      <FastPressable accessibilityRole="button" accessibilityState={{ selected: row.id === current }} onPress={() => onOpen(row.id)} style={styles.open}>
                        <Text style={styles.name} numberOfLines={1}>{row.title}</Text>
                        <Text style={styles.date} numberOfLines={1}>{new Date(row.updatedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}</Text>
                      </FastPressable>
                      <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Удалить диалог')}: ${row.title}`} onPress={() => setAsking(row)} style={styles.iconButton}>
                        <AiIcon d={AI_ICON.trash} size={16} color={colors.textMuted} />
                      </FastPressable>
                    </View>} />}
              {onMemory ? <FastPressable accessibilityRole="button" onPress={onMemory} style={[styles.fresh, styles.memory]}>
                <AiIcon d={AI_ICON.bookmark} />
                <Text style={styles.freshText}>{t('Память')}</Text>
              </FastPressable> : null}
            </KeyboardAvoidingView>
          </Animated.View>
        </GestureDetector>
        {/* Inside the drawer's own window: iOS does not open a second one beside it. */}
        <BottomSheet modal={448} visible={!!asking} onClose={() => setAsking(null)} title="Удалить диалог?" dismissible={!removing}
          footer={<View style={styles.dialogButtons}>
            <AiButton title="Отмена" onPress={() => setAsking(null)} />
            <AiButton variant="danger" title="Удалить" disabled={removing} onPress={() => asking && onRemove(asking, () => setAsking(null))} />
          </View>}>
          <Text style={styles.dialogText}>«{asking?.title}» {t('исчезнет из списка вместе с вложениями. То, что уже сохранено в меню и на складе, останется.')}</Text>
        </BottomSheet>
        <HandPointer />
      </GestureHandlerRootView>
    </HandTargetModal>
  </Modal>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.4)' },
  panel: { height: '100%', paddingHorizontal: 12, backgroundColor: colors.card, shadowColor: '#000000', shadowOpacity: 0.2, shadowRadius: 16,
    shadowOffset: { width: 0, height: 0 }, elevation: 16 },
  body: { flex: 1, minHeight: 0, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 8 },
  title: { fontSize: 20, lineHeight: 28, fontWeight: '600', color: colors.textPrimary },
  iconButton: { width: 36, height: 36, flexShrink: 0, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  fresh: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, paddingVertical: 10, borderRadius: 12 },
  memory: { marginTop: 'auto', borderTopWidth: 1, borderTopColor: colors.border, borderRadius: 0, paddingTop: 14 },
  freshText: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: '500', color: colors.textPrimary },
  search: { height: 38, borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 0, fontSize: 14,
    color: colors.textPrimary, backgroundColor: colors.white },
  searchFocused: { borderColor: colors.primary },
  empty: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 32 },
  emptyText: { fontSize: 13, lineHeight: 20, color: colors.textMuted, textAlign: 'center' },
  list: { flex: 1, minHeight: 0 },
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: 12 },
  rowCurrent: { backgroundColor: 'rgba(15, 23, 42, 0.06)' },
  open: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, paddingVertical: 10, paddingRight: 4, paddingLeft: 8 },
  name: { flexShrink: 1, minWidth: 0, fontSize: 15, lineHeight: 20, color: colors.textPrimary },
  date: { flexShrink: 0, fontSize: 12, lineHeight: 16, color: colors.textMuted },
  dialogButtons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  dialogText: { fontSize: 14, lineHeight: 24, color: colors.textSecondary },
});
