import React, { useState } from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { View } from '@/components/themed';
import { colors, useThemeColor } from '@/theme';
import type { FloorPlanTable } from '@/types';
import { floorPlanBounds } from '@/utils/floorPlan';

export function FloorPlanCanvas({ placements, fit = false, stretch, renderTable, style, editor = false }: {
  placements: FloorPlanTable[];
  fit?: boolean;
  /**
   * PWA fit='fill' (as Poster does): the frame of so many columns and rows stretched over the whole area, columns by
   * its width and rows by its height. A row keeps 11 points for a finger; only a hall taller than that scrolls.
   */
  stretch?: { columns: number; rows: number };
  renderTable: (table: FloorPlanTable, style: ViewStyle, unit: number) => React.ReactNode;
  style?: ViewStyle;
  /** Hall editor (PWA .hall-editor-map): card surface, stronger grid, 10px table corners. */
  editor?: boolean;
}) {
  const [width, setWidth] = useState(0);
  const [area, setArea] = useState({ width: 0, height: 0 });
  const mapColor = useThemeColor();
  const bounds = floorPlanBounds(placements, fit);
  const unit = width / bounds.columns;
  const grid = !fit && unit > 0 ? gridPath(bounds.columns, bounds.rows, unit) : '';

  if (stretch) {
    const height = Math.max(area.height - 0.5, stretch.rows * 11);
    const unitX = area.width / stretch.columns;
    const unitY = height / stretch.rows;
    return <View style={styles.stretchFrame} onLayout={(event) => {
      const { width: w, height: h } = event.nativeEvent.layout;
      setArea((current) => current.width === w && current.height === h ? current : { width: w, height: h });
    }}>
      {unitX > 0 && unitY > 0 ? <View style={{ width: area.width, height }}>
        {placements.map((table) => {
          const tableWidth = table.width * unitX;
          const tableHeight = table.height * unitY;
          return renderTable(table, {
            position: 'absolute', left: table.x * unitX, top: table.y * unitY, width: tableWidth, height: tableHeight,
            borderRadius: table.shape === 'round' ? Math.min(tableWidth, tableHeight) / 2 : 10,
          }, unitX);
        })}
      </View> : null}
    </View>;
  }

  const canvas = <View style={[styles.canvas, fit && !editor && styles.fitCanvas, editor && styles.editor, style,
    { aspectRatio: bounds.columns / bounds.rows }]}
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
  return fit && !editor ? <View style={styles.fitFrame}>{canvas}</View> : canvas;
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
  stretchFrame: { flexGrow: 1, backgroundColor: colors.background, borderRadius: 14, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  fitFrame: { flexGrow: 1, backgroundColor: colors.background, borderRadius: 14, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  fitCanvas: { borderWidth: 0, borderRadius: 0 },
  editor: { backgroundColor: colors.card, borderWidth: 0, borderRadius: 0, overflow: 'visible' },
});
