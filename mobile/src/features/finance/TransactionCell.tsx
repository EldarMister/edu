import { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Field } from '@/components/ui';
import { apiError } from '@/lib/api';
import { colors, fontSize, spacing } from '@/theme';

type Choice = { value: string; label: string; translate?: boolean };

export function TransactionCell({ field, value, display, options, onSave }: {
  field: 'category' | 'note';
  value: string;
  display: string;
  options?: Choice[];
  onSave: (value: string) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const saving = useRef(false);
  const category = field === 'category';

  async function save() {
    if (draft === null || saving.current) return;
    const next = draft.trim();
    if (next === value) { setDraft(null); return; }
    saving.current = true;
    setPending(true);
    setError('');
    try {
      await onSave(next);
      setDraft(null);
    } catch (cause) {
      setError(apiError(cause));
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  if (draft === null) return <FastPressable accessibilityRole="button"
    accessibilityLabel={category ? 'Изменить категорию' : 'Изменить комментарий'} style={styles.trigger}
    onPress={() => { setDraft(value); setError(''); }}>
    <Text numberOfLines={2} style={styles.value}>{display}</Text>
    {category ? <PwaIcon name="chevronDown" size={12} color={colors.textMuted} /> : null}
  </FastPressable>;

  return <View style={styles.editor}>
    {options ? <Select title="Категория" value={draft} options={options} disabled={pending} onChange={setDraft} />
      : <Field accessibilityLabel="Комментарий" value={draft} onChangeText={setDraft} editable={!pending} autoFocus
        multiline numberOfLines={2} maxLength={500} style={styles.note} />}
    <View style={styles.actions}>
      <FastPressable accessibilityRole="button" disabled={pending} onPress={() => void save()} style={styles.action}>
        <Text style={[styles.link, pending && styles.disabled]} translate>Сохранить</Text>
      </FastPressable>
      <FastPressable accessibilityRole="button" disabled={pending} onPress={() => setDraft(null)} style={styles.action}>
        <Text style={[styles.link, pending && styles.disabled]} translate>Отмена</Text>
      </FastPressable>
    </View>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  trigger: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 32 },
  value: { flex: 1, color: colors.textPrimary, fontSize: fontSize.sm },
  editor: { gap: spacing.xs },
  note: { minHeight: 54, height: undefined, textAlignVertical: 'top', paddingVertical: spacing.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.sm },
  action: { minHeight: 32, justifyContent: 'center' },
  link: { fontSize: fontSize.xs, color: colors.primary },
  disabled: { opacity: 0.5 },
  error: { fontSize: fontSize.xs, color: colors.danger },
});
