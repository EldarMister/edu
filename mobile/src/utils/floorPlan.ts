import type { FloorPlanTable } from '@/types';

export const FLOOR_COLUMNS = 24;
export const FLOOR_MAX_ROWS = 600;
export const FLOOR_MIN_SIZE = 4;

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

export function shiftFloorTable(table: FloorPlanTable, dx: number, dy: number, resize: boolean): Partial<FloorPlanTable> {
  return resize
    ? { width: clamp(table.width + dx, FLOOR_MIN_SIZE, FLOOR_COLUMNS - table.x),
        height: clamp(table.height + dy, FLOOR_MIN_SIZE, FLOOR_MAX_ROWS - table.y) }
    : { x: clamp(table.x + dx, 0, FLOOR_COLUMNS - table.width),
        y: clamp(table.y + dy, 0, FLOOR_MAX_ROWS - table.height) };
}

/**
 * PWA FloorPlan bounds. Fit is the editor's grid scaled to the width (square cells, from the top, without the
 * editor's spare rows), so moving an edge table moves it on the waiter's phone instead of re-cropping the plan.
 */
export function floorPlanBounds(placements: FloorPlanTable[], fit: boolean) {
  const rows = fit
    ? placements.reduce((max, table) => Math.max(max, table.y + table.height + 1), 6)
    : placements.reduce((max, table) => Math.max(max, table.y + table.height + 2), 32);
  return { x: 0, y: 0, columns: FLOOR_COLUMNS, rows };
}

/** The register's own plan: a landscape frame of fixed size (PWA FloorPlan.tsx). */
export const WIDE_COLUMNS = 48;
export const WIDE_ROWS = 27;
export const WIDE_MIN_SIZE = 3;

export function hasWidePlan(saved: readonly FloorPlanTable[] | null | undefined) {
  return !!saved?.some((table) => table.wide);
}

/** The tables on the register's plan; a table never placed there stands where the stretched phone plan shows it. */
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

export function tableLabel(table: { name?: string | null; number: number }, prefix = 'Стол') {
  return table.name?.trim() || `${prefix} ${table.number}`;
}
