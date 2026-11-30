import React, { useState } from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { View } from '@/components/themed';
import { colors, useThemeColor } from '@/theme';
import type { FloorPlanTable } from '@/types';
import { floorPlanBounds } from '@/utils/floorPlan';

export function FloorPlanCanvas({ placements, fit = false, renderTable, style, editor = false }: {
  placements: FloorPlanTable[];
  fit?: boolean;
  renderTable: (table: FloorPlanTable, style: ViewStyle, unit: number) => React.ReactNode;
  style?: ViewStyle;
  /** Hall editor (PWA .hall-editor-map): card surface, stronger grid, 10px table corners. */
  editor?: boolean;
}) {
  const [width, setWidth] = useState(0);
  const mapColor = useThemeColor();
  const bounds = floorPlanBounds(placements, fit);
  const unit = width / bounds.columns;
  const grid = !fit && unit > 0 ? gridPath(bounds.columns, bounds.rows, unit) : '';

  return <View style={[styles.canvas, editor && styles.editor, style, { aspectRatio: bounds.columns / bounds.rows }]}
    onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
    {grid ? <Svg pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Path d={grid} stroke={mapColor(colors.border)} strokeOpacity={editor ? 0.8 : 0.42} strokeWidth={1} />
    </Svg> : null}
    {unit > 0 ? placements.map((table) => renderTable(table, {
      position: 'absolute',
      left: (table.x - bounds.x) * unit,
      top: (table.y - bounds.y) * unit,
      width: table.width * unit,
      height: table.height * unit,
      borderRadius: table.shape === 'round' ? Math.min(table.width, table.height) * unit / 2 : editor ? 10 : 8,
    }, unit)) : null}
  </View>;
}

function gridPath(columns: number, rows: number, unit: number) {
  const width = columns * unit;
  const height = rows * unit;
  let d = '';
  for (let column = 0; column < columns; column += 1) d += `M${column * unit + 0.5} 0V${height}`;
  for (let row = 0; row < rows; row += 1) d += `M0 ${row * unit + 0.5}H${width}`;
  return d;
}

const styles = StyleSheet.create({
  canvas: { width: '100%', alignSelf: 'center', backgroundColor: colors.background, borderRadius: 12, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  editor: { backgroundColor: colors.card, borderWidth: 0, borderRadius: 0, overflow: 'visible' },
});
