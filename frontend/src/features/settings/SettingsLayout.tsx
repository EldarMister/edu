import {
  Children, cloneElement, isValidElement, useId, useRef, useState,
  type FormEvent, type ReactNode,
} from 'react';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { Switch } from '@/components/Switch';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { WorkspacePending } from '../admin/components/WorkspacePending';
import { useAdminSettings, useUpdateSettings, type Settings, type SettingsInput } from './api';
import './settings.css';

/** Settings page frame: read-only note, the sections and a pinned «Сохранить» bar (Poster layout). */
export function SettingsForm({ children, className, editable, dirty, saving = false, canSave = true, onSave, error }: {
  children: ReactNode;
  className?: string;
  editable: boolean;
  /** Pages whose settings all save instantly pass undefined and get no save bar. */
  dirty?: boolean;
  saving?: boolean;
  canSave?: boolean;
  onSave?: () => unknown;
  error?: string;
}) {
  const t = useT();
  const withFooter = editable && dirty !== undefined && !!onSave;
  return <form className={className ? `settings-page ${className}` : 'settings-page'} noValidate onSubmit={(event: FormEvent) => {
    event.preventDefault();
    if (withFooter && dirty && canSave && !saving) void onSave();
  }}>
    {!editable && <p className="settings-readonly">{t('Настройки доступны только для просмотра.')}</p>}
    <fieldset disabled={!editable}>
      {children}
      {error && <p role="alert" className="settings-hint" data-tone="danger">{error}</p>}
    </fieldset>
    {withFooter && <div className="settings-footer">
      <button type="submit" className="btn-primary btn-md" disabled={!dirty || !canSave || saving}>
        {saving ? t('Сохраняем…') : t('Сохранить')}
      </button>
      <span className="settings-footer-status" data-dirty={dirty} role="status">
        {dirty ? t('Есть несохранённые изменения') : t('Все изменения сохранены')}
      </span>
    </div>}
  </form>;
}

