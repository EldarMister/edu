import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import { platformApi } from './api';

type AppPlatform = 'ios' | 'android';
interface AppRelease {
  platform: AppPlatform;
  latestVersion: string | null;
  minVersion: string | null;
  storeUrl: string | null;
  notes: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
  defaultStoreUrl: string;
  store: { version: string; url: string | null; checkedAt: string } | null;
}
type Form = { latestVersion: string; minVersion: string; storeUrl: string; notes: string };

const KEY = ['platform', 'app-releases'];
const RELEASE_VERSION = /^[1-9]\d?\.\d\.\d$/;

/** Версии идут счётчиком из трёх цифр: 2.0.9 → 2.1.0, 2.9.9 → 3.0.0. */
function nextVersion(version: string) {
  if (!RELEASE_VERSION.test(version)) return null;
  const [major, minor, patch] = version.split('.').map(Number);
  if (patch < 9) return `${major}.${minor}.${patch + 1}`;
  if (minor < 9) return `${major}.${minor + 1}.0`;
  return `${major + 1}.0.0`;
}
const TITLE: Record<AppPlatform, string> = { ios: 'iPhone · App Store', android: 'Android · Google Play' };

/** Версии мобильного приложения: по ним приложение предлагает обновиться или не пускает работать на старой версии. */
export function AppReleasesPage() {
  const query = useQuery({ queryKey: KEY, queryFn: async () => (await platformApi.get<AppRelease[]>('/platform/app-releases')).data });
  if (query.isLoading) return <div className="flex justify-center py-16 text-primary"><Spinner className="h-7 w-7" /></div>;
  if (query.error) return <div className="rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-sm text-danger">{apiError(query.error)}</div>;
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-text-primary">Версии приложения</h2>
        <p className="mt-1 text-sm text-text-muted">
          Приложение сравнивает свою версию с этими при запуске. Ниже последней — предлагает обновиться (можно отложить).
          Ниже минимальной — не пускает работать, пока не обновят. Пустое поле — проверка выключена.
        </p>
      </div>
      {query.data?.map((release) => <ReleaseCard key={release.platform} release={release} />)}
    </div>
  );
}

function formOf(release: AppRelease): Form {
  return { latestVersion: release.latestVersion ?? '', minVersion: release.minVersion ?? '', storeUrl: release.storeUrl ?? '', notes: release.notes ?? '' };
}

function ReleaseCard({ release }: { release: AppRelease }) {
  const queryClient = useQueryClient();
  const push = useNotifications((state) => state.push);
  const [form, setForm] = useState<Form>(() => formOf(release));
  useEffect(() => setForm(formOf(release)), [release]);
  const set = (key: keyof Form, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const save = useMutation({
    mutationFn: async () => (await platformApi.put<AppRelease>(`/platform/app-releases/${release.platform}`, form)).data,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: KEY });
      push({ message: 'Версии сохранены', type: 'success', at: new Date().toISOString() });
    },
  });
  const changed = JSON.stringify(form) !== JSON.stringify(formOf(release));
  // Следующая от последней известной: сохранённой или (для iPhone) той, что уже в App Store.
  const known = [release.latestVersion, release.store?.version].filter((value): value is string => !!value && RELEASE_VERSION.test(value))
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true })).pop();
  const next = known ? nextVersion(known) : null;
  return (
    <section className="card p-5" aria-label={TITLE[release.platform]}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[15px] font-semibold text-text-primary">{TITLE[release.platform]}</h3>
        {release.updatedAt && (
          <span className="text-xs text-text-muted">
            Изменено {new Date(release.updatedAt).toLocaleString('ru-RU')}{release.updatedBy ? ` · ${release.updatedBy}` : ''}
          </span>
        )}
      </div>
      {release.platform === 'ios' && (
        <p className="mt-2 text-sm text-text-secondary">
          {release.store
            ? <>Сейчас в App Store: <b>{release.store.version}</b>. Если она новее последней версии ниже, приложение сразу предложит её.</>
            : 'App Store сейчас не ответил — используется только последняя версия ниже.'}
        </p>
      )}
      {release.platform === 'android' && (
        <p className="mt-2 text-sm text-text-secondary">
          Google Play не сообщает вышедшую версию — впишите её, когда сборка станет доступна в Play (в том числе в закрытом тестировании).
        </p>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Последняя версия" hint="Три цифры, как version в app.json: 2.0.9 → 2.1.0, 2.9.9 → 3.0.0">
          <div className="flex gap-2">
            <input className="input min-w-0 flex-1" value={form.latestVersion} inputMode="decimal" placeholder={next ?? '2.0.1'}
              onChange={(event) => set('latestVersion', event.target.value)} />
            {next && form.latestVersion !== next && (
              <button type="button" className="btn-secondary btn-md shrink-0" onClick={() => set('latestVersion', next)}>
                Следующая: {next}
              </button>
            )}
          </div>
        </Field>
        <Field label="Минимальная версия" hint="Старее неё приложение не работает">
          <input className="input" value={form.minVersion} inputMode="decimal" placeholder="Не требуется"
            onChange={(event) => set('minVersion', event.target.value)} />
        </Field>
        <Field label="Ссылка на стор" hint="Пусто — стандартная ссылка" wide>
          <input className="input" value={form.storeUrl} placeholder={release.defaultStoreUrl}
            onChange={(event) => set('storeUrl', event.target.value)} />
        </Field>
        <Field label="Что нового" hint="Покажем в окне обновления" wide>
          <textarea className="input min-h-[84px] py-2" value={form.notes} maxLength={2000}
            placeholder="Например: возврат упаковки на склад, исправления в заказах"
            onChange={(event) => set('notes', event.target.value)} />
        </Field>
      </div>
      {save.error && <p role="alert" className="mt-3 text-sm text-danger">{apiError(save.error)}</p>}
      <div className="mt-4 flex justify-end gap-2">
        {changed && (
          <button type="button" className="btn-secondary btn-md" disabled={save.isPending} onClick={() => setForm(formOf(release))}>
            Отменить
          </button>
        )}
        <button type="button" className="btn-primary btn-md" disabled={!changed || save.isPending} onClick={() => save.mutate()}>
          Сохранить
        </button>
      </div>
    </section>
  );
}

function Field({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <label className={`block ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="mb-1 block text-xs text-text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-text-light">{hint}</span>}
    </label>
  );
}
