import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { SlidingTabs } from '@/components/SlidingTabs';
import { SwipeSwitch } from '@/components/SwipeSwitch';
import { swipeTarget } from '@/lib/swipe';
import type { Hall, TableStatus } from '@/types';
import { TABLE_STATUS, TABLE_TONE, isForeignTable, waiterTableStatus } from '@/lib/status';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { tableLabel } from '@/lib/format';
import { FloorPlan, hasWidePlan, layoutFloorTables, wideFloorTables, WIDE_COLUMNS, WIDE_ROWS } from '@/components/FloorPlan';

const LEGEND: TableStatus[] = ['free', 'occupied', 'accepted', 'ready', 'waiting_payment'];
const TABLE_GAP = 12;

/** Keep the hall's column count stable when the viewport changes. */
function tableGridLayout(count: number, width: number, height: number) {
  const gap = TABLE_GAP;
  const columns = Math.min(Math.max(1, count), count <= 6 || count === 8 ? 2 : 3);
  const rowsToFit = Math.max(1, Math.ceil(Math.min(count, 9) / columns));
  const maxSide = count <= 2 ? 420 : 240;
  const sideAtWidth = Math.max(0, Math.floor((width - gap * (columns - 1)) / columns));
  const sideAtHeight = Math.floor((height - gap * (rowsToFit - 1)) / rowsToFit);
  const side = Math.min(maxSide, sideAtWidth, Math.max(64, sideAtHeight));
  return { columns, side };
}

