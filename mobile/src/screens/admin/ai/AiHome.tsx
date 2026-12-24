// Port of PWA features/admin/pages/ai/AiHome.tsx: hints on the home page, «Все возможности» and «Память».
import React, { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { ActivityIndicator, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, radius, useThemeMode } from '@/theme';
import { useAiInsights, useAiMemory, type AiInsight, type AiStatus } from '@/services/api/ai';
import { aiAbilities, aiInsightWidth } from './aiBatch';
import { AI_ICON, AiIcon, aiStyles, Note } from './aiUi';

/**
 * «Все возможности»: просьба попадает в поле ввода, её можно поправить перед отправкой. The choice is carried out after the sheet
 * has gone: iOS opens neither a file chooser nor a keyboard under a closing window.
 */
export function AbilitiesModal({ visible, status, onPick, onClose }: { visible: boolean; status: AiStatus; onPick: (text: string, attach: boolean) => void; onClose: () => void }) {
  const t = useT();
  const chosen = useRef<{ text: string; attach: boolean } | null>(null);
  return <BottomSheet modal={448} visible={visible} onClose={onClose} title="Что умеет EDU AI" onDismiss={() => {
    const pick = chosen.current;
    chosen.current = null;
    if (pick) setTimeout(() => onPick(pick.text, pick.attach), 60);
  }}>
    <View style={styles.list}>
      <Text style={aiStyles.muted}>{t('Нажмите на пример — его можно поправить перед отправкой. Со скрепкой сначала откроется выбор файла.')}</Text>
      {aiAbilities(status).map((group) => <View key={group.title}>
        <Text style={styles.group} accessibilityRole="header">{t(group.title)}</Text>
        {group.items.map((item, index) => <FastPressable key={item.text} accessibilityRole="button" accessibilityLabel={item.text}
          onPress={() => { chosen.current = { text: t(item.text), attach: !!item.attach }; onClose(); }}
          style={({ pressed }) => [styles.ability, index > 0 && styles.line, pressed && styles.pressed]}>
          <Text style={styles.abilityText}>{t(item.text)}</Text>
          {item.attach ? <AiIcon d={AI_ICON.clip} size={18} color={colors.textMuted} /> : null}
        </FastPressable>)}
      </View>)}
    </View>
  </BottomSheet>;
}

/** Подсказки по данным заведения: их считает сервер, без модели и без расхода лимита. */
export function Insights({ enabled, disabled, onAsk }: { enabled: boolean; disabled: boolean; onAsk: (insight: AiInsight) => void }) {
  const t = useT();
  const dark = useThemeMode() === 'dark';
  const [room, setRoom] = useState(0);
  const { data } = useAiInsights(enabled);
  // An answer of another shape (a proxy's page instead of a list) shows no hints.
  if (!Array.isArray(data) || !data.length) return null;
  return <View style={styles.insights} accessibilityLabel={t('На что обратить внимание')} onLayout={(event) => setRoom(Math.floor(event.nativeEvent.layout.width))}>
    {room > 0 ? data.map((item) => <FastPressable key={item.id} accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={() => onAsk(item)}
      style={({ pressed }) => [styles.insight, { width: aiInsightWidth(room, data.length) }, pressed && styles.insightPressed, disabled && styles.off]}>
      <View style={styles.insightMark}><AiIcon d={item.tone === 'warn' ? AI_ICON.warn : AI_ICON.info} size={18} color={item.tone === 'warn' ? (dark ? '#F0B040' : '#B26A00') : colors.primary} /></View>
      <View style={styles.insightBody}>
        <Text style={styles.insightTitle}>{t(item.title)}</Text>
        <Text style={styles.insightText}>{t(item.text)}</Text>
      </View>
    </FastPressable>) : null}
  </View>;
}

/** «Память»: что помощник запомнил по просьбе пользователя. Записи видны и действуют только для него. */
export function MemoryModal({ visible, onError, onClose }: { visible: boolean; onError: (message: string) => void; onClose: () => void }) {
  const t = useT();
  const { list, forget } = useAiMemory(visible);
  const items = Array.isArray(list.data) ? list.data : [];
  return <BottomSheet modal={448} visible={visible} onClose={onClose} title="Память">
    <View style={styles.list}>
      <Text style={aiStyles.muted}>{t('EDU AI помнит это в каждом новом диалоге. Чтобы добавить запись, напишите в чате: «Запомни: …».')}</Text>
      {list.isError ? <Note tone="bad">{apiError(list.error)}</Note>
        : list.isPending ? <View style={styles.empty}><ActivityIndicator color={colors.primary} /></View>
          : !items.length ? <View style={styles.empty}><Text style={[aiStyles.muted, styles.center]}>{t('Пока ничего не запомнено')}</Text></View>
            : <View>{items.map((item, index) => <View key={item.id} style={[styles.memory, index === items.length - 1 && styles.last]}>
              <Text style={styles.memoryText}>{item.text}</Text>
              <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Забыть')}: ${item.text}`} accessibilityState={{ disabled: forget.isPending }} disabled={forget.isPending}
                onPress={() => forget.mutate(item.id, { onError: (error) => onError(apiError(error)) })} style={[styles.forget, forget.isPending && styles.forgetOff]}>
                <AiIcon d={AI_ICON.trash} size={16} color={colors.textMuted} />
              </FastPressable>
            </View>)}</View>}
    </View>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  list: { gap: 14 },
  group: { marginBottom: 4, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
  ability: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 10, paddingVertical: 9 },
  line: { borderTopWidth: 1, borderTopColor: 'rgba(226, 232, 240, 0.7)' },
  pressed: { backgroundColor: 'rgba(15, 23, 42, 0.05)' },
  abilityText: { flexShrink: 1, fontSize: 14, lineHeight: 20, color: colors.textPrimary },

  insights: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  insight: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    backgroundColor: colors.card },
  insightPressed: { borderColor: 'rgba(0, 91, 255, 0.5)', backgroundColor: 'rgba(0, 91, 255, 0.05)' },
  off: { opacity: 0.55 },
  insightMark: { marginTop: 1 },
  insightBody: { flex: 1, minWidth: 0 },
  insightTitle: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
  insightText: { marginTop: 2, fontSize: 13, lineHeight: 18, color: colors.textMuted },

  empty: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 32 },
  center: { textAlign: 'center' },
  memory: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: 'rgba(226, 232, 240, 0.7)' },
  last: { borderBottomWidth: 0 },
  memoryText: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  forget: { width: 36, height: 36, flexShrink: 0, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  forgetOff: { opacity: 0.4 },
});
