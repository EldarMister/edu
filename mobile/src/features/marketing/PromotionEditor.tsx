// Port of PWA features/admin/pages/marketing/PromotionEditor.tsx: the promotion card in the menu and warehouse style.
import React, { useState, type ReactNode } from 'react';
import { Platform, StyleSheet, useWindowDimensions } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet } from '@/components/BottomSheet';
import { DateField } from '@/components/DateField';
import { FastPressable } from '@/components/FastPressable';
import { FormCheckbox } from '@/components/FormCheckbox';
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { useGuardedEditorClose } from '@/components/useGuardedEditorClose';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, fontSize, radius, spacing } from '@/theme';
import { parseIsoDate } from '@/utils/calendarDate';
import { WarehouseConfirmDialog } from '@/screens/admin/WarehouseUiKit';
import { WarehouseWorkspace } from '@/screens/admin/WarehouseWorkspace';
import { useChangePromotion } from './api';
import {
  accessLabels, chosenItems, effectiveAccess, fields, itemOptions, promotionError, template, toggleItem, typedTime, weekdays,
  type Access, type Catalog, type Promotion, type Rule,
} from './promotionRules';

/** PWA DocumentField: the label beside the control from 640px, above it on a phone; `hint` is the PWA InfoHint. */
function DocumentField({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  const t = useT();
  const wide = useWindowDimensions().width >= 640;
  const [open, setOpen] = useState(false);
  return <View accessibilityLabel={t(label)} style={[styles.field, wide && styles.fieldWide]}>
    <View style={[styles.labelBox, wide && styles.labelWide]}>
      <Text style={styles.label} translate>{label}</Text>
      {hint ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t(label)}: ${t('подробнее')}`}
        accessibilityState={{ expanded: open }} hitSlop={8} onPress={() => setOpen((value) => !value)}>
        <PwaIcon name="info" size={15} color={open ? colors.primary : colors.textMuted} />
      </FastPressable> : null}
    </View>
    <View style={styles.control}>
      {hint && open ? <View style={styles.hintBox}>{hint}</View> : null}
      {children}
    </View>
  </View>;
}

function Note({ children, tone }: { children: ReactNode; tone?: 'warning' }) {
  return <Text accessibilityRole={tone ? 'alert' : undefined} style={[styles.note, tone === 'warning' && styles.warning]} translate>{children}</Text>;
}

/** A choice of one, as radio buttons in the warehouse and menu cards. */
function Radios<T extends string>({ labels, value, onChange, disabled, unavailable = [] }: {
  labels: Record<T, string>; value: T; onChange: (value: T) => void; disabled?: boolean; unavailable?: T[];
}) {
  return <View accessibilityRole="radiogroup" style={styles.choices}>
    {(Object.keys(labels) as T[]).map((key) => {
      const off = !!disabled || unavailable.includes(key);
      const checked = key === value;
      return <FastPressable key={key} accessibilityRole="radio" accessibilityLabel={labels[key]} accessibilityState={{ checked, disabled: off }}
        disabled={off} onPress={() => onChange(key)} style={styles.choice}>
        <View style={[styles.radio, checked && styles.radioOn]}>{checked ? <View style={styles.radioDot} /> : null}</View>
        <Text style={[styles.text, off && styles.mutedText]} translate>{labels[key]}</Text>
      </FastPressable>;
    })}
  </View>;
}

function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <FormCheckbox accessibilityLabel={label} checked={checked} onChange={onChange} disabled={disabled} style={styles.check}>
    <Text style={styles.text} translate>{label}</Text>
  </FormCheckbox>;
}

/** PWA poster-number-unit: the number with its unit at the right. */
function NumberUnit({ label, value, onChange, unit, disabled, keyboardType = 'decimal-pad', placeholder }: {
  label: string; value: string; onChange: (value: string) => void; unit: ReactNode; disabled?: boolean;
  keyboardType?: 'decimal-pad' | 'number-pad'; placeholder?: string;
}) {
  return <View style={styles.numberUnit}>
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={!disabled} keyboardType={keyboardType}
      placeholder={placeholder} style={styles.numberInput} />
    <View style={styles.unit}>{typeof unit === 'string' ? <Text style={styles.unitText} translate>{unit}</Text> : unit}</View>
  </View>;
}

/** PWA <input type="time">: typed, or chosen in the phone's own clock. */
function TimeField({ label, value, onChange, disabled }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [hours, minutes] = value.split(':').map(Number);
  const date = new Date();
  date.setHours(hours || 0, minutes || 0, 0, 0);
  const choose = (chosen: Date) => onChange(`${String(chosen.getHours()).padStart(2, '0')}:${String(chosen.getMinutes()).padStart(2, '0')}`);
  const show = () => {
    if (Platform.OS !== 'android') { setOpen(true); return; }
    DateTimePickerAndroid.open({ value: date, mode: 'time', is24Hour: true,
      onChange: (event, chosen) => { if (event.type === 'set' && chosen) choose(chosen); } });
  };
  return <View style={styles.time}>
    <TextInput accessibilityLabel={label} style={styles.timeInput} value={value} editable={!disabled}
      placeholder="ЧЧ:ММ" keyboardType="number-pad" maxLength={5} onChangeText={(text) => onChange(typedTime(text))} />
    <FastPressable accessibilityRole="button" accessibilityLabel={`${t(label)}: ${t('Выбрать время')}`} disabled={disabled} onPress={show}
      hitSlop={6} style={styles.timeButton}>
      <PwaIcon name="clock" size={16} color={colors.textMuted} />
    </FastPressable>
    {open ? <BottomSheet visible onClose={() => setOpen(false)} title={label} bodyDraggable={false}
      footer={<Button title="Готово" onPress={() => setOpen(false)} />}>
      <DateTimePicker value={date} mode="time" display="spinner" is24Hour onChange={(_event, chosen) => { if (chosen) choose(chosen); }} />
    </BottomSheet> : null}
  </View>;
}

function AccessNote() {
  return <>
    <Text style={styles.note} translate>Сотрудник, который при оплате может применить эту скидку и закрыть чек с ней.</Text>
    <Text style={styles.note}>
      <Text style={styles.strongNote} translate>Кассир</Text>{' '}
      <Text translate>— владелец, администратор и сотрудник, у должности которого на вкладке «Касса» разрешено хотя бы одно: просматривать все заказы, печатать чеки, оформлять доставку или кассовые смены. Остальные —</Text>{' '}
      <Text style={styles.strongNote} translate>официанты</Text>.
    </Text>
    <Text style={styles.note} translate>Это не настройка «Кто принимает оплату» в «Настройках»: там выбирают, кто вообще закрывает счета, а здесь — кому разрешено закрыть счёт со скидкой.</Text>
  </>;
}

/** PWA btn-ghost: a text button of the editor footer. */
function GhostButton({ title, onPress, disabled, danger }: { title: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return <FastPressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
    style={[styles.ghost, disabled && styles.disabled]}>
    <Text style={[styles.ghostText, danger && styles.dangerText]} translate>{title}</Text>
  </FastPressable>;
}

export function DiscountAccess({ value, disabled, paymentTaker, onChange }: {
  value: Access; disabled?: boolean; paymentTaker: Catalog['paymentTaker']; onChange: (value: Access) => void;
}) {
  // Waiters take no payment at all («Кто принимает оплату» → «Касса»): only the cashier can apply a discount.
  const tillOnly = paymentTaker === 'register';
  const shown = effectiveAccess(value, paymentTaker);
  return <DocumentField label="Кто оформляет скидку" hint={<AccessNote />}>
    <Radios labels={accessLabels} value={shown} onChange={onChange} disabled={disabled} unavailable={tillOnly ? ['waiter', 'both'] : []} />
    {tillOnly ? <Note>Официанты сейчас не принимают оплату: в «Настройки» → «Оплата и касса» выбрано «Кто принимает оплату — Касса». Поэтому скидку оформляет только кассир.</Note>
      : <Note>Кто при оплате может применить скидку и закрыть с ней чек.</Note>}
    {value === 'waiter' && tillOnly ? <Note tone="warning">Эта скидка оформляется только официантом, поэтому сейчас её никто не сможет применить. Выберите «Кассир».</Note> : null}
  </DocumentField>;
}

function Items({ catalog, rule, exclude = false, change, disabled }: {
  catalog: Catalog; rule: Rule; exclude?: boolean; change: (patch: Partial<Rule>) => void; disabled: boolean;
}) {
  const t = useT();
  const options = itemOptions(catalog, t('Категория')).map((option) => ({ ...option, translate: false }));
  const { selected, used } = chosenItems(rule, exclude);
  const label = exclude ? 'Исключения' : 'На что действует скидка';
  const toggle = (value: string) => change(toggleItem(rule, exclude, value));
  const name = (id: string) => options.find((option) => option.value === id)?.label;
  return <DocumentField label={label}>
    <Select searchable disabled={disabled} title={label} value="" onChange={toggle}
      placeholder={t(selected.length ? 'Добавить категорию или блюдо' : exclude ? 'Без исключений' : 'Всё меню')}
      options={options.filter((option) => !used.has(option.value))} />
    {selected.length ? <View style={styles.chips}>{selected.map((id) => <FastPressable key={id} accessibilityRole="button"
      accessibilityLabel={`${t('Убрать')}: ${name(id) ?? t('позиция удалена')}`} disabled={disabled} onPress={() => toggle(id)} style={styles.chip}>
      <Text style={styles.chipText} translate={!name(id)}>{name(id) ?? 'Позиция удалена'}</Text>
      {!disabled ? <Text style={styles.chipCross}>×</Text> : null}
    </FastPressable>)}</View> : null}
  </DocumentField>;
}

export function PromotionEditor({ catalog, existing, kind, readOnly, onClose }: {
  catalog: Catalog; existing?: Promotion; kind?: string; readOnly: boolean; onClose: () => void;
}) {
  const t = useT();
  const [initial] = useState(() => existing ? fields(existing) : template(kind));
  const [rule, setRule] = useState(initial);
  const [remove, setRemove] = useState(false);
  const [error, setError] = useState('');
  const save = useChangePromotion();
  const disabled = readOnly || save.isPending;
  const guarded = useGuardedEditorClose(JSON.stringify(rule) !== JSON.stringify(initial), onClose);
  const done = () => { guarded.markSaved(); onClose(); };
  function change(patch: Partial<Rule>) {
    setError('');
    save.reset();
    setRule((current) => ({ ...current, ...patch }));
  }
  function submit() {
    if (disabled) return;
    const problem = promotionError(rule);
    if (problem) return setError(t(problem));
    save.mutate({ rule, id: existing?.id }, { onSuccess: done });
  }
  const failure = error || (save.error ? apiError(save.error) : '');
  const shared = { catalog, rule, change, disabled };
  const startDate = parseIsoDate(rule.startDate) ?? undefined;
  return <WarehouseWorkspace title={existing ? readOnly ? 'Условия акции' : 'Редактирование акции' : 'Добавление акции'} onClose={guarded.close}
    footer={<View style={styles.footer}>
      <View style={styles.buttons}>
        {!readOnly ? <Button title={save.isPending ? 'Сохраняем…' : existing ? 'Сохранить' : 'Добавить'} size="md" fontWeight="600"
          disabled={disabled} onPress={submit} style={styles.save} /> : null}
        <GhostButton title={readOnly ? 'Закрыть' : 'Отмена'} onPress={guarded.close} />
        {existing && !readOnly ? <GhostButton title="Удалить" danger disabled={disabled} onPress={() => setRemove(true)} /> : null}
      </View>
      {failure ? <Text accessibilityRole="alert" style={styles.error}>{failure}</Text> : null}
    </View>}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}><AnchoredSelectScope>
      <View style={styles.form}>
        <DocumentField label="Название">
          <TextInput accessibilityLabel="Название" style={styles.input} maxLength={100} value={rule.name} editable={!disabled}
            placeholder="Например, Счастливые часы" onChangeText={(name) => change({ name })} />
        </DocumentField>
        <DocumentField label="Скидка">
          <NumberUnit label="Размер скидки" value={rule.value} disabled={disabled} onChange={(value) => change({ value })}
            unit={<Select title="Скидка в процентах или в сомах" value={rule.type} disabled={disabled} style={styles.unitSelect}
              textStyle={styles.unitText} onChange={(type) => change({ type })}
              options={[{ value: 'percent' as const, label: '%', translate: false }, { value: 'fixed' as const, label: 'сом' }]} />} />
        </DocumentField>
        <DocumentField label="Округление">
          <Check label="Округлять до целых сом" checked={rule.roundTotal} disabled={disabled} onChange={(roundTotal) => change({ roundTotal })} />
          <Note>{rule.roundTotal ? 'Сумма к оплате со скидкой станет целой: до 50 тыйын — вниз, больше 50 — вверх. Например, 198,50 → 198, 198,60 → 199.'
            : 'Сумма к оплате со скидкой может быть с тыйынами, например 921,50 с.'}</Note>
        </DocumentField>
        <DocumentField label="Для кого">
          <Radios labels={{ all: 'Все гости', birthday: 'Именинники' }} value={rule.birthday ? 'birthday' : 'all'} disabled={disabled}
            onChange={(value) => change({ birthday: value === 'birthday', automatic: false })} />
          {rule.birthday ? <Note>При оплате сотрудник подтвердит, что у гостя сегодня день рождения.</Note> : null}
        </DocumentField>
        <DiscountAccess value={rule.access} paymentTaker={catalog.paymentTaker} disabled={disabled} onChange={(access) => change({ access })} />
        <DocumentField label="Применение">
          <View style={styles.choices}>
            <Check label="Акция включена" checked={rule.enabled} disabled={disabled} onChange={(enabled) => change({ enabled })} />
            {!rule.birthday ? <Check label="Применять автоматически" checked={rule.automatic} disabled={disabled}
              onChange={(automatic) => change({ automatic })} /> : null}
          </View>
          {rule.automatic ? <Note>При оплате выберется самая выгодная из доступных автоматических акций. Выбор можно изменить.</Note> : null}
        </DocumentField>

        <Text accessibilityRole="header" style={styles.heading} translate>Расписание</Text>
        <DocumentField label="Дата начала">
          <DateField accessibilityLabel={t('Дата начала')} value={rule.startDate} editable={!disabled} required containerStyle={styles.date}
            onChangeText={(day) => change({ startDate: day, endDate: rule.endDate === rule.startDate ? day || null : rule.endDate })} />
        </DocumentField>
        <DocumentField label="Дата окончания">
          <DateField accessibilityLabel={t('Дата окончания')} placeholder={t('Бессрочно')} value={rule.endDate ?? ''} editable={!disabled}
            minimumDate={startDate} containerStyle={styles.date} onChangeText={(day) => change({ endDate: day || null })} />
        </DocumentField>
        <DocumentField label="Дни недели">
          <View style={styles.choices}>{weekdays.map((label, index) => {
            const day = index + 1;
            const on = rule.weekdays.includes(day);
            return <Check key={day} label={label} checked={on} disabled={disabled}
              onChange={() => change({ weekdays: on ? rule.weekdays.filter((value) => value !== day) : [...rule.weekdays, day].sort() })} />;
          })}</View>
        </DocumentField>
        <DocumentField label="Время по Бишкеку">
          <View style={styles.times}>
            <TimeField label="Время начала" value={rule.startTime} disabled={disabled} onChange={(startTime) => change({ startTime })} />
            <Text style={styles.text}>—</Text>
            <TimeField label="Время окончания" value={rule.endTime} disabled={disabled} onChange={(endTime) => change({ endTime })} />
          </View>
          {rule.endTime < rule.startTime ? <Note>Окончание на следующий день</Note> : null}
        </DocumentField>

        <Text accessibilityRole="header" style={styles.heading} translate>Условия акции</Text>
        <DocumentField label="Сумма чека от">
          <NumberUnit label="Сумма чека от" value={rule.minAmount} placeholder="0" unit="с" disabled={disabled}
            onChange={(minAmount) => change({ minAmount })} />
        </DocumentField>
        <Items {...shared} />
        <Items {...shared} exclude />
        <DocumentField label="Количество подходящих блюд от">
          <NumberUnit label="Количество подходящих блюд от" value={rule.minQuantity ? String(rule.minQuantity) : ''} unit="шт"
            keyboardType="number-pad" disabled={disabled} onChange={(text) => change({ minQuantity: Number(text.replace(/\D/g, '').slice(0, 5)) })} />
          <Note>На чек действует одна акция. Не участвуют блюда с уже сниженной ценой и блюда с отметкой «Не участвует в скидках» в карточке. Фиксированная скидка вычитается один раз.</Note>
        </DocumentField>
      </View>
    </AnchoredSelectScope></ScrollView>
    {remove && existing ? <WarehouseConfirmDialog title="Удалить акцию?" pending={disabled} pendingLabel="Удалить" error={save.error}
      onClose={() => setRemove(false)} onConfirm={() => save.mutate({ remove: existing.id }, { onSuccess: done })}>
      <Text style={styles.dialogText}>{t('Акция «{name}» станет недоступна при оплате. Оплаченные чеки сохранятся.').replace('{name}', existing.name)}</Text>
    </WarehouseConfirmDialog> : null}
  </WarehouseWorkspace>;
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: 64 },
  form: { gap: spacing.lg, paddingTop: spacing.sm },
  field: { gap: 6 },
  fieldWide: { flexDirection: 'row', alignItems: 'flex-start', gap: 20 },
  labelBox: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  labelWide: { width: 190, paddingTop: 10 },
  label: { fontSize: 14, color: colors.textSecondary },
  control: { flex: 1, minWidth: 0, maxWidth: 576, gap: 4 },
  hintBox: { gap: spacing.sm, marginBottom: spacing.sm, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.card },
  note: { fontSize: 12, lineHeight: 18, color: colors.textMuted },
  strongNote: { fontWeight: '700', color: colors.textSecondary },
  warning: { marginTop: 4, color: colors.warning },
  heading: { marginTop: spacing.lg, fontSize: 18, fontWeight: '600', color: colors.textPrimary },
  text: { fontSize: 14, color: colors.textPrimary },
  mutedText: { color: colors.textMuted },
  choices: { minHeight: 36, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 22, rowGap: 8 },
  choice: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 8 },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.card },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  check: { minHeight: 32, alignItems: 'center' },
  input: { minHeight: 40, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md,
    fontSize: fontSize.sm, color: colors.textPrimary, backgroundColor: colors.white },
  numberUnit: { width: 200, maxWidth: '100%', height: 40, flexDirection: 'row', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    backgroundColor: colors.white, overflow: 'hidden' },
  numberInput: { flex: 1, minWidth: 0, paddingHorizontal: spacing.md, fontSize: fontSize.sm, color: colors.textPrimary },
  unit: { minWidth: 44, alignItems: 'center', justifyContent: 'center', borderLeftWidth: 1, borderLeftColor: colors.border,
    backgroundColor: colors.background },
  unitText: { fontSize: fontSize.sm, color: colors.textSecondary },
  unitSelect: { height: 38, borderWidth: 0, borderRadius: 0, backgroundColor: 'transparent', paddingHorizontal: 8, gap: 4 },
  date: { width: 200, maxWidth: '100%' },
  times: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  time: { width: 120, height: 40, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    backgroundColor: colors.white },
  timeInput: { flex: 1, minWidth: 0, height: 38, paddingLeft: spacing.md, paddingVertical: 0, fontSize: fontSize.sm, color: colors.textPrimary },
  timeButton: { width: 36, height: 38, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  chip: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 6,
    paddingHorizontal: 8, paddingVertical: 4 },
  chipText: { flexShrink: 1, fontSize: 12, color: colors.textSecondary },
  chipCross: { fontSize: 12, color: colors.textMuted },
  footer: { gap: spacing.sm },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  save: { minWidth: 128 },
  ghost: { minHeight: 40, paddingHorizontal: spacing.md, justifyContent: 'center' },
  ghostText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  dangerText: { color: colors.danger },
  disabled: { opacity: 0.5 },
  error: { fontSize: 14, color: colors.danger },
  dialogText: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
});
