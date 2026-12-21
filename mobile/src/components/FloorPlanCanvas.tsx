import React, { useState } from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { View } from '@/components/themed';
import { colors, useThemeColor } from '@/theme';
import type { FloorPlanTable } from '@/types';
import { floorPlanBounds } from '@/utils/floorPlan';

export function FloorPlanCanvas({ placements, fit = false, fitHeight = 0, renderTable, style, editor = false, columns, fixedRows }: {
  placements: FloorPlanTable[];
  fit?: boolean;
  /** The height the fitted plan may take (the tables area), so the whole hall shows without scrolling. */
  fitHeight?: number;
  renderTable: (table: FloorPlanTable, style: ViewStyle, unit: number) => React.ReactNode;
  style?: ViewStyle;
  /** Hall editor (PWA .hall-editor-map): card surface, stronger grid, 10px table corners. */
  editor?: boolean;
  /** The register's plan (PWA FloorPlan): its own number of columns and a fixed number of rows. */
  columns?: number;
  fixedRows?: number;
}) {
  const [width, setWidth] = useState(0);
  // The waiter's phone: the area the plan may take, so the whole hall fits without scrolling (PWA fit='contain').
  const [areaWidth, setAreaWidth] = useState(0);
  const mapColor = useThemeColor();
  const bounds = floorPlanBounds(placements, fit, columns, fixedRows);
  const unit = width / bounds.columns;
  const grid = !fit && unit > 0 ? gridPath(bounds.columns, bounds.rows, unit) : '';

  const ratio = bounds.columns / bounds.rows;
  // Square cells as in the editor, as large as fits: by the width, or by the height when the hall is the taller one.
  // The frame's 1-point border on each side is taken off the room.
  const contained = fit && !editor && fitHeight > 2 && areaWidth > 0 ? { width: Math.min(areaWidth - 2, (fitHeight - 2.5) * ratio) } : null;
  const canvas = <View style={[styles.canvas, fit && !editor && styles.fitCanvas, editor && styles.editor, style,
    { aspectRatio: ratio }, contained]}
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
      borderRadius: table.shape === 'round' ? Math.min(table.width, table.height) * unit / 2 : 10,
    }, unit)) : null}
  </View>;
  // PWA .floor-plan-scroll[data-fit]: the bordered grey box fills the viewport (min-height 100%) around the canvas.
  return fit && !editor ? <View style={styles.fitFrame} onLayout={(event) => {
    const w = event.nativeEvent.layout.width;
    setAreaWidth((current) => current === w ? current : w);
  }}>{canvas}</View> : canvas;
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
  canvas: { width: '100%', alignSelf: 'center', backgroundColor: colors.background, borderRadius: 14, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  fitFrame: { flexGrow: 1, backgroundColor: colors.background, borderRadius: 14, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  fitCanvas: { borderWidth: 0, borderRadius: 0 },
  editor: { backgroundColor: colors.card, borderWidth: 0, borderRadius: 0, overflow: 'visible' },
});
