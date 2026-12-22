import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { View } from '@/components/themed';
import { usePos } from '@/theme/pos';
import { IconBackspace, IconShift } from './PosIcons';
import { Tile } from './PosParts';

const LAYOUTS = {
  ru: ['йцукенгшщзхъ', 'фывапролджэ', 'ячсмитьбю'],
  en: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
  digits: ['1234567890', '-/:;()№%&', '.,?!\'"'],
  symbols: ['[]{}#^*+=', '_\\|~<>$@', '.,?!\'"'],
} as const;
type Layout = keyof typeof LAYOUTS;

/** PWA PosKeyboard: the till's own keyboard, Russian by default; PosField keeps the system one closed. */
export function PosKeyboard({ onKey, onBackspace, initial = 'ru' }: {
  onKey: (text: string) => void;
  onBackspace: () => void;
  initial?: Layout;
}) {
  const c = usePos();
  // clamp(48px, 8.5vh, 76px).
  const minHeight = Math.min(76, Math.max(48, useWindowDimensions().height * 0.085));
  const [layout, setLayout] = React.useState<Layout>(initial);
  const [letters, setLetters] = React.useState<'ru' | 'en'>(initial === 'en' ? 'en' : 'ru');
  // One tap: the next letter is a capital. A second tap locks capitals until the key is tapped again.
  const [shift, setShift] = React.useState<'off' | 'once' | 'lock'>('off');
  const rows = LAYOUTS[layout];
  const alphabetic = layout === 'ru' || layout === 'en';
  const shown = (key: string) => alphabetic && shift !== 'off' ? key.toUpperCase() : key;
  const type = (key: string) => {
    onKey(shown(key));
    if (shift === 'once') setShift('off');
  };
  const common = { minHeight, translate: false, lines: 1, textStyle: styles.text } as const;
  const key = (value: string) => <Tile key={value} {...common} style={styles.key} onPress={() => type(value)}>{shown(value)}</Tile>;
  const switchLetters = () => {
    const next = alphabetic ? (letters === 'ru' ? 'en' : 'ru') : letters;
    setLetters(next);
    setLayout(next);
  };

  return (
    <View style={styles.keyboard} accessibilityLabel="Экранная клавиатура">
      <View style={styles.row}>{[...rows[0]].map(key)}</View>
      <View style={[styles.row, styles.inset]}>{[...rows[1]].map(key)}</View>
      <View style={styles.row}>
        <Tile {...common} style={[styles.wide, shift === 'lock' && { borderBottomWidth: 5, borderBottomColor: c.ink }]}
          kind={shift !== 'off' ? 'accent' : 'plain'} pressed={shift !== 'off'} disabled={!alphabetic}
          label={shift === 'lock' ? 'Заглавные буквы закреплены' : 'Верхний регистр'}
          onPress={() => setShift(shift === 'off' ? 'once' : shift === 'once' ? 'lock' : 'off')}>{(ink) => <IconShift color={ink} />}</Tile>
        {[...rows[2]].map(key)}
        <Tile {...common} style={styles.wide} label="Стереть символ" onPress={onBackspace}>{(ink) => <IconBackspace size={24} color={ink} />}</Tile>
      </View>
      <View style={styles.row}>
        <Tile {...common} style={styles.wide} onPress={() => setLayout(layout === 'digits' ? letters : 'digits')}>{layout === 'digits' ? 'АБВ' : '123'}</Tile>
        <Tile {...common} style={styles.key} onPress={switchLetters}>{alphabetic ? (letters === 'ru' ? 'EN' : 'RU') : letters.toUpperCase()}</Tile>
        <Tile {...common} style={styles.key} onPress={() => setLayout(layout === 'symbols' ? letters : 'symbols')}>#@!</Tile>
        <Tile {...common} style={styles.space} onPress={() => type(' ')}>Пробел</Tile>
        <Tile {...common} style={styles.key} onPress={() => type(',')}>,</Tile>
        <Tile {...common} style={styles.key} onPress={() => type('.')}>.</Tile>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  keyboard: { flexShrink: 0, gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  inset: { paddingHorizontal: '4%' },
  key: { flex: 1, minWidth: 0, paddingHorizontal: 0 },
  wide: { flex: 1.6, minWidth: 0, paddingHorizontal: 0 },
  space: { flex: 7, minWidth: 0, paddingHorizontal: 0 },
  text: { fontSize: 22, lineHeight: 28 },
});
