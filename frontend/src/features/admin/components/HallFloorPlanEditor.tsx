import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { FloorPlan, FLOOR_COLUMNS, FLOOR_MAX_ROWS, FLOOR_MIN_SIZE, layoutFloorTables } from '@/components/FloorPlan';
import { apiError } from '@/lib/api';
import { BrandLogo } from '@/components/BrandLogo';
import { tableLabel } from '@/lib/format';
import { TABLE_STATUS } from '@/lib/status';
import type { FloorPlanTable, TableStatus } from '@/types';
import { useFloorPlanMutations, type AdminHall, type AdminTableItem } from '../api';
import { IconEdit, IconPlus, IconTrash } from './icons';
import './hall-floor-editor.css';

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
type Drag = { table: FloorPlanTable; x: number; y: number; unit: number; resize: boolean; moved: boolean };
// A tap (or a finger wobble) must not nudge the table: movement starts only after this distance.
const DRAG_THRESHOLD_PX = 8;

const PREVIEW_LEGEND: TableStatus[] = ['free', 'occupied', 'accepted', 'ready', 'waiting_payment'];

const PREVIEW_NAV = [
  { label: 'Столы', d: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z' },
  { label: 'Меню', d: 'M4 6h16M4 12h16M4 18h10' },
  { label: 'Заказы', d: 'M8 6h12M8 12h12M8 18h12M3.5 6h.01M3.5 12h.01M3.5 18h.01' },
  { label: 'Профиль', d: 'M8 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0M4 21c0-4 4-6 8-6s8 2 8 6' },
];

/** The waiter's "Выбор стола" screen on a phone, updated live while the layout is edited. */
function HallPhonePreview({ halls, hall, placements, selectedId, hallsLocked, onSelect, onSelectHall }: {
  halls: AdminHall[];
  hall: AdminHall;
  placements: FloorPlanTable[];
  selectedId: string;
  hallsLocked: boolean;
  onSelect: (id: string) => void;
  onSelectHall: (id: string) => void;
}) {
  const tables = new Map(hall.tables.map((table) => [table.id, table]));
  // Waiters only see active halls; a disabled hall being edited is still shown so the preview isn't empty.
  const waiterHalls = halls.filter((entry) => entry.isActive || entry.id === hall.id);
  return <aside className="hall-phone-preview hidden min-w-0 flex-col items-center gap-3 border-l border-border p-4 xl:flex" aria-label="Предпросмотр на телефоне">
    <p className="self-start text-sm font-semibold">Предпросмотр на телефоне</p>
    <div className="hall-phone-frame">
      <div className="hall-phone-screen">
        <div className="hall-phone-status" aria-hidden="true"><span>9:41</span><span className="hall-phone-notch" /><span>100%</span></div>
        <header className="flex shrink-0 items-center justify-between border-b border-border bg-white px-3 py-2.5">
          <BrandLogo className="!h-7" />
          <span className="h-2.5 w-2.5 rounded-full bg-success" aria-hidden="true" />
        </header>
        <div className="flex min-h-0 flex-1 flex-col px-3 pt-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xl font-semibold">Выбор стола</h3>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm text-text-muted opacity-60">
              <IconEdit className="h-4 w-4" /> Редактировать
            </span>
          </div>
          <div className="no-scrollbar mt-3 flex shrink-0 gap-2 overflow-x-auto">
            {waiterHalls.map((entry) => <button key={entry.id} type="button" tabIndex={-1} disabled={hallsLocked}
              className={`shrink-0 rounded-lg px-3.5 py-2 text-sm font-medium ${entry.id === hall.id
                ? 'bg-primary text-white' : 'border border-border bg-white text-text-secondary'}`}
              onClick={() => onSelectHall(entry.id)}>{entry.name}</button>)}
          </div>
          <div className="hall-phone-map mt-3 min-h-0 flex-1 overflow-auto rounded-2xl border border-border bg-white p-2">
            {placements.length ? <FloorPlan fit placements={placements} renderTable={(placement, style) => {
              const table = tables.get(placement.tableId);
              if (!table) return null;
              const selected = placement.tableId === selectedId;
              const name = placement.label?.trim() || tableLabel(table);
              return <button key={placement.tableId} type="button" style={style} tabIndex={-1}
                className="floor-plan-table flex-col gap-0.5 overflow-hidden px-1" data-shape={placement.shape} data-selected={selected}
                aria-label={name} title={name} onClick={() => onSelect(placement.tableId)}>
                {!selected && <span className={`absolute right-[15%] top-[15%] h-2 w-2 shrink-0 rounded-full ${TABLE_STATUS[table.status].dot}`} />}
                <span className="floor-plan-table-number max-w-full truncate font-semibold">{placement.label?.trim() || table.name || table.number}</span>
              </button>;
            }} /> : <p className="p-3 text-sm text-text-muted">В этом зале пока нет столов</p>}
          </div>
          <div className="no-scrollbar mt-3 flex shrink-0 gap-3 overflow-x-auto border-t border-border py-2">
            {PREVIEW_LEGEND.map((status) => <span key={status} className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] text-text-muted">
              <span className={`h-2 w-2 rounded-full ${TABLE_STATUS[status].dot}`} />{TABLE_STATUS[status].label}
            </span>)}
          </div>
        </div>
        <nav className="grid shrink-0 grid-cols-4 border-t border-border bg-white px-1 pb-3 pt-1.5" aria-hidden="true">
          {PREVIEW_NAV.map((item, index) => <span key={item.label}
            className={`mx-1 flex flex-col items-center gap-1 rounded-xl py-1.5 text-[11px] ${index === 0 ? 'bg-[var(--edu-selected)] text-primary' : 'text-text-muted'}`}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d={item.d} /></svg>
            {item.label}
          </span>)}
        </nav>
      </div>
    </div>
  </aside>;
}

function CopyIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
    <rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </svg>;
}

export function HallFloorPlanEditor({ halls, editable, onAddHall, onEditHall, onRemoveHall, onAdd, onEdit, onCopy, onRemove }: {
  halls: AdminHall[];
  editable: boolean;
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
  const { save } = useFloorPlanMutations();
  const hall = halls.find(({ id }) => id === hallId) ?? halls[0];
  const activeDraft = draft?.hallId === hall?.id ? draft : null;
  const { markSaved } = useEditorDirty(!!draft);
  const canvas = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const placements = hall ? layoutFloorTables(hall.tables, activeDraft?.tables ?? hall.floorPlan) : [];
  const tablesById = new Map(hall?.tables.map((table) => [table.id, table]));
  const canDiscard = editable && !save.isPending;
  const canEdit = canDiscard && (!draft || !!activeDraft);
  // Record actions stay available with unsaved layout changes: the layout is saved first.
  const canChangeRecords = canEdit;
  const selectedPlacement = placements.find(({ tableId }) => tableId === selectedId);
  const selectedTable = selectedPlacement && tablesById.get(selectedPlacement.tableId);
  const selectedTitle = selectedPlacement && selectedTable ? selectedPlacement.label?.trim() || tableLabel(selectedTable) : '';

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
        tables: tables.map((item) => item.tableId === table.tableId ? { ...item, ...patch } : item),
      };
    });
  }

  function shift(table: FloorPlanTable, dx: number, dy: number, resize: boolean) {
    return resize
      ? { width: clamp(table.width + dx, FLOOR_MIN_SIZE, FLOOR_COLUMNS - table.x),
          height: clamp(table.height + dy, FLOOR_MIN_SIZE, FLOOR_MAX_ROWS - table.y) }
      : { x: clamp(table.x + dx, 0, FLOOR_COLUMNS - table.width),
          y: clamp(table.y + dy, 0, FLOOR_MAX_ROWS - table.height) };
  }

  function start(event: PointerEvent<HTMLButtonElement>, table: FloorPlanTable, resize: boolean) {
    if (!canEdit || !event.isPrimary || event.button !== 0) return;
    const width = canvas.current?.getBoundingClientRect().width;
    if (!width) return;
    setSelectedId(table.tableId);
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { table, x: event.clientX, y: event.clientY, unit: width / FLOOR_COLUMNS, resize, moved: resize };
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const gesture = drag.current;
    if (!gesture || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    if (!gesture.moved && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < DRAG_THRESHOLD_PX) return;
    gesture.moved = true;
    const dx = Math.round((event.clientX - gesture.x) / gesture.unit);
    const dy = Math.round((event.clientY - gesture.y) / gesture.unit);
    const table = placements.find(({ tableId }) => tableId === gesture.table.tableId);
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

  const hallActions = (entry: AdminHall, className = '') => <>
    <button type="button" className={`hall-editor-icon ${className}`} aria-label={`Изменить зал · ${entry.name}`}
      title="Изменить зал" disabled={!canChangeRecords} onClick={() => void afterSave(() => onEditHall(entry))}><IconEdit className="h-4 w-4" /></button>
    <button type="button" className={`hall-editor-icon hover:text-danger ${className}`} aria-label={`Удалить зал · ${entry.name}`}
      title="Удалить зал" disabled={!canChangeRecords} onClick={() => void afterSave(() => onRemoveHall(entry))}><IconTrash className="h-4 w-4" /></button>
  </>;

  return <section aria-label="Редактор столов" className="hall-editor grid overflow-hidden rounded-xl border border-border bg-card md:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1fr)_20rem]">
    <aside className="min-w-0 border-b border-border md:border-b-0 md:border-r">
      <div className="hall-editor-bar">
        <h2 className="font-semibold">Залы</h2>
        {editable && <button type="button" className="btn-secondary btn-md" disabled={!canChangeRecords} onClick={() => void afterSave(onAddHall)}>
          <IconPlus className="h-4 w-4" /> Добавить зал
        </button>}
      </div>
      {/* Phones: a swipeable row of hall chips. Wider screens: a vertical list. */}
      <ul className="no-scrollbar flex gap-2 overflow-x-auto p-2 md:block md:max-h-[65dvh] md:space-y-1 md:overflow-y-auto">
        {halls.map((entry) => (
          <li key={entry.id} className={`flex shrink-0 items-center gap-1 rounded-lg border pr-1 ${entry.id === hall?.id
            ? 'border-primary/25 bg-primary/10' : 'border-border hover:bg-background md:border-transparent'}`}>
            <button type="button" aria-current={entry.id === hall?.id ? 'true' : undefined} disabled={!!draft}
              className="min-w-0 flex-1 px-3 py-2 text-left md:px-2.5 md:py-2.5" onClick={() => chooseHall(entry.id)}>
              <span className={`block truncate text-sm font-semibold ${entry.isActive ? '' : 'text-text-muted'}`}>{entry.name}</span>
              <span className="text-xs text-text-muted">Столов: {entry.tables.length}{!entry.isActive && ' · отключён'}</span>
            </button>
            {editable && hallActions(entry, 'hidden md:grid')}
          </li>
        ))}
        {!halls.length && <li className="px-2 py-3 text-sm text-text-muted">Залов пока нет</li>}
      </ul>
    </aside>
    <div className="flex min-w-0 flex-col">
      <div className="hall-editor-bar flex-wrap">
        <div className="flex min-w-0 items-center gap-1">
          <h2 className="min-w-0 break-words font-semibold">{hall ? hall.name : 'План зала'}</h2>
          {editable && hall && <span className="flex md:hidden">{hallActions(hall)}</span>}
        </div>
        {editable && hall && <button type="button" className="btn-primary btn-md" disabled={!canChangeRecords} onClick={() => void afterSave(() => onAdd(hall))}>
          <IconPlus className="h-4 w-4" /> Добавить стол
        </button>}
      </div>
      {hall ? <>
        <div className="hall-editor-workarea">
          <div className="hall-editor-map" onClick={(event) => {
            if (!(event.target as HTMLElement).closest('.floor-plan-table')) setSelectedId('');
          }}>
            <FloorPlan placements={placements} canvasRef={canvas} editing={editable} renderTable={(table, style) => {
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
                    className="floor-plan-resize absolute bottom-0 right-0 grid h-6 w-6 place-items-center rounded-lg border border-primary/30 bg-card text-link md:h-7 md:w-7"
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
        {editable && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3">
          <p role="status" className="text-sm text-text-muted">{draft ? 'Есть несохранённые изменения' : hall.floorPlanVersion ? 'Карта сохранена' : 'Автоматическая раскладка'}</p>
          {draft && <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary btn-md" disabled={!canDiscard}
              onClick={() => { setDraft(null); setError(''); }}>Отменить правки</button>
            <button type="button" className="btn-primary btn-md" disabled={!activeDraft || !canEdit} onClick={() => void submit()}>
              {save.isPending ? 'Сохранение…' : 'Сохранить карту'}
            </button>
          </div>}
          {error && <p role="alert" className="basis-full text-sm text-danger">{error}</p>}
        </div>}
      </> : <p className="grid min-h-64 flex-1 place-items-center px-4 text-center text-sm text-text-muted">
        Добавьте зал, чтобы составить карту
      </p>}
      {!hall && draft && <div className="flex items-center justify-between gap-2 border-t border-border p-3">
        <p role="status" className="text-sm text-text-muted">Зал больше недоступен</p>
        <button type="button" className="btn-secondary btn-md" disabled={!canDiscard}
          onClick={() => { setDraft(null); setError(''); }}>Отменить правки</button>
      </div>}
    </div>
    {hall ? <HallPhonePreview halls={halls} hall={hall} placements={placements} selectedId={selectedId} hallsLocked={!!draft}
      onSelect={setSelectedId} onSelectHall={chooseHall} />
      : <div className="hidden border-l border-border xl:block" />}
  </section>;
}