export function TablesGrid({
  halls,
  selectedTableId,
  onSelect,
  useMap = false,
  trailingAction,
  hallId: controlledHallId,
  onHallChange,
  fitScreen = false,
}: {
  halls: Hall[];
  selectedTableId: string | null;
  onSelect: (tableId: string) => void;
  useMap?: boolean;
  trailingAction?: ReactNode;
  /** Optional controlled hall (used by the floor editor's phone preview). */
  hallId?: string;
  onHallChange?: (hallId: string) => void;
  /** The tables screen: the whole map fits the area it is given. A dialog has no height of its own, so it scrolls. */
  fitScreen?: boolean;
}) {
  const t = useT();
  const viewerId = useTableViewer();
  const [ownHallId, setOwnHallId] = useState(() => halls.find((hall) =>
    hall.tables.some(({ id }) => id === selectedTableId))?.id ?? halls[0]?.id ?? '');
  const hallId = controlledHallId ?? ownHallId;
  const setHallId = (id: string) => {
    onHallChange?.(id);
    if (controlledHallId === undefined) setOwnHallId(id);
  };
  const hall = halls.find((h) => h.id === hallId) ?? halls[0];
  // A long swipe across the tables switches the hall: left to right goes to the next one (as in the app).
  const swipeHall = (direction: 1 | -1) => {
    const next = swipeTarget(halls.map((h) => h.id), hall?.id, direction);
    if (next) setHallId(next);
  };
  const showMap = hall?.useFloorPlan ?? useMap;
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    function measure(width: number, height: number) {
      setViewport((current) => current.width === width && current.height === height ? current : { width, height });
    }
    measure(element.clientWidth, element.clientHeight);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      measure(Math.floor(entry.contentRect.width), Math.floor(entry.contentRect.height));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const { columns, side } = tableGridLayout(hall?.tables.length ?? 0, viewport.width || 340, viewport.height || 420);
  const tableFontSize = Math.max(18, Math.min(54, Math.round(side / 5)));
  const dotClass = side >= 150 ? 'right-4 top-4 h-4 w-4' : 'right-2 top-2 h-2.5 w-2.5';

  return (
    <div className="flex h-full flex-col">
      {/* Вкладки залов */}
      {/* The selected hall slides and can be dragged, like the order and radio channel tabs. A single hall needs no choice. */}
      {(halls.length > 1 || trailingAction) && <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto">
        {halls.length > 1 && <SlidingTabs
          label={t('Залы')}
          items={halls.map((h) => ({ key: h.id, label: h.name }))}
          value={hall?.id ?? null}
          onChange={setHallId}
          pressed
          draggable
          className="flex w-max gap-2"
          pillClassName="rounded-lg bg-primary"
          itemClassName={(active) => `shrink-0 rounded-lg border px-3.5 py-2 text-sm font-medium motion-safe:transition-colors ${
            active ? 'border-transparent text-white' : 'border-border text-text-secondary hover:bg-background'}`}
        />}
        {trailingAction}
      </div>}

      <SwipeSwitch onSwipe={swipeHall} enabled={halls.length > 1} className="flex min-h-0 flex-1 flex-col">
      <div ref={viewportRef} className={`no-scrollbar min-h-0 flex-1 overflow-y-auto${showMap && fitScreen ? ' flex flex-col' : ''}`}>
        {showMap && hall ? <WaiterFloorPlan hall={hall} selectedTableId={selectedTableId} onSelect={onSelect} viewerId={viewerId} fitScreen={fitScreen} /> : <div
          className="grid items-start justify-center"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, ${side}px))`, gap: TABLE_GAP, fontSize: tableFontSize }}
        >
          {hall?.tables.map((table) => {
            const meta = TABLE_STATUS[waiterTableStatus(table, viewerId)];
            const foreign = isForeignTable(table, viewerId);
            const selected = table.id === selectedTableId;
            return (
              <button
                key={table.id}
                type="button"
                onClick={() => onSelect(table.id)}
                title={[tableLabel(table, t('Стол')), table.occupiedBy?.name].filter(Boolean).join(' · ')}
                className={`relative flex aspect-square w-full min-w-0 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-[18px] border font-medium transition-colors ${
                  selected
                    ? 'border-primary/90 bg-primary/90 text-white shadow-soft'
                    : foreign
                      ? 'border-danger/40 bg-danger/5 text-danger hover:border-danger/60'
                      : 'border-border bg-white text-text-primary hover:border-primary/40'
                }`}
              >
                {table.name ? <span className="line-clamp-2 break-words px-2 text-sm leading-tight sm:text-base">{table.name}</span> : <span>{table.number}</span>}
                {/* Кем занят стол: имя официанта под номером. */}
                {table.occupiedBy && <span className="max-w-full truncate px-1.5 text-[10px] font-normal leading-tight opacity-80">{table.occupiedBy.name}</span>}
                {!selected && (
                  <span className={`absolute rounded-full ${dotClass} ${meta.dot}`} />
                )}
              </button>
            );
          })}
        </div>}
      </div>
      </SwipeSwitch>

      {/* Легенда */}
      <div className="no-scrollbar mt-3 flex shrink-0 gap-3 overflow-x-auto border-t border-border pt-2">
        {LEGEND.map((s) => (
          <span key={s} className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] text-text-muted">
            <span className={`h-2 w-2 rounded-full ${TABLE_STATUS[s].dot}`} />
            {t(TABLE_STATUS[s].label)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** The waiter looking at the tables; other roles (the floor editor's preview) see every stage. */
export function useTableViewer() {
  const waiterId = useAuth((s) => (s.user?.role === 'WAITER' ? s.user.id : null));
  const { canAction } = usePermissions();
  // The till's cashier sees every table at its real stage and opens any of them.
  return canAction('viewAllOrders') ? null : waiterId;
}

export function WaiterFloorPlan({ hall, selectedTableId, onSelect, viewerId, fill = false, fitScreen = false }: {
  hall: Hall;
  selectedTableId: string | null;
  onSelect: (id: string) => void;
  viewerId: string | null;
  /** The register: the hall covers the whole area, without scrolling. */
  fill?: boolean;
  /** A phone's tables screen: the whole plan on the screen, without scrolling. */
  fitScreen?: boolean;
}) {
  const t = useT();
  const tables = new Map(hall.tables.map((table) => [table.id, table]));
  if (!tables.size) return <p className="p-3 text-sm text-text-muted">{t('В этом зале пока нет столов')}</p>;
  // The register shows its own plan when one was drawn; otherwise the phone plan, stretched.
  // A phone shows the plan drawn for phones as it is in the editor, square cells and all, whole on the screen.
  const wide = fill && hasWidePlan(hall.floorPlan);
  const placements = layoutFloorTables(hall.tables, hall.floorPlan);
  return <FloorPlan fit={fill ? 'fill' : fitScreen ? 'contain' : true} placements={wide ? wideFloorTables(placements) : placements}
    columns={wide ? WIDE_COLUMNS : undefined} fixedRows={wide ? WIDE_ROWS : undefined} renderTable={(placement, style) => {
    const table = tables.get(placement.tableId)!;
    const shown = waiterTableStatus(table, viewerId);
    const status = TABLE_STATUS[shown];
    const foreign = isForeignTable(table, viewerId);
    const selected = table.id === selectedTableId;
    const name = placement.label?.trim() || tableLabel(table, t('Стол'));
    const description = [name, t(status.label), table.occupiedBy?.name].filter(Boolean).join(' · ');
    return <button key={table.id} type="button" style={style}
      className={`floor-plan-table flex-col gap-0.5 overflow-hidden px-1${foreign && !selected ? ' text-danger' : ''}`}
      data-shape={placement.shape} data-selected={selected} data-tone={TABLE_TONE[shown]} aria-pressed={selected}
      aria-label={description} title={description} onClick={() => onSelect(table.id)}>
      {!selected && <span className={`floor-plan-table-dot absolute right-[15%] top-[15%] shrink-0 rounded-full ${status.dot}`} />}
      <span className="floor-plan-table-number max-w-full truncate font-semibold">{placement.label?.trim() || table.name || table.number}</span>
      {table.occupiedBy &&
        <span className="floor-plan-table-note max-w-full truncate opacity-80">{table.occupiedBy.name}</span>}
    </button>;
  }} />;
}
