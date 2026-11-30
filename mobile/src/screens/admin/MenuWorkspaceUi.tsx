// Native counterparts of the PWA catalogue chrome used across the «Меню» section:
// ToolButton / ColumnButton / RowIconButton / RowActionMenu / ColumnSettings / ListLoadError / printReport.
import React, { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, type ViewStyle } from 'react-native';
import * as Print from 'expo-print';
import { View } from '@/components/themed';
import { Alert, Text } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope } from '@/components/Select';
import { PwaIcon, type PwaIconName } from '@/components/PwaIcon';
import { Button, Toggle } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, radius, spacing } from '@/theme';
import { waitForNativePrintReturn } from './nativePrintLifecycle';
import { partialCostHint } from './menuRecipeDraft';

/** PWA Modal → centred dialog on tablets, bottom sheet on phones. */
export function useDialogPresentation(): 'dialog' | 'bottom' {
  return useWindowDimensions().width >= 768 ? 'dialog' : 'bottom';
}

export function MenuDialog({ title, onClose, footer, children, dismissible = true, tall = false }: {
  title: string; onClose: () => void; footer?: ReactNode; children: ReactNode; dismissible?: boolean; tall?: boolean;
}) {
  const presentation = useDialogPresentation();
  return <BottomSheet visible title={title} onClose={onClose} footer={footer} dismissible={dismissible}
    presentation={presentation} maxHeight={tall ? '92%' : '85%'}>
    <SheetScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.dialogBody}><AnchoredSelectScope>{children}</AnchoredSelectScope></SheetScrollView>
  </BottomSheet>;
}

export function DialogButtons({ children }: { children: ReactNode }) {
  return <View style={styles.dialogButtons}>{children}</View>;
}

/** Icon-only toolbar action (columns, export, print); long press reveals the PWA hover hint. */
export function ToolIconButton({ icon, label, onPress, disabled, loading, active }: {
  icon: PwaIconName; label: string; onPress: () => void; disabled?: boolean; loading?: boolean; active?: boolean;
}) {
  const t = useT();
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled, busy: !!loading, expanded: active }}
    disabled={disabled || loading} onPress={onPress} onLongPress={() => Alert.alert(t(label))}
    style={[styles.tool, active && styles.toolActive, (disabled || loading) && styles.disabled]}>
    <PwaIcon name={icon} size={18} color={active ? colors.primary : colors.textSecondary} />
  </FastPressable>;
}

/** Labelled secondary toolbar action (Корзина, Импорт, Добавить категорию). */
export function ToolTextButton({ icon, label, onPress, disabled }: {
  icon?: PwaIconName; label: string; onPress: () => void; disabled?: boolean;
}) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
    style={[styles.toolText, disabled && styles.disabled]}>
    {icon ? <PwaIcon name={icon} size={17} color={colors.textSecondary} /> : null}
    <Text style={styles.toolLabel} translate>{label}</Text>
  </FastPressable>;
}

/** «Добавить» — the blue catalogue-add button. */
export function AddButton({ label = 'Добавить', accessibilityLabel, onPress, disabled }: {
  label?: string; accessibilityLabel?: string; onPress: () => void; disabled?: boolean;
}) {
  const t = useT();
  return <FastPressable accessibilityRole="button" accessibilityLabel={t(accessibilityLabel ?? label)} disabled={disabled}
    onPress={onPress} style={[styles.add, disabled && styles.disabled]}>
    <Text style={styles.addText} translate>{label}</Text>
  </FastPressable>;
}

export function RowIconButton({ icon = 'pencil', label, onPress, active, disabled }: {
  icon?: PwaIconName; label: string; onPress: () => void; active?: boolean; disabled?: boolean;
}) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: active }}
    disabled={disabled} hitSlop={6} onPress={onPress} style={[styles.rowIcon, active && styles.rowIconActive, disabled && styles.disabled]}>
    <PwaIcon name={icon} size={16} color={icon === 'eye' ? colors.primary : colors.textMuted} strokeWidth={2} />
  </FastPressable>;
}

