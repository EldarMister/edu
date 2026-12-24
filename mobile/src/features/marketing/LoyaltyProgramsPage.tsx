// Port of PWA features/admin/pages/marketing/LoyaltyProgramsPage.tsx: how bonuses are earned and spent, and when a guest moves to a better group.
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { confirmEditorNavigation, useEditorDirty } from '@/components/EditorNavigationGuard';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { failure, usePrograms, useSavePrograms, type ClientGroup, type Program, type Programs } from '@/services/api/loyalty';
import { colors, spacing } from '@/theme';
import { DocumentField, formStyles, Note, NumberUnit, PageState, Radios } from './formParts';
import { programsDraft, programsInput, type Level } from './loyaltyRules';
import { percentText } from './loyaltyValues';

/** Opens «Группы клиентов», or a new group there (PWA links to the view); without it the words stay plain text. */
type OpenGroups = (create: boolean) => void;

export function LoyaltyProgramsPage({ onOpenGroups }: { onOpenGroups?: OpenGroups } = {}) {
  const query = usePrograms();
  if (!query.data) return <PageState query={query} layout="form" />;
  // After saving the form starts again from what the server keeps; a repeated answer leaves the draft alone.
  return <ProgramsForm key={JSON.stringify(query.data)} programs={query.data} onOpenGroups={onOpenGroups} />;
}

/** A link in the text: an edited form asks first. */
const openGroups = (open: OpenGroups, create: boolean) => () => confirmEditorNavigation(() => open(create));

function ProgramsForm({ programs, onOpenGroups }: { programs: Programs; onOpenGroups?: OpenGroups }) {
  const t = useT();
  const editable = usePermissions().canEditSection('marketing');
  const [initial] = useState(() => programsDraft(programs));
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const save = useSavePrograms();
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const { markSaved } = useEditorDirty(editable && dirty);
  const disabled = !editable || save.isPending;
  function change(patch: Partial<typeof form>) {
    setError('');
    save.reset();
    setForm((current) => ({ ...current, ...patch }));
  }
  function submit() {
    if (disabled || !dirty) return;
    const result = programsInput(form);
    if ('error' in result) return setError(t(result.error));
    save.mutate(result.input, { onSuccess: () => markSaved() });
  }
  const problem = error || failure(save.error);
  const levels = (program: Program) => <Levels program={program} groups={programs.groups.filter((group) => group.program === program)}
    on={form.on[program]} levels={form.levels[program]} disabled={disabled} onOpenGroups={onOpenGroups}
    onChange={(next, on) => change({ on: { ...form.on, [program]: on }, levels: { ...form.levels, [program]: next } })} />;
  const max = Number(form.maxBonusPercent);
  return <ScrollView keyboardShouldPersistTaps="handled" style={formStyles.surface} contentContainerStyle={formStyles.page}><AnchoredSelectScope>
    <Text accessibilityRole="header" style={styles.heading} translate>Бонусная система</Text>
    <Text style={[formStyles.muted, styles.about]}>
      <Text translate>Клиенты копят бонусы и оплачивают ими заказы или их часть. Один бонус равен одному сому.</Text>{' '}
      <Text style={onOpenGroups && styles.link} onPress={onOpenGroups && openGroups(onOpenGroups, false)} translate>Процент начисления</Text>{' '}
      <Text translate>задаётся в группе клиента.</Text>
    </Text>
    <View style={formStyles.form}>
      <DocumentField label="Максимальный %">
        <NumberUnit label="Максимальный процент оплаты чека бонусами" value={form.maxBonusPercent} unit="%" keyboardType="number-pad" disabled={disabled}
          onChange={(maxBonusPercent) => change({ maxBonusPercent })} />
        <Text style={formStyles.note}><Text translate>Какую часть чека можно оплатить бонусами.</Text>
          {max > 0 && max <= 100 ? ' ' + t('С чека на 1 000 с — до {amount} с.').replace('{amount}', (max * 10).toLocaleString('ru-RU')) : ''}</Text>
      </DocumentField>
      <DocumentField label="Приветственный бонус">
        <NumberUnit label="Приветственный бонус" value={form.welcomeBonus} unit="с" placeholder="0" disabled={disabled}
          onChange={(welcomeBonus) => change({ welcomeBonus })} />
        <Note>Начисляется один раз: когда гость выберет ваше заведение в ordo + или впервые покажет карту на кассе.</Note>
      </DocumentField>
      {levels('bonus')}
    </View>

    <Text accessibilityRole="header" style={[styles.heading, styles.headingNext]} translate>Скидочная система</Text>
    <Text style={[formStyles.muted, styles.about]} translate>Клиенты сразу получают скидку от суммы чека. Размер скидки задаётся в группе клиента.</Text>
    <View style={formStyles.form}>{levels('discount')}</View>
    {editable ? <View style={styles.footer}>
      <Button title={save.isPending ? 'Сохраняем…' : 'Сохранить'} size="md" fontWeight="600" style={styles.save} disabled={disabled || !dirty} onPress={submit} />
      {problem ? <Text accessibilityRole="alert" style={[formStyles.error, styles.message]}>{problem}</Text>
        : dirty ? <Text style={[formStyles.muted, styles.message]} translate>Есть несохранённые изменения</Text> : null}
    </View> : null}
  </AnchoredSelectScope></ScrollView>;
}

