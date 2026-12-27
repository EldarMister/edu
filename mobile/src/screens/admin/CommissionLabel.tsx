import React from 'react';
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import { InfoHint } from '@/components/InfoHint';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';

type CommissionKey = 'personalPercent' | 'shiftPercent';

/** How the percents differ: whose sales they count. The rules are in backend/src/finance/payroll.ts. */
const HINTS: Record<CommissionKey, { rule: string; example: string; note: string }> = {
  personalPercent: {
    rule: 'Только с заказов, которые открыл сам сотрудник, даже если стол потом передали другому.',
    example: 'Сотрудник продал на 15 000 с, ставка 5% — получит 750 с.',
    note: 'Обычная схема для официантов: второй процент оставьте 0. Выдавать можно каждый день: «Финансы → Зарплата» начисляет только то, что заработано после прошлого раза.',
  },
  shiftPercent: {
    rule: 'Со всех заказов кафе, оплаченных за время смены сотрудника, кто бы их ни открыл.',
    example: 'Кафе продало на 50 000 с, ставка 2% — получит 1 000 с.',
    note: 'Между сотрудниками не делится: каждый получает свой процент целиком. Попадает в зарплату после закрытия смены. Если заполнен и личный процент, со своих заказов начислятся оба.',
  },
};

export function isCommission(key: string): key is CommissionKey {
  return key in HINTS;
}

/** The caption of a percent with the «?» of PWA CommissionField beside it. */
export function CommissionLabel({ kind, label, style }: { kind: CommissionKey; label: string; style: StyleProp<TextStyle> }) {
  const t = useT();
  const { rule, example, note } = HINTS[kind];
  return <View style={styles.row}>
    <Text style={[style, styles.label]} translate>{label}</Text>
    <InfoHint label={`${t(label)}: ${t('подробнее')}`}>
      <Text style={styles.text} translate>{rule}</Text>
      <Text style={[styles.text, styles.next]}><Text style={styles.bold} translate>Пример.</Text> {t(example)}</Text>
      <Text style={[styles.text, styles.next]} translate>{note}</Text>
      <Text style={[styles.text, styles.next, styles.muted]} translate>Возвраты, доставка и обслуживание не входят.</Text>
    </InfoHint>
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { flexShrink: 1 },
  text: { fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  next: { marginTop: 8 },
  bold: { fontWeight: '600' },
  muted: { color: colors.textMuted },
});
