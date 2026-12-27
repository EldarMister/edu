import React from 'react';
import { useWindowDimensions } from 'react-native';
import { useT } from '@/lib/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BottomSheet } from '@/components/BottomSheet';
import { useGuardedEditorClose } from '@/components/useGuardedEditorClose';
import { DateField } from '@/components/DateField';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FormCheckbox } from '@/components/FormCheckbox';
import { Button, Field, Loading } from '@/components/ui';
import { financeDay, parseMoney } from '@/features/finance/format';
import { api, apiError } from '@/lib/api';
import type { PositionSalary } from '@/services/api/positions';
import { colors, fontSize, spacing } from '@/theme';
import { CommissionLabel, isCommission } from './CommissionLabel';
import { DocumentField } from './DocumentField';

interface Rate { effectiveDay: string; usePosition: boolean; salary: PositionSalary }
interface Settings { current: Rate | null; scheduled: Rate[]; positionSalary: PositionSalary }
const labels: Record<keyof PositionSalary, string> = {
  hourly: 'За час, с', perShift: 'За смену, с', monthly: 'За месяц, с',
  personalPercent: 'Процент от личных продаж', shiftPercent: 'Процент от продаж за смену',
};
const fields = Object.keys(labels) as (keyof PositionSalary)[];
const inputs = (salary: PositionSalary) => Object.fromEntries(fields.map((key) => [key, String(salary[key])])) as Record<keyof PositionSalary, string>;
const showDay = (day: string) => day.split('-').reverse().join('.');

export function EmployeeSalarySheet({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const url = "/admin/staff/" + encodeURIComponent(id) + "/salary";
  const title = "Ставки зарплаты · " + name;
  const query = useQuery({ queryKey: ['admin', 'staff', 'salary', id], queryFn: async () => (await api.get<Settings>(url)).data });
  if (query.data) return <Rates title={title} url={url} settings={query.data} onClose={onClose} />;
  return <BottomSheet modal={448} visible title={title} onClose={onClose}>
    {query.isPending ? <Loading /> : <View style={{ gap: spacing.sm }}>
      <Text accessibilityRole="alert">{apiError(query.error)}</Text>
      <Button title="Повторить" variant="secondary" onPress={() => void query.refetch()} />
    </View>}
  </BottomSheet>;
}

function Rates({ title, url, settings, onClose }: { title: string; url: string; settings: Settings; onClose: () => void }) {
  const qc = useQueryClient();
  const t = useT();
  const wide = useWindowDimensions().width >= 640;
  const tomorrow = financeDay(new Date(Date.now() + 86_400_000));
  // По умолчанию ставка начинается завтра, но выбрать можно и сегодня.
  const today = financeDay(new Date());
  const [year, month, day] = today.split('-').map(Number);
  const scheduled = settings.scheduled.at(-1);
  const selected = scheduled ?? settings.current;
  const [usePosition, setUsePosition] = React.useState(selected?.usePosition ?? true);
  const [effectiveDay, setEffectiveDay] = React.useState(scheduled?.effectiveDay ?? tomorrow);
  const [dayValid, setDayValid] = React.useState(true);
  const [amounts, setAmounts] = React.useState(() => inputs(selected && !selected.usePosition ? selected.salary : settings.positionSalary));
  const save = useMutation({
    mutationFn: (rate: Rate) => api.patch(url, rate),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ['admin', 'staff', 'salary'] }),
        qc.invalidateQueries({ queryKey: ['admin', 'finance'] })]);
    },
  });
  const salary = Object.fromEntries(fields.map((key) => [key, amounts[key].trim() ? parseMoney(amounts[key]) : 0])) as Record<keyof PositionSalary, number | null>;
  const valid = dayValid && effectiveDay >= today && (usePosition || fields.every((key) =>
    salary[key] !== null && salary[key]! >= 0 && salary[key]! <= (key.endsWith('Percent') ? 100 : 9_999_999_999.99)));
  const snapshot = JSON.stringify([usePosition, effectiveDay, dayValid, amounts]);
  const [baseline] = React.useState(snapshot);
  const submitting = React.useRef(false);
  const guarded = useGuardedEditorClose(snapshot !== baseline, onClose);
  const close = () => { if (!submitting.current) guarded.close(); };

  async function submit(closeAfter = true): Promise<boolean> {
    if (!valid || submitting.current) return false;
    submitting.current = true;
    try {
      await save.mutateAsync({ effectiveDay, usePosition, salary: usePosition ? settings.positionSalary : salary as PositionSalary });
      guarded.markSaved();
      if (closeAfter) onClose();
      return true;
    } catch {
      return false;
    } finally {
      submitting.current = false;
    }
  }
  return <BottomSheet modal={672} visible title={title} onClose={close} dismissible={!save.isPending}
    footer={<View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm }}>
      <Button title="Отмена" variant="secondary" size="md" onPress={close} disabled={save.isPending} />
      <Button title="Сохранить" size="md" disabled={!valid} loading={save.isPending}
        onPress={() => void submit()} />
    </View>}>
    <View style={{ gap: spacing.md }}>
      <Text style={{ color: colors.textSecondary }} translate>
        {settings.current?.usePosition === false ? 'Сейчас действуют личные ставки.' : 'Сейчас действуют ставки должности.'}
      </Text>
      {settings.scheduled.length > 0 ? <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm }}>
        <Text style={{ color: colors.textMuted }} translate>Запланировано</Text>
        {settings.scheduled.map((rate) => <Button key={rate.effectiveDay} size="md" variant="secondary" disabled={save.isPending}
          title={showDay(rate.effectiveDay) + ' · ' + t(rate.usePosition ? 'должность' : 'личные')} onPress={() => {
            setEffectiveDay(rate.effectiveDay);
            setUsePosition(rate.usePosition);
            setAmounts(inputs(rate.usePosition ? settings.positionSalary : rate.salary));
          }} />)}
      </View> : null}
      <FormCheckbox checked={!usePosition} disabled={save.isPending} accessibilityLabel="Использовать личные ставки"
        onChange={(value) => setUsePosition(!value)}>
        <Text translate>Использовать личные ставки</Text>
      </FormCheckbox>
      {!usePosition ? <>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {fields.map((key) => <View key={key} style={{ width: wide ? '48%' : '100%', gap: 6 }}>
            {isCommission(key) ? <CommissionLabel kind={key} label={labels[key]}
              style={{ fontSize: fontSize.sm, color: colors.textSecondary, fontWeight: '500' }} /> : null}
            <Field label={isCommission(key) ? undefined : labels[key]} accessibilityLabel={labels[key]} keyboardType="decimal-pad"
              editable={!save.isPending} value={amounts[key]} onChangeText={(value) => setAmounts((last) => ({ ...last, [key]: value }))} />
          </View>)}
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 12 }} translate>Личные ставки заменяют ставки должности. Пустая ставка считается нулевой.</Text>
      </> : null}
      <DocumentField label="Начало действия">
        <DateField accessibilityLabel={t('Начало действия')} value={effectiveDay} onChangeText={setEffectiveDay} editable={!save.isPending}
          minimumDate={new Date(year, month - 1, day)} onValidityChange={setDayValid} />
      </DocumentField>
      {!valid ? <Text accessibilityRole="alert" style={{ color: colors.danger }} translate>Проверьте дату, суммы и проценты от 0 до 100.</Text> : null}
      {save.error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{apiError(save.error)}</Text>}
    </View>
  </BottomSheet>;
}
