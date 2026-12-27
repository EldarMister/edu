import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { useEffect, useState } from 'react';
import { Modal } from '@/components/Modal';
import { Select } from '@/components/Select';
import { DeleteNameField } from '../components/DeleteNameField';
import { captureDeletionEffect } from '../components/deletion-effect';
import { Spinner } from '@/components/Spinner';
import { WorkspacePending } from '../components/WorkspacePending';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { tableLabel } from '@/lib/format';
import { useNotifications } from '@/store/notifications';
import { IconPlus, IconQr } from '../components/icons';
import { RowActionButton, RowActions, RowActionsMenu } from '../components/RowActions';
import { TableQrModal } from '../components/TableQrModal';
import { HallFloorPlanEditor } from '../components/HallFloorPlanEditor';
import { TableEditor } from '../components/TableEditor';
import { usePageFilter } from './warehouse/workspace-route';
import { usePublicSettings } from '@/features/settings/api';
import {
  useAdminHalls,
  useTablesOverview,
  useHallMutations,
  useFloorPlanMutations,
  useTableMutations,
  type AdminHall,
  type AdminTableItem,
} from '../api';

export function TablesPage() {
  const editable = usePermissions().canEditSection('tables');
  const overview = useTablesOverview();
  const hallsQ = useAdminHalls();
  const settings = usePublicSettings();
  const { setMode } = useFloorPlanMutations();
  // The two pages of the section are chosen in the sidebar.
  const [view] = usePageFilter('view');
  const { remove: removeHall } = useHallMutations();
  const { remove: removeTable } = useTableMutations();
  const push = useNotifications((s) => s.push);
  const tr = useT();

  const [hallModal, setHallModal] = useState<AdminHall | null | 'new'>(null);
  const [hallToDelete, setHallToDelete] = useState<{ hall: AdminHall; confirmation: string } | null>(null);
  const hallDeleteConfirmed = !!hallToDelete && hallToDelete.confirmation.trim() === hallToDelete.hall.name.trim();
  const [tableModal, setTableModal] = useState<{ hall: AdminHall; table: AdminTableItem | null; copy?: AdminTableItem } | null>(null);
  const [tableToDelete, setTableToDelete] = useState<AdminTableItem | null>(null);
  const [qrModal, setQrModal] = useState<{ table: AdminTableItem; hallName: string } | null>(null);
  const [collapsedHalls, setCollapsedHalls] = useState<Set<string>>(() => new Set());
  const [accordionReady, setAccordionReady] = useState(false);

  const o = overview.data;
  const halls = hallsQ.data ?? [];
  const tableToDeleteHall = halls.find((hall) => hall.id === tableToDelete?.hallId);
  const mapView = view !== 'list';

  async function changeMode(useMap: boolean) {
    if (!editable || setMode.isPending) return;
    try {
      await setMode.mutateAsync(useMap);
    } catch (error) {
      push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
    }
  }

  useEffect(() => {
    if (accordionReady || halls.length === 0) return;
    setCollapsedHalls(new Set(halls.slice(1).map((hall) => hall.id)));
    setAccordionReady(true);
  }, [accordionReady, halls]);

  async function delHall() {
    if (!editable || !hallToDelete || !hallDeleteConfirmed || removeHall.isPending) return;
    try {
      await removeHall.mutateAsync(hallToDelete.hall.id);
      setHallToDelete(null);
      push({ message: 'Зал удалён', type: 'danger', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }
  function requestTableDelete(table: AdminTableItem) {
    if (!editable || removeTable.isPending) return;
    removeTable.reset();
    setTableToDelete(table);
  }

  function confirmTableDelete() {
    if (!editable || !tableToDelete || removeTable.isPending) return;
    const playEffect = captureDeletionEffect(`hall-table-${tableToDelete.id}`);
    removeTable.mutate(tableToDelete.id, {
      onSuccess: () => {
        setTableToDelete(null);
        playEffect?.();
        push({ message: 'Стол удалён', type: 'danger', at: new Date().toISOString() });
      },
    });
  }

  function toggleHall(id: string) {
    setCollapsedHalls((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <>
      <WorkspaceHeaderCount count={o?.tablesCount} />
      {hallsQ.isLoading ? (
        <section className="poster-register-surface"><WorkspacePending /></section>
      ) : hallsQ.isError ? (
        <section className="poster-register-surface">
          <p role="alert" className="p-4 text-sm text-danger">{apiError(hallsQ.error)}</p>
        </section>
      ) : mapView ? (
        <HallFloorPlanEditor halls={halls} editable={editable} useMap={settings.data?.useFloorPlan}
          onAddHall={() => setHallModal('new')}
          onEditHall={setHallModal}
          onRemoveHall={(hall) => setHallToDelete({ hall, confirmation: '' })}
          onAdd={(hall) => setTableModal({ hall, table: null })}
          onEdit={(hall, table) => setTableModal({ hall, table })}
          onCopy={(hall, copy) => setTableModal({ hall, table: null, copy })}
          onRemove={requestTableDelete} />
      ) : (
        <section className="hall-register poster-register-surface" aria-label="Список столов">
          {editable && <WorkspaceHeaderActions>
            <button type="button" className="btn-primary btn-md" onClick={() => setHallModal('new')}>{tr('Добавить зал')}</button>
          </WorkspaceHeaderActions>}
          <div className="poster-toolbar">
            <p className="hall-register-summary">
              <span>{tr('Залов')}: <b>{o?.hallsCount ?? '—'}</b></span>
              <span>{tr('Столов')}: <b>{o?.tablesCount ?? '—'}</b></span>
              <span>{tr('Активных')}: <b>{o?.activeTablesCount ?? '—'}</b></span>
              <span>{tr('Занятых')}: <b>{o?.occupiedCount ?? '—'}</b></span>
            </p>
            <div className="hall-register-mode">
              <span>На кассе по умолчанию</span>
              <Select ariaLabel="Режим залов на кассе по умолчанию" placeholder="—"
                value={!settings.isSuccess ? '' : settings.data.useFloorPlan ? 'map' : 'buttons'}
                disabled={!editable || !settings.isSuccess || setMode.isPending}
                onChange={(value) => { if ((value === 'map') !== !!settings.data?.useFloorPlan) void changeMode(value === 'map'); }}
                options={[{ value: 'buttons', label: 'Обычные кнопки' }, { value: 'map', label: 'Карта зала' }]} />
            </div>
          </div>
          {!halls.length && <p className="hall-register-note">Залов пока нет</p>}
          {halls.map((hall) => {
            const collapsed = collapsedHalls.has(hall.id);
            return (
              <div key={hall.id}>
                <div className="hall-register-head">
                  <button
                    className="flex min-w-0 flex-1 items-center gap-3 self-stretch text-left"
                    onClick={() => toggleHall(hall.id)}
                    aria-expanded={!collapsed}
                  >
                    <Chevron expanded={!collapsed} />
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-semibold text-text-primary">{hall.name}</span>
                      <span className="block text-xs text-text-muted">
                        {hall.tables.length} {tr('столов')}
                        {hall.useFloorPlan != null && <> · {hall.useFloorPlan ? 'Карта зала' : 'Обычные кнопки'}</>}
                      </span>
                    </span>
                  </button>
                  {!hall.isActive && (
                    <span className="document-status">{tr('отключён')}</span>
                  )}
                  {editable && <div className="flex shrink-0 items-center gap-1">
                    <button type="button" className="workspace-tool" onClick={() => setTableModal({ hall, table: null })}>
                      <IconPlus aria-hidden="true" /> {tr('Стол')}
                    </button>
                    <RowActions>
                      <RowActionButton kind="edit" label={`Изменить зал ${hall.name}`} onClick={() => setHallModal(hall)} />
                      <RowActionsMenu label={`зал ${hall.name}`}
                        actions={[{ label: 'Удалить', danger: true, onAction: () => setHallToDelete({ hall, confirmation: '' }) }]} />
                    </RowActions>
                  </div>}
                </div>

                {!collapsed && (
                  hall.tables.length === 0 ? (
                    <p className="hall-register-note">{tr('В зале пока нет столов')}</p>
                  ) : (
                    <ul className="hall-register-rows">
                      {hall.tables.map((t) => (
                        <li key={t.id} id={`hall-table-${t.id}`}>
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border font-medium text-text-primary">
                              {t.number}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-medium text-text-primary">{tableLabel(t, tr('Стол'))}</p>
                              <p className="text-xs text-text-muted">{t.seats} {tr('мест')}</p>
                            </div>
                          </div>
                          <RowActions className="shrink-0">
                            <span className="mr-2"><AdminTableBadge status={t.status} /></span>
                            <IconBtn onClick={() => setQrModal({ table: t, hallName: hall.name })} title="QR-код меню">
                              <IconQr className="h-5 w-5" />
                            </IconBtn>
                            {editable && <RowActionButton kind="edit" label={`Изменить: ${tableLabel(t, tr('Стол'))}`} onClick={() => setTableModal({ hall, table: t })} />}
                            {editable && <RowActionsMenu label={tableLabel(t, tr('Стол'))}
                              actions={[{ label: 'Удалить', danger: true, onAction: () => requestTableDelete(t) }]} />}
                          </RowActions>
                        </li>
                      ))}
                    </ul>
                  )
                )}
              </div>
            );
          })}
        </section>
      )}

      {editable && hallModal !== null && (
        <HallModal hall={hallModal === 'new' ? null : hallModal} onClose={() => setHallModal(null)} />
      )}
      {editable && hallToDelete && (
        <Modal open kind="dialog" title="Удалить зал" onClose={() => !removeHall.isPending && setHallToDelete(null)} footer={
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary btn-lg" disabled={removeHall.isPending} onClick={() => setHallToDelete(null)}>Отмена</button>
            <button type="button" className="btn-danger btn-lg font-semibold" disabled={removeHall.isPending || !hallDeleteConfirmed} onClick={delHall}>Удалить</button>
          </div>
        }>
          <div className="space-y-3">
            <p className="text-sm text-text-secondary">Удалить зал «{hallToDelete.hall.name}»?</p>
            <DeleteNameField label="Введите название зала для подтверждения"
              value={hallToDelete.confirmation} disabled={removeHall.isPending}
              onChange={(confirmation) => setHallToDelete({ ...hallToDelete, confirmation })} />
          </div>
        </Modal>
      )}
      {editable && tableToDelete && (
        <Modal open kind="dialog" title="Удалить стол" onClose={() => !removeTable.isPending && setTableToDelete(null)} footer={
          <div className="grid grid-cols-2 gap-2">
            <button type="button" autoFocus className="btn-secondary btn-lg" disabled={removeTable.isPending}
              onClick={() => setTableToDelete(null)}>Отмена</button>
            <button type="button" className="btn-danger btn-lg font-semibold" disabled={removeTable.isPending}
              onClick={confirmTableDelete}>
              {removeTable.isPending ? 'Удаление…' : 'Удалить'}
            </button>
          </div>
        }>
          <div className="space-y-2 text-sm">
            <p className="text-text-primary">
              Удалить стол {tableToDelete.name ? `«${tableToDelete.name}»` : `№${tableToDelete.number}`}
              {tableToDeleteHall ? ` из зала «${tableToDeleteHall.name}»` : ''}?
            </p>
            <p className="text-text-muted">Стол исчезнет с кассы. История заказов сохранится.</p>
            {removeTable.error && <p role="alert" className="text-danger">{apiError(removeTable.error)}</p>}
          </div>
        </Modal>
      )}
      {editable && tableModal && (
        <TableEditor
          hall={halls.find(({ id }) => id === tableModal.hall.id) ?? tableModal.hall}
          table={tableModal.table}
          copy={tableModal.copy}
          onClose={() => setTableModal(null)}
        />
      )}
      {qrModal && (
        <TableQrModal table={qrModal.table} hallName={qrModal.hallName} onClose={() => setQrModal(null)} />
      )}
    </>
  );
}

function Chevron({ expanded }: { expanded: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 text-text-secondary transition-transform ${expanded ? 'rotate-180' : ''}`}
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function AdminTableBadge({ status }: { status: AdminTableItem['status'] }) {
  const tr = useT();
  if (status === 'free') {
    return (
      <span className="inline-flex items-center rounded-md bg-success/10 px-2 py-0.5 text-[12px] font-medium text-success">
        {tr('Свободен')}
      </span>
    );
  }
  if (status === 'ready') {
    return (
      <span className="inline-flex items-center rounded-md bg-primary/10 px-2 py-0.5 text-[12px] font-medium text-primary">
        {tr('Готов')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-md bg-orange-100 px-2 py-0.5 text-[12px] font-medium text-orange-600">
      {tr('Готовится')}
    </span>
  );
}

function HallModal({ hall, onClose }: { hall: AdminHall | null; onClose: () => void }) {
  const isEdit = !!hall;
  const { create, update } = useHallMutations();
  const push = useNotifications((s) => s.push);
  const [name, setName] = useState(hall?.name ?? '');
  const [isActive, setIsActive] = useState(hall?.isActive ?? true);
  const [tableDisplay, setTableDisplay] = useState(
    hall?.useFloorPlan == null ? 'inherit' : hall.useFloorPlan ? 'map' : 'buttons',
  );
  const [error, setError] = useState('');
  const pending = create.isPending || update.isPending;

  async function onSubmit() {
    setError('');
    if (!name.trim()) {
      setError('Укажите название');
      return;
    }
    try {
      const data = { name: name.trim(), useFloorPlan: tableDisplay === 'inherit' ? null : tableDisplay === 'map' };
      if (hall) await update.mutateAsync({ id: hall.id, ...data, isActive });
      else await create.mutateAsync(data);
      push({ message: isEdit ? 'Зал обновлён' : 'Зал добавлен', type: 'success', at: new Date().toISOString() });
      onClose();
    } catch (err) {
      setError(apiError(err));
    }
  }

  return (
    <Modal
      kind="sheet"
      open
      onClose={onClose}
      title={isEdit ? 'Изменить зал' : 'Новый зал'}
      footer={
        <button className="btn-primary btn-lg w-full font-semibold" disabled={pending} onClick={onSubmit}>
          {pending ? <Spinner /> : isEdit ? 'Сохранить' : 'Добавить'}
        </button>
      }
    >
      <div className="space-y-3">
        <Field label="Название зала">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Основной зал" />
        </Field>
        <Field label="Выбор стола на кассе">
          <Select
            ariaLabel="Выбор стола на кассе"
            value={tableDisplay}
            onChange={setTableDisplay}
            disabled={pending}
            options={[
              { value: 'inherit', label: 'По общей настройке' },
              { value: 'map', label: 'Карта зала' },
              { value: 'buttons', label: 'Обычные кнопки' },
            ]}
          />
        </Field>
        {isEdit && (
          <label className="flex items-center gap-2.5 text-sm text-text-secondary">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            Зал активен
          </label>
        )}
        {error && <p className="text-sm text-danger">{error}</p>}
      </div>
    </Modal>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-text-secondary">{label}</label>
      {children}
    </div>
  );
}
function IconBtn({
  children,
  onClick,
  title,
}: {
  children: React.ReactNode;
  onClick: () => void;
  title: string;
}) {
  return (
    <button type="button" onClick={onClick} aria-label={title} className="row-action-icon" data-tooltip={title} data-tooltip-tone="dark">
      {children}
    </button>
  );
}