export type RowAction = { value: string; label: string; danger?: boolean };

/** «…» row menu: the PWA popover becomes a short action sheet. */
export function RowActionMenu({ label, title, actions, onAction, disabled }: {
  label: string; title?: string; actions: RowAction[]; onAction: (value: string) => void; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open, disabled: !!disabled }}
      disabled={disabled} hitSlop={6} onPress={() => setOpen(true)} style={[styles.rowIcon, disabled && styles.disabled]}>
      <PwaIcon name="ellipsis" size={16} color={colors.textMuted} />
    </FastPressable>
    {open ? <BottomSheet visible title={title} onClose={() => setOpen(false)}>
      <View style={styles.menu}>
        {actions.map((action) => {
          const danger = action.danger ?? action.value === 'delete';
          return <FastPressable key={action.value} accessibilityRole="menuitem" style={styles.menuItem}
            onPress={() => { setOpen(false); onAction(action.value); }}>
            {danger ? <PwaIcon name="trash" size={16} color={colors.danger} /> : null}
            <Text style={[styles.menuText, danger && { color: colors.danger }]} translate>{action.label}</Text>
          </FastPressable>;
        })}
      </View>
    </BottomSheet> : null}
  </>;
}

export function visibleColumns<Key extends string>(saved: readonly string[] | null, defaults: Key[], available = defaults) {
  if (!saved?.length) return defaults;
  const [required] = available;
  return [required, ...saved.filter((key): key is Key => key !== required && available.includes(key as Key))];
}

/** WarehouseColumnSettings: the first column is required, checked columns can be reordered. */
export function ColumnSettingsSheet<Key extends string>({ columns, available, resetColumns, label, onChange, onClose }: {
  columns: Key[]; available: Key[]; resetColumns: Key[]; label: (key: Key) => string;
  onChange: (columns: Key[], reset: boolean) => void; onClose: () => void;
}) {
  const [required] = available;
  const keys = [...new Set([...columns, ...available])].filter((key) => available.includes(key));
  function move(key: Key, offset: -1 | 1) {
    const visible = columns.filter((column) => column !== required);
    const index = visible.indexOf(key), target = index + offset;
    if (index < 0 || target < 0 || target >= visible.length) return;
    [visible[index], visible[target]] = [visible[target], visible[index]];
    onChange([required, ...visible], false);
  }
  return <MenuDialog title="Столбцы" onClose={onClose} footer={<DialogButtons>
    <Button title="Сбросить" variant="secondary" size="md" onPress={() => onChange(resetColumns, true)} style={styles.flex} />
    <Button title="Готово" size="md" onPress={onClose} style={styles.flex} />
  </DialogButtons>}>
    {keys.map((key) => {
      const checked = columns.includes(key);
      const movable = checked && key !== required;
      return <View key={key} style={styles.columnRow}>
        <Text style={styles.columnLabel} translate>{label(key)}</Text>
        {movable ? <>
          <FastPressable accessibilityRole="button" accessibilityLabel={'Выше: ' + label(key)} hitSlop={4} onPress={() => move(key, -1)}>
            <View style={styles.flipped}><PwaIcon name="chevronDown" size={15} color={colors.textMuted} /></View>
          </FastPressable>
          <FastPressable accessibilityRole="button" accessibilityLabel={'Ниже: ' + label(key)} hitSlop={4} onPress={() => move(key, 1)}>
            <PwaIcon name="chevronDown" size={15} color={colors.textMuted} />
          </FastPressable>
        </> : null}
        <Toggle accessibilityLabel={label(key)} checked={checked} disabled={key === required}
          onChange={(show) => onChange(keys.filter((column) => column === key ? show : columns.includes(column)), false)} />
      </View>;
    })}
  </MenuDialog>;
}

