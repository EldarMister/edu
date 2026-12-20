import type { CSSProperties, ReactNode, Ref } from 'react';
import type { FloorPlanTable } from '@/types';
import './floor-plan.css';

export const FLOOR_COLUMNS = 24;
export const FLOOR_MAX_ROWS = 600;
export const FLOOR_MIN_SIZE = 4;
/** The register's own plan: a landscape frame of fixed size, drawn apart from the phone's tall one. */
export const WIDE_COLUMNS = 48;
export const WIDE_ROWS = 27;
export const WIDE_MIN_SIZE = 3;

export function hasWidePlan(saved: FloorPlanTable[] | null | undefined) {
  return !!saved?.some((table) => table.wide);
}

/**
 * The tables on the register's plan: x, y, width and height are those of the landscape frame. A table that was
 * never placed there stands where the stretched phone plan would show it, so drawing starts from what the
 * register showed before.
 */
export function wideFloorTables(placements: FloorPlanTable[]): FloorPlanTable[] {
  const phoneRows = placements.reduce((max, table) => Math.max(max, table.y + table.height + 1), 6);
  const columnScale = WIDE_COLUMNS / FLOOR_COLUMNS;
  const rowScale = WIDE_ROWS / phoneRows;
  return placements.map((table) => {
    if (table.wide) return { ...table, ...table.wide };
    const width = Math.min(WIDE_COLUMNS, Math.max(WIDE_MIN_SIZE, Math.round(table.width * columnScale)));
    const height = Math.min(WIDE_ROWS, Math.max(WIDE_MIN_SIZE, Math.round(table.height * rowScale)));
    return { ...table, width, height,
      x: Math.min(WIDE_COLUMNS - width, Math.round(table.x * columnScale)),
      y: Math.min(WIDE_ROWS - height, Math.round(table.y * rowScale)) };
  });
}

type FloorBounds = { x: number; y: number; columns: number; rows: number };
type FloorTableStyle = CSSProperties & { '--floor-plan-table-scale'?: number; '--floor-plan-table-share'?: number };
type FloorFrameStyle = CSSProperties & { '--floor-plan-rows'?: number; '--floor-plan-ratio'?: number };

export function layoutFloorTables(tables: { id: string }[], saved: FloorPlanTable[] | null | undefined) {
  const savedByTable = new Map(saved?.map((table) => [table.tableId, table]));
  const placements = new Map<string, FloorPlanTable>();
  for (const { id } of tables) {
    const table = savedByTable.get(id);
    if (table) placements.set(id, table);
  }
  let slot = 0;
  for (const { id } of tables) {
    if (placements.has(id)) continue;
    let x: number;
    let y: number;
    do {
      x = 1 + (slot % 4) * 6;
      y = 1 + Math.floor(slot / 4) * 6;
      slot++;
    } while ([...placements.values()].some((table) =>
      x < table.x + table.width && x + FLOOR_MIN_SIZE > table.x &&
      y < table.y + table.height && y + FLOOR_MIN_SIZE > table.y));
    placements.set(id, { tableId: id, x, y, width: FLOOR_MIN_SIZE, height: FLOOR_MIN_SIZE, shape: 'rectangle' });
  }
  return tables.map(({ id }) => placements.get(id)!);
}

function floorTableScale(table: FloorPlanTable, tables: FloorPlanTable[], bounds: FloorBounds) {
  const centerX = table.x + table.width / 2;
  const centerY = table.y + table.height / 2;
  const horizontalRoom = Math.min(centerX - bounds.x, bounds.x + bounds.columns - centerX);
  const verticalRoom = Math.min(centerY - bounds.y, bounds.y + bounds.rows - centerY);
  let scale = Math.min(1.16, 2 * horizontalRoom / table.width, 2 * verticalRoom / table.height);

  for (const other of tables) {
    if (other === table) continue;
    const horizontalScale = 2 * Math.abs(centerX - other.x - other.width / 2) / (table.width + other.width);
    const verticalScale = 2 * Math.abs(centerY - other.y - other.height / 2) / (table.height + other.height);
    // At least one axis must still separate the two tables after scaling.
    scale = Math.min(scale, Math.max(horizontalScale, verticalScale));
    if (scale <= 1) return 1;
  }
  return Math.max(1, scale);
}

function floorTableStyle(table: FloorPlanTable, { x, y, columns, rows }: FloorBounds, square: boolean): FloorTableStyle {
  // Square cells are sized from the width, so the plan is the editor's grid scaled down, never stretched.
  const cells = (count: number) => square ? `${100 * count / columns}cqw` : `${100 * count / rows}%`;
  return {
    left: `${100 * (table.x - x) / columns}%`,
    top: cells(table.y - y),
    width: `${100 * table.width / columns}%`,
    height: cells(table.height),
  };
}

/** Rows of the editor frame: the tables plus two spare rows, never fewer than minRows. */
export function floorPlanRows(placements: FloorPlanTable[], minRows = 32) {
  return placements.reduce((max, table) => Math.max(max, table.y + table.height + 2), minRows);
}

export function FloorPlan({ placements, renderTable, canvasRef, editing, fit = false, minRows, columns = FLOOR_COLUMNS, fixedRows }: {
  placements: FloorPlanTable[];
  renderTable: (table: FloorPlanTable, style: CSSProperties) => ReactNode;
  canvasRef?: Ref<HTMLDivElement>;
  editing?: boolean;
  /**
   * true: the plan takes the width it is given and grows down, as on a waiter's phone.
   * 'fill': the same frame stretched over the whole area it is given, columns by its width and rows by its height
   * (the register). A hall drawn tall for a phone then covers a wide screen instead of standing as a strip in it.
   * 'contain': the plan as drawn, square cells and all, made as large as fits the area without scrolling (a phone).
   */
  fit?: boolean | 'fill' | 'contain';
  /** Editor only: rows the frame shows at least, so the grid fills the visible area. */
  minRows?: number;
  /** The register's plan: its own number of columns and a fixed number of rows. */
  columns?: number;
  fixedRows?: number;
}) {
  // Fit uses the editor's own frame too (full width, from the top), only without the editor's spare rows,
  // so every move in the editor shows up exactly. Cropping to the tables' bounding box made an edge table look
  // frozen: moving it outward only grew the box and shifted the other tables instead.
  const rows = fixedRows ?? (fit
    ? placements.reduce((max, table) => Math.max(max, table.y + table.height + 1), 6)
    : floorPlanRows(placements, minRows));
  const bounds = { x: 0, y: 0, columns, rows };
  const fill = fit === 'fill';
  const frame: FloorFrameStyle | undefined = fill ? { '--floor-plan-rows': rows }
    : fit === 'contain' ? { '--floor-plan-ratio': columns / rows } : undefined;
  return <div className="floor-plan-scroll" data-fit={fit || undefined} style={frame}>
    <div ref={canvasRef} className="floor-plan-canvas" data-editing={editing || undefined}
      style={{ aspectRatio: fill ? undefined : `${columns} / ${rows}`, backgroundSize: `${100 / columns}% ${100 / rows}%` }}>
      {placements.map((table) => {
        const style = floorTableStyle(table, bounds, !!fit && !fill);
        if (fill) style['--floor-plan-table-share'] = table.height / rows;
        if (fit) style['--floor-plan-table-scale'] = floorTableScale(table, placements, bounds);
        return renderTable(table, style);
      })}
    </div>
  </div>;
}
