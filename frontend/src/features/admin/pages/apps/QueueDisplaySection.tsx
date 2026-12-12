import { SettingsGate, SettingsRow, SettingsSection } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import { useQrEditable, useQrNotify } from '../qr/useQrSettingsDraft';
import { WorkspaceHeaderActions, WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { AppInfoPage } from './AppInfoPage';
import type { AppKey } from './AppsPage';
import { queueDisplayLink, useQueueDisplayMutations, useQueueDisplayStatus, type QueueDisplayMode } from './queue-api';
import '../qr/qr-admin.css';

const MODES: { value: QueueDisplayMode; label: string; hint: string }[] = [
  { value: 'table', label: 'Номера столов', hint: 'Гость видит номер своего стола — для зала с посадкой.' },
  { value: 'number', label: 'Номера заказов', hint: 'Гость видит номер заказа из чека — для самовывоза и фудкорта.' },
];

/**
 * Приложение «Табло заказов»: экран «Готовятся / Готовы» для монитора в зале. Пока приложение
 * не подключено, вместо кабинета открывается его страница с кнопкой «Подключить».
 */
export function QueueDisplaySection({ onApps, onOpenApp }: {
  onApps: () => void;
  onOpenApp: (app: AppKey, justConnected?: boolean) => void;
}) {
  const t = useT();
  const editable = useQrEditable();
  const notify = useQrNotify();
  const status = useQueueDisplayStatus();
  const { setMode } = useQueueDisplayMutations();
  if (status.data && !status.data.connected) return <AppInfoPage app="queue" onBack={onApps} onOpen={onOpenApp} />;

  const link = queueDisplayLink(status.data?.code);
  const mode = status.data?.mode ?? 'table';

  function copy() {
    if (!link) return;
    navigator.clipboard?.writeText(link).then(
      () => notify.success(t('Ссылка скопирована')),
      () => notify.error(new Error(t('Не удалось скопировать'))),
    );
  }

  function choose(next: QueueDisplayMode) {
    if (!editable || next === mode || setMode.isPending) return;
    setMode.mutate(next, {
      onSuccess: () => notify.success(t(next === 'table' ? 'Табло показывает номера столов' : 'Табло показывает номера заказов')),
      onError: notify.error,
    });
  }

  return (
    <div className="qr-admin">
      <WorkspaceHeaderTitle>
        <div className="qr-head"><h1>{t('Табло заказов')}</h1></div>
      </WorkspaceHeaderTitle>
      {link && (
        <WorkspaceHeaderActions>
          <a className="qr-my-menu" href={link} target="_blank" rel="noopener noreferrer">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M14 4h6v6M20 4l-9 9M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
            </svg>
            {t('Открыть табло')}
          </a>
        </WorkspaceHeaderActions>
      )}
      <SettingsGate query={status}>
        {() => (
          <div className="settings-page settings-page--general">
            <SettingsSection
              title="Ссылка для монитора"
              intro={t('Откройте эту ссылку в браузере монитора или ТВ в зале. Вход не нужен: табло обновляется само и показывает заказы, которые готовятся и уже готовы.')}
            >
              <SettingsRow label="Ссылка" hint={t('Адрес короткий, чтобы его можно было набрать с пульта.')}>
                {link ? (
                  <div className="online-link">
                    <a href={link} target="_blank" rel="noopener noreferrer">{link.replace(/^https?:\/\//, '')}</a>
                    <button type="button" className="btn-primary btn-md" onClick={copy}>{t('Скопировать')}</button>
                  </div>
                ) : <span className="text-sm text-text-muted">{t('Ссылка появится через несколько секунд — обновите страницу.')}</span>}
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Что показывать">
              <SettingsRow label="Номера на табло" hint={t(MODES.find(({ value }) => value === mode)?.hint ?? '')}>
                <div className="flex max-w-sm rounded-lg bg-background p-1" role="radiogroup" aria-label={t('Номера на табло')}>
                  {MODES.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      role="radio"
                      aria-checked={mode === item.value}
                      disabled={!editable || setMode.isPending}
                      onClick={() => choose(item.value)}
                      className={`flex-1 rounded-md py-1.5 text-sm font-medium transition-colors ${mode === item.value
                        ? 'bg-card text-primary shadow-sm' : 'text-text-muted hover:text-text-secondary'}`}
                    >
                      {t(item.label)}
                    </button>
                  ))}
                </div>
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Голосовое объявление"
              intro={t('Табло может объявлять готовый заказ голосом. Нажмите на значок динамика на экране табло — браузер включает звук только после нажатия.')}>
              {null}
            </SettingsSection>
          </div>
        )}
      </SettingsGate>
    </div>
  );
}
