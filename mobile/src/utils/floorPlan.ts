import type { FloorPlanTable } from '@/types';

export const FLOOR_COLUMNS = 24;
export const FLOOR_MAX_ROWS = 600;
export const FLOOR_MIN_SIZE = 4;
/** The register's own plan: a landscape frame of fixed size, drawn apart from the phone's tall one (PWA FloorPlan). */
export const WIDE_COLUMNS = 48;
export const WIDE_ROWS = 27;
export const WIDE_MIN_SIZE = 3;

/** The grid a table moves in: the phone's tall plan or the register's landscape one. */
export type FloorFrame = { columns: number; maxRows: number; minSize: number };
export const PHONE_FRAME: FloorFrame = { columns: FLOOR_COLUMNS, maxRows: FLOOR_MAX_ROWS, minSize: FLOOR_MIN_SIZE };
export const WIDE_FRAME: FloorFrame = { columns: WIDE_COLUMNS, maxRows: WIDE_ROWS, minSize: WIDE_MIN_SIZE };

export function hasWidePlan(saved: readonly FloorPlanTable[] | null | undefined) {
  return !!saved?.some((table) => table.wide);
}

/**
 * The tables on the register's plan: x, y, width and height are those of the landscape frame. A table that was
 * never placed there stands where the stretched phone plan would show it, so drawing starts from what the
 * register showed before.
 */
export function wideFloorTables(placements: readonly FloorPlanTable[]): FloorPlanTable[] {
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

/** A move on the register's plan. The first one pins every table there, so later changes of the phone plan do not shift them. */
export function placeWideTable(tables: readonly FloorPlanTable[], tableId: string, patch: Partial<FloorPlanTable>): FloorPlanTable[] {
  return wideFloorTables(tables).map(({ x, y, width, height }, index) => {
    const wide = { x, y, width, height };
    const item = tables[index];
    return { ...item, wide: item.tableId === tableId ? { ...wide, ...patch } : wide };
  });
}

/** «Как на телефоне»: back to the phone plan stretched over the register. */
export function dropWidePlan(tables: readonly FloorPlanTable[]): FloorPlanTable[] {
  return tables.map(({ wide: _wide, ...item }) => item);
}

export function layoutFloorTables(tables: readonly { id: string }[], saved?: readonly FloorPlanTable[] | null) {
  const savedById = new Map(saved?.map((table) => [table.tableId, table]));
  const placements = tables.flatMap(({ id }) => {
    const placement = savedById.get(id);
    return placement ? [placement] : [];
  });
  const byId = new Map(placements.map((placement) => [placement.tableId, placement]));
  let slot = 0;
  for (const { id } of tables) {
    if (byId.has(id)) continue;
    for (; slot < FLOOR_MAX_ROWS / 6 * 4; slot++) {
      const x = 1 + (slot % 4) * 6;
      const y = 1 + Math.floor(slot / 4) * 6;
      if (placements.some((table) => x < table.x + table.width && x + FLOOR_MIN_SIZE > table.x
        && y < table.y + table.height && y + FLOOR_MIN_SIZE > table.y)) continue;
      const placement = { tableId: id, x, y, width: FLOOR_MIN_SIZE, height: FLOOR_MIN_SIZE, shape: 'rectangle' as const };
      placements.push(placement);
      byId.set(id, placement);
      break;
    }
  }
  return tables.flatMap(({ id }) => {
    const placement = byId.get(id);
    return placement ? [placement] : [];
  });
}

const clamp = (number: number, min: number, max: number) => Math.max(min, Math.min(number, max));

export function shiftFloorTable(table: FloorPlanTable, dx: number, dy: number, resize: boolean,
  { columns, maxRows, minSize }: FloorFrame = PHONE_FRAME): Partial<FloorPlanTable> {
  return resize
    ? { width: clamp(table.width + dx, minSize, columns - table.x),
        height: clamp(table.height + dy, minSize, maxRows - table.y) }
    : { x: clamp(table.x + dx, 0, columns - table.width),
        y: clamp(table.y + dy, 0, maxRows - table.height) };
}

/** Rows of the editor frame: the tables plus two spare rows, never fewer than minRows. */
export function floorPlanRows(placements: readonly FloorPlanTable[], minRows = 32) {
  return placements.reduce((max, table) => Math.max(max, table.y + table.height + 2), minRows);
}

/**
 * PWA HallFloorPlanEditor: the whole hall fits the visible area. The grid fills its height, and a plan taller
 * than the area is drawn smaller instead of scrolling.
 */
export function fitFloorMap(placements: readonly FloorPlanTable[], area: { width: number; height: number } | null, wide: boolean) {
  const columns = wide ? WIDE_COLUMNS : FLOOR_COLUMNS;
  const cell = area ? area.width / columns : 0;
  const rows = wide ? WIDE_ROWS
    : floorPlanRows(placements, cell ? Math.max(FLOOR_MIN_SIZE + 2, Math.floor(area!.height / cell)) : undefined);
  return { columns, rows, width: area && cell ? Math.min(area.width, (area.height * columns) / rows) : undefined };
}

/**
 * PWA FloorPlan bounds. Fit is the editor's grid scaled to the width (square cells, from the top, without the
 * editor's spare rows), so moving an edge table moves it on the waiter's phone instead of re-cropping the plan.
 */
export function floorPlanBounds(placements: FloorPlanTable[], fit: boolean, columns = FLOOR_COLUMNS, fixedRows?: number) {
  const rows = fixedRows ?? (fit
    ? placements.reduce((max, table) => Math.max(max, table.y + table.height + 1), 6)
    : floorPlanRows(placements));
  return { x: 0, y: 0, columns, rows };
}

/** The till's stretched plan: a table grows a little while it touches neither the edge nor its neighbours (PWA floorTableScale). */
export function floorTableScale(table: FloorPlanTable, tables: readonly FloorPlanTable[], bounds: { x: number; y: number; columns: number; rows: number }) {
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

export function tableLabel(table: { name?: string | null; number: number }, prefix = 'Стол') {
  return table.name?.trim() || `${prefix} ${table.number}`;
}
