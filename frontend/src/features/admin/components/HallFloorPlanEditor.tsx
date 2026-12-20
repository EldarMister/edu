import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { FloorPlan, FLOOR_COLUMNS, FLOOR_MAX_ROWS, FLOOR_MIN_SIZE, floorPlanRows, hasWidePlan, layoutFloorTables, wideFloorTables,
  WIDE_COLUMNS, WIDE_MIN_SIZE, WIDE_ROWS } from '@/components/FloorPlan';
import { apiError } from '@/lib/api';
import { tableLabel } from '@/lib/format';
import type { FloorPlanTable, Hall } from '@/types';
import { useFloorPlanMutations, type AdminHall, type AdminTableItem } from '../api';
import { HALL_PREVIEW_PATH, HALL_PREVIEW_VIEWPORT, postHallPreview, readHallPreview, type HallPreviewState } from '../hall-preview/protocol';
import { WorkspaceHeaderActions } from '../pages/WorkspaceHeader';
import { IconEdit, IconPlus, IconTrash } from './icons';
import { RowActionButton, RowActions, RowActionsMenu } from './RowActions';
import './hall-floor-editor.css';

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
type Drag = { table: FloorPlanTable; x: number; y: number; unit: number; resize: boolean; moved: boolean };
// A tap (or a finger wobble) must not nudge the table: movement starts only after this distance.
const DRAG_THRESHOLD_PX = 8;

const PREVIEW_SCALE = 0.68;

/**
 * The waiter's real table picker (route /hall-preview) in a phone-sized frame, so breakpoints and the
 * map layout are exactly what a waiter's phone shows. It follows unsaved layout changes live.
 */
