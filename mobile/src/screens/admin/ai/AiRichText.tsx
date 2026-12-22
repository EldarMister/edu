// Port of PWA features/admin/pages/ai/AiRichText.tsx: an answer as paragraphs, headings, lists, tables and code.
import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { colors } from '@/theme';
import { aiRichText, aiTableWidths, type AiListItem, type AiTextPart } from '@/utils/eduAi';
import { AiTable } from './aiUi';

const plain = (parts: AiTextPart[]) => parts.map((part) => part.text).join('');

/** Bold and code inside a line; thin spaces stand for the padding of the code chip. */
function Inline({ parts }: { parts: AiTextPart[] }) {
  return <>{parts.map((part, index) => part.mark === 'bold' ? <Text key={index} style={styles.bold}>{part.text}</Text>
    : part.mark === 'code' ? <Text key={index} style={styles.code}>{`\u2009${part.text}\u2009`}</Text> : part.text)}</>;
}

function List({ items, start }: { items: AiListItem[]; start?: number }) {
  return <View style={styles.list}>
    {items.map((item, index) => <View key={index} style={styles.item}>
      <Marker text={start == null ? '•' : `${start + index}.`} />
      <View style={styles.itemBody}>
        <Text style={styles.text}><Inline parts={item.parts} /></Text>
        {item.nested.length > 0 ? <View style={[styles.list, styles.nested]}>
          {item.nested.map((parts, place) => <View key={place} style={styles.item}>
            <Marker text="•" />
            <Text style={[styles.text, styles.itemBody]}><Inline parts={parts} /></Text>
          </View>)}
        </View> : null}
      </View>
    </View>)}
  </View>;
}

/** The marker stands outside the text, to the right in the 22px indent; a long number reaches out to the left. */
function Marker({ text }: { text: string }) {
  return <View style={styles.markerBox}><Text style={[styles.text, styles.marker, text === '•' && styles.bullet]} numberOfLines={1}>{text}</Text></View>;
}

/** The answer of the assistant. Markup of an answer is never executed and its addresses are never opened. */
export const AiRichText = React.memo(function AiRichText({ text }: { text: string }) {
  const blocks = React.useMemo(() => aiRichText(text), [text]);
  return <View style={styles.rich}>
    {blocks.map((block, key) => {
      if (block.type === 'p') return <Text key={key} style={styles.text}><Inline parts={block.parts} /></Text>;
      if (block.type === 'heading') return <Text key={key} style={styles.heading} accessibilityRole="header"><Inline parts={block.parts} /></Text>;
      if (block.type === 'quote') return <View key={key} style={styles.quote}><Text style={[styles.text, styles.quoteText]}><Inline parts={block.parts} /></Text></View>;
      if (block.type === 'rule') return <View key={key} style={styles.rule} />;
      if (block.type === 'code') return <ScrollView key={key} horizontal showsHorizontalScrollIndicator={false} bounces={false} nestedScrollEnabled
        style={styles.pre} contentContainerStyle={styles.preContent}><Text style={styles.preText}>{block.text}</Text></ScrollView>;
      if (block.type === 'list') return <List key={key} items={block.items} start={block.start} />;
      if (block.type !== 'table') return null;
      const widths = aiTableWidths(block.head.map(plain), block.rows.map((row) => row.map(plain)), block.numeric);
      const anyText = block.numeric.some((numeric) => !numeric);
      return <AiTable key={key}
        columns={block.head.map((head, column) => ({ key: String(column), label: plain(head), width: widths[column], numeric: block.numeric[column],
          grow: anyText ? !block.numeric[column] : true }))}
        rows={block.rows.map((row, index) => ({ key: String(index), cells: Object.fromEntries(row.map((parts, column) => [String(column),
          <Text key={column} style={[styles.cell, block.numeric[column] && styles.cellNumber]} numberOfLines={block.numeric[column] ? 1 : undefined}><Inline parts={parts} /></Text>])) }))} />;
    })}
  </View>;
});

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

const styles = StyleSheet.create({
  rich: { gap: 10 },
  text: { fontSize: 16, lineHeight: 26, color: colors.textPrimary },
  bold: { fontWeight: '600' },
  code: { fontFamily: MONO, fontSize: 14.4, lineHeight: 26, backgroundColor: 'rgba(15, 23, 42, 0.08)' },
  heading: { marginTop: 6, fontSize: 17, lineHeight: 24, fontWeight: '600', color: colors.textPrimary },
  quote: { paddingLeft: 12, borderLeftWidth: 3, borderLeftColor: colors.border },
  quoteText: { color: colors.textSecondary },
  rule: { borderTopWidth: 1, borderTopColor: colors.border },
  pre: { flexGrow: 0, borderRadius: 12, backgroundColor: 'rgba(15, 23, 42, 0.06)' },
  preContent: { paddingHorizontal: 14, paddingVertical: 12 },
  preText: { fontFamily: MONO, fontSize: 13, lineHeight: 20, color: colors.textPrimary },
  list: { gap: 5 },
  nested: { marginTop: 5 },
  item: { flexDirection: 'row' },
  itemBody: { flex: 1, minWidth: 0 },
  markerBox: { width: 22, height: 26 },
  marker: { position: 'absolute', right: 6, width: 60, textAlign: 'right', color: colors.textMuted },
  bullet: { right: 8 },
  cell: { fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  cellNumber: { textAlign: 'right', fontVariant: ['tabular-nums'] },
});