export function SettingsSection({ title, intro, children, id }: {
  title?: string;
  intro?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  const t = useT();
  const headingId = useId();
  return <section id={id} className="settings-section" aria-labelledby={title ? headingId : undefined}>
    {title && <h2 id={headingId} className="settings-section-title">{t(title)}</h2>}
    {intro && <p className="settings-section-intro">{intro}</p>}
    {children}
  </section>;
}

/** One Poster row: the label on the left, the control and its grey hint on the right.
 *  A plain input, select or textarea child is bound to the label, so a click on the label focuses it. */
export function SettingsRow({ label, hint, hintTone, children, toggle = false }: {
  label?: string;
  hint?: ReactNode;
  hintTone?: 'warning' | 'danger' | 'success';
  children: ReactNode;
  /** A row whose control is a single switch: on phones the switch stays beside the label. */
  toggle?: boolean;
}) {
  const t = useT();
  const labelId = useId();
  const controlId = useId();
  const name = label ? t(label) : undefined;
  let bound = false;
  const controls = Children.map(children, (child) => {
    if (name && !bound && isValidElement<{ id?: string; 'aria-label'?: string; 'aria-labelledby'?: string }>(child)
      && typeof child.type === 'string' && ['input', 'textarea', 'select'].includes(child.type)
      && !child.props['aria-label'] && !child.props['aria-labelledby'] && !child.props.id) {
      bound = true;
      return cloneElement(child, { id: controlId });
    }
    return child;
  });
  return <div className={`settings-row${toggle ? ' settings-row--toggle' : ''}`}
    role={name && !bound ? 'group' : undefined} aria-labelledby={name && !bound ? labelId : undefined}>
    {bound ? <label id={labelId} htmlFor={controlId} className="settings-row-label">{name}</label>
      : <div id={labelId} className="settings-row-label">{name}</div>}
    <div className="settings-row-control">
      {controls}
      {hint && <p className="settings-hint" data-tone={hintTone}>{hint}</p>}
    </div>
  </div>;
}

export function SettingsCheck({ label, hint, checked, onChange, disabled }: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const t = useT();
  return <label className="settings-check">
    <input type="checkbox" checked={checked} disabled={disabled} aria-label={t(label)}
      onChange={(event) => onChange(event.target.checked)} />
    <span>
      {t(label)}
      {hint && <span className="settings-check-hint">{hint}</span>}
    </span>
  </label>;
}

/** Независимая настройка «вкл / выкл»: тумблер слева от подписи. Выбор из списка остаётся на SettingsCheck. */
export function SettingsSwitch({ label, hint, checked, onChange, disabled }: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const t = useT();
  return <Switch className="settings-switch" checked={checked} disabled={disabled} ariaLabel={t(label)} onChange={onChange}>
    {t(label)}
    {hint && <span className="settings-check-hint">{hint}</span>}
  </Switch>;
}

export function SettingsChecks({ children }: { children: ReactNode }) {
  return <div className="settings-checks">{children}</div>;
}

export function SettingsLoadError({ error }: { error: unknown }) {
  return <p role="alert" className="rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-sm text-danger">{apiError(error)}</p>;
}

function sameValue(left: unknown, right: unknown) {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Draft of the /admin/settings fields shown on one settings page.
 * Only the fields that differ from the saved settings are sent, so pages never overwrite each other.
 */
export function useSettingsDraft<F extends object>({ read, patch, validate }: {
  read: (data: Settings) => F;
  /** Turns the changed fields into the request body; returns null while a value is invalid. */
  patch?: (changes: Partial<F>, data: Settings) => SettingsInput | null;
  /** Rejects an edit with a message (for example, no payment method left). */
  validate?: (next: F) => string | null;
}) {
  const t = useT();
  const { canEditSection } = usePermissions();
  const editable = canEditSection('settings');
  const settings = useAdminSettings();
  const update = useUpdateSettings();
  const push = useNotifications((state) => state.push);
  const [draft, setDraft] = useState<F | null>(null);
  const version = useRef(0);
  const baseline = settings.data ? read(settings.data) : null;
  const form = draft ?? baseline;
  const changes: Partial<F> = {};
  if (draft && baseline) {
    for (const key of Object.keys(draft) as (keyof F)[]) {
      if (!sameValue(draft[key], baseline[key])) changes[key] = draft[key];
    }
  }
  const changed = Object.keys(changes).length > 0;
  const dirty = draft !== null && (update.isPending || changed);
  const body = settings.data && changed ? (patch ? patch(changes, settings.data) : changes as SettingsInput) : null;
  const valid = !changed || body !== null;

  async function save() {
    if (!editable || !dirty || !draft || update.isPending || !body) return false;
    const current = version.current;
    try {
      await update.mutateAsync(body);
      if (version.current !== current) return false;
      setDraft((latest) => latest === draft ? null : latest);
      push({ message: t('Настройки сохранены'), type: 'success', at: new Date().toISOString() });
      return true;
    } catch (failure) {
      push({ message: apiError(failure), type: 'error', at: new Date().toISOString() });
      return false;
    }
  }
  useEditorDirty(editable && dirty, save);

  // Async callers (geolocation) must build on the latest draft, not on the render they started in.
  const latest = useRef(form);
  latest.current = form;
  function edit(change: (current: F) => F) {
    if (!latest.current) return;
    const next = change(latest.current);
    const problem = validate?.(next);
    if (problem) {
      push({ message: t(problem), type: 'error', at: new Date().toISOString() });
      return;
    }
    version.current++;
    latest.current = next;
    setDraft(next);
  }
  function set<K extends keyof F>(key: K, value: F[K]) {
    edit((current) => ({ ...current, [key]: value }));
  }

  return {
    settings, data: settings.data, form, set, edit, dirty, valid, save, editable,
    saving: update.isPending,
  };
}

/** Loading and error states shared by the settings pages. */
export function SettingsGate({ query, children }: {
  query: { isPending: boolean; isError: boolean; error: unknown; data?: unknown };
  children: () => ReactNode;
}) {
  if (query.isPending) return <WorkspacePending />;
  if (query.isError || !query.data) return <SettingsLoadError error={query.error} />;
  return <>{children()}</>;
}