function HallPhonePreview({ state, onSelect, onSelectHall }: {
  state: HallPreviewState;
  onSelect: (tableId: string) => void;
  onSelectHall: (hallId: string) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(state);
  latest.current = state;
  const handlers = useRef({ onSelect, onSelectHall });
  handlers.current = { onSelect, onSelectHall };
  const payload = JSON.stringify(state);

  useEffect(() => {
    postHallPreview(frame.current?.contentWindow, { type: 'state', state: latest.current });
  }, [payload]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const message = readHallPreview(event, frame.current?.contentWindow);
      if (message?.type === 'ready') postHallPreview(frame.current?.contentWindow, { type: 'state', state: latest.current });
      else if (message?.type === 'select') handlers.current.onSelect(message.tableId);
      else if (message?.type === 'hall') handlers.current.onSelectHall(message.hallId);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const { width, height } = HALL_PREVIEW_VIEWPORT;
  return <aside className="hall-phone-preview" aria-label="Предпросмотр на телефоне">
    <h2 className="hall-editor-heading">Предпросмотр на телефоне</h2>
    <div className="hall-phone-stage">
      <div className="hall-phone-frame">
        <div className="hall-phone-screen" style={{ width: width * PREVIEW_SCALE, height: height * PREVIEW_SCALE }}>
          <iframe ref={frame} src={HALL_PREVIEW_PATH} title="Экран официанта на телефоне" tabIndex={-1}
            style={{ width, height, transform: `scale(${PREVIEW_SCALE})` }} />
        </div>
      </div>
    </div>
  </aside>;
}

function CopyIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
    <rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </svg>;
}

export function HallFloorPlanEditor({ halls, editable, useMap, onAddHall, onEditHall, onRemoveHall, onAdd, onEdit, onCopy, onRemove }: {
  halls: AdminHall[];
  editable: boolean;
  /** Register default (map or buttons); a hall's own setting wins, exactly as for waiters. */
  useMap?: boolean;
  onAddHall: () => void;
  onEditHall: (hall: AdminHall) => void;
  onRemoveHall: (hall: AdminHall) => void;
  onAdd: (hall: AdminHall) => void;
  onEdit: (hall: AdminHall, table: AdminTableItem) => void;
  onCopy: (hall: AdminHall, table: AdminTableItem) => void;
  onRemove: (table: AdminTableItem) => void;
}) {
  const [hallId, setHallId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [draft, setDraft] = useState<{ hallId: string; version: number; tables: FloorPlanTable[] } | null>(null);
  const [error, setError] = useState('');
  // The hall has two plans: the tall one of a waiter's phone and the landscape one of the register.
  const [mode, setMode] = useState<'phone' | 'wide'>('phone');
  const wideMode = mode === 'wide';
  const columns = wideMode ? WIDE_COLUMNS : FLOOR_COLUMNS;
  const minSize = wideMode ? WIDE_MIN_SIZE : FLOOR_MIN_SIZE;
  const maxRows = wideMode ? WIDE_ROWS : FLOOR_MAX_ROWS;
  const { save } = useFloorPlanMutations();
  const hall = halls.find(({ id }) => id === hallId) ?? halls[0];
  const activeDraft = draft?.hallId === hall?.id ? draft : null;
  const { markSaved } = useEditorDirty(!!draft);
  const canvas = useRef<HTMLDivElement>(null);
  const workarea = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState<{ width: number; height: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const placements = hall ? layoutFloorTables(hall.tables, activeDraft?.tables ?? hall.floorPlan) : [];
  // What the canvas shows and moves: the tables in the frame of the chosen plan.
  const shown = wideMode ? wideFloorTables(placements) : placements;
  const hasWide = hasWidePlan(placements);
  const tablesById = new Map(hall?.tables.map((table) => [table.id, table]));
  const canDiscard = editable && !save.isPending;
  const canEdit = canDiscard && (!draft || !!activeDraft);
  // Record actions stay available with unsaved layout changes: the layout is saved first.
  const canChangeRecords = canEdit;
  // The whole hall fits the visible area, as on Poster: the grid fills its height, and a plan taller than
  // the area is drawn smaller instead of scrolling.
  const cell = area ? area.width / columns : 0;
  const visibleRows = cell ? Math.max(FLOOR_MIN_SIZE + 2, Math.floor(area!.height / cell)) : undefined;
  const rows = wideMode ? WIDE_ROWS : floorPlanRows(placements, visibleRows);
  const mapWidth = area && cell ? Math.min(area.width, (area.height * columns) / rows) : undefined;
  const hasHall = !!hall;

  useLayoutEffect(() => {
    const element = workarea.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setArea((current) => (current?.width === width && current.height === height ? current : { width, height }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasHall]);

  const selectedPlacement = placements.find(({ tableId }) => tableId === selectedId);
  const selectedTable = selectedPlacement && tablesById.get(selectedPlacement.tableId);
  const selectedTitle = selectedPlacement && selectedTable ? selectedPlacement.label?.trim() || tableLabel(selectedTable) : '';

  // What a waiter's phone gets for these halls, with this hall's unsaved layout applied.
  const previewState: HallPreviewState | null = hall ? {
    halls: halls.filter((entry) => entry.isActive || entry.id === hall.id).map((entry): Hall => ({
      id: entry.id,
      name: entry.name,
      useFloorPlan: entry.useFloorPlan,
      floorPlan: entry.id === hall.id ? placements : entry.floorPlan,
      tables: entry.tables.filter((table) => table.isActive)
        .map(({ id, number, name, seats, status, hallId: tableHallId }) => ({ id, number, name, seats, status, hallId: tableHallId })),
    })),
    hallId: hall.id,
    selectedTableId: selectedId || null,
    useMap,
  } : null;

  async function afterSave(action: () => void) {
    if (!canChangeRecords) return;
    if (activeDraft && !await submit()) return;
    action();
  }

  function chooseHall(id: string) {
    setHallId(id);
    setSelectedId('');
    setError('');
  }

  function change(table: FloorPlanTable, patch: Partial<FloorPlanTable>) {
    if (!hall || !canEdit || Object.entries(patch).every(([key, value]) => table[key as keyof FloorPlanTable] === value)) return;
    setError('');
    setDraft((current) => {
      const existing = current?.hallId === hall.id ? current : null;
      const tables = layoutFloorTables(hall.tables, existing?.tables ?? hall.floorPlan);
      return {
        hallId: hall.id,
        version: existing?.version ?? hall.floorPlanVersion ?? 0,
        tables: wideMode ? placeWide(tables, table.tableId, patch)
          : tables.map((item) => item.tableId === table.tableId ? { ...item, ...patch } : item),
      };
    });
  }

  /** A move on the register's plan. The first one pins every table there, so later changes of the phone plan do not shift them. */
  function placeWide(tables: FloorPlanTable[], tableId: string, patch: Partial<FloorPlanTable>) {
    return wideFloorTables(tables).map(({ x, y, width, height }, index) => {
      const wide = { x, y, width, height };
      const item = tables[index];
      return { ...item, wide: item.tableId === tableId ? { ...wide, ...patch } : wide };
    });
  }

  /** Back to the phone plan stretched over the register. */
  function dropWide() {
    if (!hall || !canEdit) return;
    setError('');
    setDraft((current) => {
      const existing = current?.hallId === hall.id ? current : null;
      return { hallId: hall.id, version: existing?.version ?? hall.floorPlanVersion ?? 0,
        tables: layoutFloorTables(hall.tables, existing?.tables ?? hall.floorPlan).map(({ wide: _wide, ...item }) => item) };
    });
  }

  function shift(table: FloorPlanTable, dx: number, dy: number, resize: boolean) {
    return resize
      ? { width: clamp(table.width + dx, minSize, columns - table.x),
          height: clamp(table.height + dy, minSize, maxRows - table.y) }
      : { x: clamp(table.x + dx, 0, columns - table.width),
          y: clamp(table.y + dy, 0, maxRows - table.height) };
  }

  function start(event: PointerEvent<HTMLButtonElement>, table: FloorPlanTable, resize: boolean) {
    if (!canEdit || !event.isPrimary || event.button !== 0) return;
    const width = canvas.current?.getBoundingClientRect().width;
    if (!width) return;
    setSelectedId(table.tableId);
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { table, x: event.clientX, y: event.clientY, unit: width / columns, resize, moved: resize };
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const gesture = drag.current;
    if (!gesture || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    if (!gesture.moved && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < DRAG_THRESHOLD_PX) return;
    gesture.moved = true;
    const dx = Math.round((event.clientX - gesture.x) / gesture.unit);
    const dy = Math.round((event.clientY - gesture.y) / gesture.unit);
    const table = shown.find(({ tableId }) => tableId === gesture.table.tableId);
    if (table) change(table, shift(gesture.table, dx, dy, gesture.resize));
  }

  function keyboard(event: KeyboardEvent<HTMLButtonElement>, table: FloorPlanTable, resize = false) {
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!canEdit || !direction) return;
    event.preventDefault();
    change(table, shift(table, direction[0], direction[1], resize || event.shiftKey));
  }

  async function submit() {
    if (!activeDraft || !canEdit) return false;
    try {
      setError('');
      await save.mutateAsync({ id: activeDraft.hallId, version: activeDraft.version, tables: placements });
      markSaved();
      setDraft(null);
      return true;
    } catch (failure) {
      setError(apiError(failure));
      return false;
    }
  }

  const hallActions = (entry: AdminHall) => <RowActions>
    <RowActionButton kind="edit" label={`Изменить зал · ${entry.name}`} disabled={!canChangeRecords}
      onClick={() => void afterSave(() => onEditHall(entry))} />
    <RowActionsMenu label={`зал ${entry.name}`} disabled={!canChangeRecords}
      actions={[{ label: 'Удалить', danger: true, onAction: () => void afterSave(() => onRemoveHall(entry)) }]} />
  </RowActions>;

  return <section aria-label="Редактор столов" className="hall-editor poster-register-surface" data-plan={mode}>
    {/* Adding is in the page header, as on the warehouse and finance pages. */}
    {editable && <WorkspaceHeaderActions>
      <button type="button" className="workspace-tool" disabled={!canChangeRecords} onClick={() => void afterSave(onAddHall)}>
        <IconPlus aria-hidden="true" /> Добавить зал
      </button>
      {hall && <button type="button" className="btn-primary btn-md" disabled={!canChangeRecords} onClick={() => void afterSave(() => onAdd(hall))}>
        Добавить стол
      </button>}
    </WorkspaceHeaderActions>}
    <aside className="hall-editor-halls">
      <h2 className="hall-editor-heading">Залы</h2>
      <ul className="no-scrollbar">
        {halls.map((entry) => (
          <li key={entry.id} data-current={entry.id === hall?.id || undefined}>
            <button type="button" aria-current={entry.id === hall?.id ? 'true' : undefined} disabled={!!draft} onClick={() => chooseHall(entry.id)}>
              <span className={`block truncate font-medium ${entry.isActive ? '' : 'text-text-muted'}`}>{entry.name}</span>
              <span className="block text-xs text-text-muted">Столов: {entry.tables.length}{!entry.isActive && ' · отключён'}</span>
            </button>
            {editable && <span className="hall-editor-hall-actions">{hallActions(entry)}</span>}
          </li>
        ))}
        {!halls.length && <li className="hall-editor-empty">Залов пока нет</li>}
      </ul>
    </aside>
    <div className="hall-editor-main min-w-0">
    <div className="hall-editor-main-inner flex h-full min-w-0 flex-col">
      <div className="hall-editor-heading">
        <h2 className="min-w-0 truncate text-[15px] text-text-primary">{hall ? hall.name : 'План зала'}</h2>
        {hall && <span className="shrink-0 font-normal">Столов: {hall.tables.length}</span>}
        {hall && <span className="hall-editor-modes" role="group" aria-label="Карта для устройства">
          <button type="button" aria-pressed={!wideMode} onClick={() => setMode('phone')}>Телефон</button>
          <button type="button" aria-pressed={wideMode} onClick={() => setMode('wide')}>Касса и планшет</button>
        </span>}
        {editable && hall && <span className="ml-auto flex shrink-0 md:hidden">{hallActions(hall)}</span>}
      </div>
      {hall ? <>
        <div ref={workarea} className="hall-editor-workarea">
          <div className="hall-editor-map" style={mapWidth ? { width: mapWidth } : undefined} onClick={(event) => {
            if (!(event.target as HTMLElement).closest('.floor-plan-table')) setSelectedId('');
          }}>
            <FloorPlan placements={shown} canvasRef={canvas} editing={editable} minRows={visibleRows}
              columns={wideMode ? WIDE_COLUMNS : undefined} fixedRows={wideMode ? WIDE_ROWS : undefined} renderTable={(table, style) => {
              const item = tablesById.get(table.tableId)!;
              const title = table.label?.trim() || tableLabel(item);
              const selected = table.tableId === selectedId;
              const pointer = {
                onPointerMove: move,
                onLostPointerCapture: () => { drag.current = null; },
              };
              return <div key={table.tableId} id={`hall-table-${table.tableId}`} className="floor-plan-table hall-editor-table"
                data-shape={table.shape} data-selected={selected} style={style}>
                <button type="button" className="floor-plan-drag flex h-full w-full min-w-0 flex-col items-center justify-center gap-1 rounded-[inherit] px-1.5"
                  aria-label={title} title={title} aria-pressed={selected}
                  onClick={() => setSelectedId(table.tableId)} onFocus={() => setSelectedId(table.tableId)}
                  onPointerDown={(event) => start(event, table, false)} onKeyDown={(event) => keyboard(event, table)}
                  onDoubleClick={() => void afterSave(() => onEdit(hall, item))} {...pointer}>
                  <span className="text-xs text-text-muted">{item.seats} мест</span>
                  <span className="max-w-full truncate text-sm font-semibold">{title}</span>
                </button>
                {editable && selected && <>
                  <div className="hall-editor-table-tools">
                    <button type="button" className="hall-editor-icon" aria-label={`Копировать стол · ${title}`}
                      title="Копировать стол" disabled={!canChangeRecords} onClick={() => void afterSave(() => onCopy(hall, item))}>
                      <CopyIcon />
                    </button>
                    <button type="button" className="hall-editor-icon" aria-label={`Изменить стол · ${title}`}
                      title="Изменить стол" disabled={!canChangeRecords} onClick={() => void afterSave(() => onEdit(hall, item))}><IconEdit className="h-4 w-4" /></button>
                    <button type="button" className="hall-editor-icon hover:text-danger" aria-label={`Удалить стол · ${title}`}
                      title="Удалить стол" disabled={!canChangeRecords} onClick={() => void afterSave(() => onRemove(item))}><IconTrash className="h-4 w-4" /></button>
                  </div>
                  <button type="button" aria-label={`Изменить размер · ${title}`} disabled={!canEdit}
                    className="floor-plan-resize absolute bottom-0 right-0 grid h-6 w-6 place-items-center rounded-md border border-primary/30 bg-card text-link md:h-7 md:w-7"
                    onPointerDown={(event) => start(event, table, true)} onKeyDown={(event) => keyboard(event, table, true)} {...pointer}>
                    <span aria-hidden="true">↘</span>
                  </button>
                </>}
              </div>;
            }} />
            {!placements.length && <p className="pointer-events-none absolute inset-x-6 top-9 text-center text-sm text-text-muted">В зале пока нет столов</p>}
          </div>
        </div>
        {editable && selectedTable && <div className="hall-editor-selection md:hidden" role="group" aria-label={`Стол · ${selectedTitle}`}>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{selectedTitle}<span className="ml-1.5 font-normal text-text-muted">{selectedTable.seats} мест</span></span>
          <button type="button" className="hall-editor-selection-action" disabled={!canChangeRecords}
            onClick={() => void afterSave(() => onCopy(hall, selectedTable))}><CopyIcon /> Копия</button>
          <button type="button" className="hall-editor-selection-action" disabled={!canChangeRecords}
            onClick={() => void afterSave(() => onEdit(hall, selectedTable))}><IconEdit className="h-4 w-4" /> Изменить</button>
          <button type="button" className="hall-editor-selection-action text-danger" aria-label={`Удалить стол · ${selectedTitle}`} disabled={!canChangeRecords}
            onClick={() => void afterSave(() => onRemove(selectedTable))}><IconTrash className="h-4 w-4" /></button>
        </div>}
        {/* Buttons on the left and the main one first, as in the footers of the warehouse documents. */}
        {editable && <div className="hall-editor-footer">
          {draft && <>
            <button type="button" className="btn-primary btn-md" disabled={!activeDraft || !canEdit} onClick={() => void submit()}>
              {save.isPending ? 'Сохранение…' : 'Сохранить карту'}
            </button>
            <button type="button" className="btn-secondary btn-md" disabled={!canDiscard}
              onClick={() => { setDraft(null); setError(''); }}>Отменить правки</button>
          </>}
          {wideMode && hasWide && <button type="button" className="btn-secondary btn-md" disabled={!canEdit} onClick={dropWide}>Как на телефоне</button>}
          <p role="status">{draft ? 'Не сохранено' : wideMode && !hasWide ? 'Касса показывает карту телефона. Передвиньте стол, чтобы нарисовать свою'
            : !wideMode && hasWide ? 'Телефоны показывают карту кассы, растянутую по экрану. Эта карта нужна, только если карты кассы нет'
            : hall.floorPlanVersion ? 'Карта сохранена' : 'Автоматическая раскладка'}</p>
          {error && <p role="alert" className="basis-full text-danger">{error}</p>}
        </div>}
      </> : <p className="grid min-h-64 flex-1 place-items-center px-4 text-center text-sm text-text-muted">
        Добавьте зал, чтобы составить карту
      </p>}
      {!hall && draft && <div className="hall-editor-footer">
        <button type="button" className="btn-secondary btn-md" disabled={!canDiscard}
          onClick={() => { setDraft(null); setError(''); }}>Отменить правки</button>
        <p role="status">Зал больше недоступен</p>
      </div>}
    </div>
    </div>
    {previewState ? <HallPhonePreview state={previewState} onSelect={setSelectedId}
      onSelectHall={(id) => { if (!draft) chooseHall(id); }} />
      : <div className="hall-phone-preview" />}
  </section>;
}