export function ListLoadError({ error, onRetry, pending }: { error: unknown; onRetry: () => void; pending: boolean }) {
  return <View accessibilityRole="alert" style={styles.loadError}>
    <Text style={styles.errorText}>{apiError(error)}</Text>
    <FastPressable accessibilityRole="button" disabled={pending} onPress={onRetry}>
      <Text style={styles.link} translate>{pending ? 'Загрузка…' : 'Повторить загрузку'}</Text>
    </FastPressable>
  </View>;
}

/** PartialCostMark: warning colour, a trailing * and the omitted items on press. */
export function PartialCostText({ children, missing, hint, style }: {
  children: string; missing?: readonly string[]; hint?: string; style?: object;
}) {
  const text = hint ?? partialCostHint(missing ?? []);
  return <Text style={[style, { color: colors.warning }]} accessibilityHint={text} onPress={() => Alert.alert(text)}>
    {children}*
  </Text>;
}

export function Spacer({ style }: { style?: ViewStyle }) {
  return <View style={[styles.flex, style]} />;
}

const escape = (value: string) => value.replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

/** PWA lib/report-output printReport: a titled table with an optional text section. */
export async function printTableReport(title: string, caption: string, headers: string[], rows: string[][],
  section?: { title: string; text: string }) {
  const head = headers.map((cell) => `<th>${escape(cell)}</th>`).join('');
  const body = rows.map((row) => `<tr>${row.map((cell) => `<td>${escape(cell)}</td>`).join('')}</tr>`).join('');
  const extra = section?.text.trim() ? `<h2>${escape(section.title)}</h2><p class="pre">${escape(section.text)}</p>` : '';
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>
@page { margin: 12mm; }
body { color: #000; background: #fff; font: 12px Arial, sans-serif; margin: 0; }
h1 { font-size: 18px; margin: 0 0 6px; } h2 { font-size: 14px; margin: 16px 0 6px; }
p { margin: 0 0 10px; color: #333; } .pre { white-space: pre-wrap; color: #000; }
table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; } tr { break-inside: avoid; }
th, td { border: 1px solid #ccc; padding: 5px 6px; text-align: left; vertical-align: top; overflow-wrap: break-word; }
th { background: #f5f5f5; }
</style></head><body><h1>${escape(title)}</h1>${caption ? `<p>${escape(caption)}</p>` : ''}
<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>${extra}</body></html>`;
  await waitForNativePrintReturn(() => Print.printAsync({ html }));
}

export const menuUiStyles = StyleSheet.create({
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  count: { fontSize: 14, color: colors.textMuted },
  empty: { paddingVertical: 48, alignItems: 'center', gap: spacing.md },
  emptyText: { textAlign: 'center', fontSize: 14, color: colors.textMuted },
  link: { fontSize: 14, color: colors.primary },
  muted: { fontSize: 12, color: colors.textMuted },
  error: { fontSize: 14, color: colors.danger },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  disabled: { opacity: 0.45 },
  dialogBody: { gap: spacing.md, paddingBottom: spacing.md },
  dialogButtons: { flexDirection: 'row', gap: spacing.sm },
  tool: { width: 40, height: 40, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white,
    alignItems: 'center', justifyContent: 'center' },
  toolActive: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  toolText: { height: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: radius.sm,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  toolLabel: { fontSize: 14, color: colors.textPrimary },
  add: { height: 40, paddingHorizontal: 16, borderRadius: radius.sm, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  addText: { fontSize: 14, fontWeight: '600', color: colors.white },
  rowIcon: { width: 32, height: 32, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  rowIconActive: { backgroundColor: colors.primarySoft },
  menu: { paddingBottom: spacing.md },
  menuItem: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm },
  menuText: { fontSize: 15, color: colors.textPrimary },
  columnRow: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  columnLabel: { flex: 1, fontSize: 14, color: colors.textPrimary },
  flipped: { transform: [{ rotate: '180deg' }] },
  loadError: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  errorText: { fontSize: 14, color: colors.danger },
  link: { fontSize: 14, color: colors.primary },
});
