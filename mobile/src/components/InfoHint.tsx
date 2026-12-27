import React from 'react';
import { StyleSheet } from 'react-native';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import { AnchoredDropdown } from './AnchoredDropdown';
import { View } from './themed';
import { Text } from './typography';

/** PWA components/InfoHint: a «?» that opens an explanation, instead of paragraphs under the fields of a form. */
export function InfoHint({ children, label = 'Подробнее' }: { children: React.ReactNode; label?: string }) {
  const t = useT();
  return <AnchoredDropdown label={t(label)} width={300} height={420} fit align="center" offset={0} buttonStyle={styles.button} popupStyle={styles.popup}
    trigger={() => <View style={styles.circle}><Text style={styles.mark}>?</Text></View>}>
    {() => children}
  </AnchoredDropdown>;
}

const styles = StyleSheet.create({
  // The circle is 18 px as in the PWA; the padding around it is for the finger and takes no room in the row.
  button: { margin: -8, padding: 8 },
  circle: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  mark: { color: colors.primary, fontSize: 11, lineHeight: 14, fontWeight: '600' },
  popup: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 },
});