function Levels({ program, groups, on, levels, disabled, onChange, onOpenGroups }: {
  program: Program; groups: ClientGroup[]; on: boolean; levels: Level[]; disabled: boolean;
  onChange: (levels: Level[], on: boolean) => void; onOpenGroups?: OpenGroups;
}) {
  const t = useT();
  const used = new Set(levels.map(({ groupId }) => groupId));
  const options = (own: string) => groups.filter(({ id }) => id === own || !used.has(id))
    .map((group) => ({ value: group.id, label: `${group.name} · ${percentText(group.percent)}`, translate: false }));
  const set = (index: number, patch: Partial<Level>) => onChange(levels.map((level, i) => i === index ? { ...level, ...patch } : level), on);
  return <>
    <DocumentField label="Переход между группами">
      <Radios labels={{ yes: 'Есть', no: 'Нет' }} value={on ? 'yes' : 'no'} disabled={disabled}
        onChange={(value) => onChange(value === 'yes' && !levels.length ? [{ groupId: '', threshold: '' }] : levels, value === 'yes')} />
      <Note>{on ? 'Клиент перейдёт в группу сам, когда сумма его покупок дойдёт до условия. Назад группа не меняется.'
        : 'Группу клиента меняет только сотрудник.'}</Note>
    </DocumentField>
    {on ? <DocumentField label="Условия перехода">
      {!groups.length ? <Text style={[formStyles.muted, styles.noGroups]}>
        <Text translate>{program === 'bonus' ? 'Нет групп с бонусами.' : 'Нет групп со скидкой.'}</Text>
        {onOpenGroups ? <>{' '}<Text style={styles.link} onPress={openGroups(onOpenGroups, true)} translate>Добавить группу</Text></> : null}
      </Text> : <View style={styles.levels}>
        {levels.map((level, index) => <View key={index} style={styles.level}>
          <Text style={styles.from} translate>от</Text>
          <NumberUnit label="Сумма покупок" value={level.threshold} unit="с" placeholder="10000" disabled={disabled} style={styles.threshold}
            onChange={(threshold) => set(index, { threshold })} />
          <Text style={styles.arrow}>→</Text>
          <Select title="Группа" placeholder="Выберите группу" disabled={disabled} value={level.groupId} style={styles.group}
            options={options(level.groupId)} onChange={(groupId) => set(index, { groupId })} />
          {!disabled ? <FastPressable accessibilityRole="button" accessibilityLabel={t('Убрать условие')} hitSlop={4} style={styles.remove}
            onPress={() => onChange(levels.filter((_, i) => i !== index), on)}>
            <PwaIcon name="close" size={18} color={colors.textMuted} />
          </FastPressable> : null}
        </View>)}
        {!disabled && levels.length < groups.length ? <FastPressable accessibilityRole="button" hitSlop={8} style={styles.addLevel}
          onPress={() => onChange([...levels, { groupId: '', threshold: '' }], on)}>
          <Text style={formStyles.link} translate>Добавить</Text>
        </FastPressable> : null}
      </View>}
    </DocumentField> : null}
  </>;
}

const styles = StyleSheet.create({
  heading: { marginBottom: 4, fontSize: 18, fontWeight: '600', color: colors.textPrimary },
  headingNext: { marginTop: 36 },
  about: { maxWidth: 672, marginBottom: spacing.sm },
  link: { color: colors.primary },
  noGroups: { paddingVertical: spacing.sm },
  levels: { gap: spacing.sm },
  level: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  from: { fontSize: 14, color: colors.textSecondary },
  threshold: { width: 150 },
  arrow: { fontSize: 14, color: colors.textMuted },
  group: { width: 224, maxWidth: '100%', height: 40 },
  remove: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  addLevel: { alignSelf: 'flex-start', paddingVertical: 4 },
  footer: { marginTop: 32, paddingTop: spacing.lg, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.lg, rowGap: spacing.sm,
    borderTopWidth: 1, borderTopColor: colors.border },
  save: { minWidth: 128 },
  message: { flexShrink: 1 },
});
