// Port of PWA features/admin/pages/marketing/PromotionEditor.tsx: the promotion card in the menu and warehouse style.
import React, { useState } from 'react';
import { Platform, StyleSheet } from 'react-native';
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
import { useOrdoStatus } from '@/services/api/ordo';
import { colors, fontSize, radius, spacing } from '@/theme';
import { parseIsoDate } from '@/utils/calendarDate';
import { WarehouseConfirmDialog } from '@/screens/admin/WarehouseUiKit';
import { WarehouseWorkspace } from '@/screens/admin/WarehouseWorkspace';
import { useChangePromotion } from './api';
import { DocumentField, EditorFooter, formStyles, GhostButton, Note, NumberUnit, Radios, Toggle } from './formParts';
import {
  accessLabels, chosenItems, effectiveAccess, fields, guestsSee, itemOptions, promotionError, template, toggleItem, typedTime, weekdays,
  type Access, type Catalog, type Promotion, type Rule,
} from './promotionRules';

/** A day of the week: a box of its own width, so that the days stand in one line as in the PWA. */
function DayCheck({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <FormCheckbox accessibilityLabel={label} checked={checked} onChange={onChange} disabled={disabled} style={styles.day}>
    <Text style={formStyles.text} translate>{label}</Text>
  </FormCheckbox>;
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
    <Text style={formStyles.note} translate>Сотрудник, который при оплате может применить эту скидку и закрыть чек с ней.</Text>
    <Text style={formStyles.note}>
      <Text style={styles.strongNote} translate>Кассир</Text>{' '}
      <Text translate>— владелец, администратор и сотрудник, у должности которого на вкладке «Касса» разрешено хотя бы одно: просматривать все заказы, печатать чеки, оформлять доставку или кассовые смены. Остальные —</Text>{' '}
      <Text style={styles.strongNote} translate>официанты</Text>.
    </Text>
    <Text style={formStyles.note} translate>Это не настройка «Кто принимает оплату» в «Настройках»: там выбирают, кто вообще закрывает счета, а здесь — кому разрешено закрыть счёт со скидкой.</Text>
  </>;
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
  const ordo = useOrdoStatus();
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
  return <WarehouseWorkspace form title={existing ? readOnly ? 'Условия акции' : 'Редактирование акции' : 'Добавление акции'} onClose={guarded.close}
    footer={<EditorFooter submitLabel={readOnly ? undefined : existing ? 'Сохранить' : 'Добавить'} pending={save.isPending} disabled={disabled}
      onSubmit={submit} onClose={guarded.close} closeLabel={readOnly ? 'Закрыть' : 'Отмена'} error={failure}>
      {existing && !readOnly ? <GhostButton title="Удалить" danger disabled={disabled} onPress={() => setRemove(true)} /> : null}
    </EditorFooter>}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={formStyles.page}><AnchoredSelectScope>
      <View style={formStyles.form}>
        <DocumentField label="Название">
          <TextInput accessibilityLabel="Название" style={formStyles.input} maxLength={100} value={rule.name} editable={!disabled}
            placeholder="Например, Счастливые часы" onChangeText={(name) => change({ name })} />
        </DocumentField>
        <DocumentField label="Скидка">
          <NumberUnit label="Размер скидки" value={rule.value} disabled={disabled} onChange={(value) => change({ value })}
            unit={<Select title="Скидка в процентах или в сомах" value={rule.type} disabled={disabled} style={styles.unitSelect}
              textStyle={formStyles.unitText} onChange={(type) => change({ type })}
              options={[{ value: 'percent' as const, label: '%', translate: false }, { value: 'fixed' as const, label: 'сом' }]} />} />
        </DocumentField>
        <DocumentField label="Округление">
          <Toggle label="Округлять до целых сом" checked={rule.roundTotal} disabled={disabled} onChange={(roundTotal) => change({ roundTotal })} />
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
          <View style={formStyles.choices}>
            <Toggle label="Акция включена" checked={rule.enabled} disabled={disabled} onChange={(enabled) => change({ enabled })} />
            {!rule.birthday ? <Toggle label="Применять автоматически" checked={rule.automatic} disabled={disabled}
              onChange={(automatic) => change({ automatic })} /> : null}
            {ordo.data?.connected ? <Toggle label="Показывать гостям в ordo +" checked={guestsSee(rule)} disabled={disabled}
              onChange={(guestVisible) => change({ guestVisible })} /> : null}
          </View>
          {rule.automatic ? <Note>При оплате выберется самая выгодная из доступных автоматических акций. Выбор можно изменить.</Note> : null}
        </DocumentField>

        <Text accessibilityRole="header" style={styles.heading} translate>Расписание</Text>
        <DocumentField label="Дата начала">
          <DateField accessibilityLabel={t('Дата начала')} value={rule.startDate} editable={!disabled} required containerStyle={formStyles.date}
            onChangeText={(day) => change({ startDate: day, endDate: rule.endDate === rule.startDate ? day || null : rule.endDate })} />
        </DocumentField>
        <DocumentField label="Дата окончания">
          <DateField accessibilityLabel={t('Дата окончания')} placeholder={t('Бессрочно')} value={rule.endDate ?? ''} editable={!disabled}
            minimumDate={startDate} containerStyle={formStyles.date} onChangeText={(day) => change({ endDate: day || null })} />
        </DocumentField>
        <DocumentField label="Дни недели">
          <View style={formStyles.choices}>{weekdays.map((label, index) => {
            const day = index + 1;
            const on = rule.weekdays.includes(day);
            return <DayCheck key={day} label={label} checked={on} disabled={disabled}
              onChange={() => change({ weekdays: on ? rule.weekdays.filter((value) => value !== day) : [...rule.weekdays, day].sort() })} />;
          })}</View>
        </DocumentField>
        <DocumentField label="Время по Бишкеку">
          <View style={styles.times}>
            <TimeField label="Время начала" value={rule.startTime} disabled={disabled} onChange={(startTime) => change({ startTime })} />
            <Text style={formStyles.text}>—</Text>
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
      <Text style={formStyles.dialogText}>{t('Акция «{name}» станет недоступна при оплате. Оплаченные чеки сохранятся.').replace('{name}', existing.name)}</Text>
    </WarehouseConfirmDialog> : null}
  </WarehouseWorkspace>;
}

const styles = StyleSheet.create({
  strongNote: { fontWeight: '700', color: colors.textSecondary },
  day: { width: 50, minHeight: 32, alignItems: 'center' },
  heading: { marginTop: spacing.lg, fontSize: 18, fontWeight: '600', color: colors.textPrimary },
  unitSelect: { height: 38, borderWidth: 0, borderRadius: 0, backgroundColor: 'transparent', paddingHorizontal: 8, gap: 4 },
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
});
