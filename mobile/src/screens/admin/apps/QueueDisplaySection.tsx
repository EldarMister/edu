// Port of PWA features/admin/pages/apps/QueueDisplaySection.tsx: the «Табло заказов» cabinet.
import React from 'react';
import { Clipboard, StyleSheet } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import type { AppKey } from '@/services/api/qrMenu';
import { queueDisplayLink, useQueueDisplayMutations, useQueueDisplayStatus, type QueueDisplayMode } from '@/services/api/queueDisplay';
import { CopyLink, HeaderOpenLink } from '../qr/qrUi';
import { useQrEditable, useQrNotify } from '../qr/useQrSettingsDraft';
import { WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { AppInfoPage } from './AppInfoPage';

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
    try {
      Clipboard.setString(link);
      notify.success(t('Ссылка скопирована'));
    } catch {
      notify.error(new Error(t('Не удалось скопировать')));
    }
  }

  function choose(next: QueueDisplayMode) {
    if (!editable || next === mode || setMode.isPending) return;
    setMode.mutate(next, {
      onSuccess: () => notify.success(t(next === 'table' ? 'Табло показывает номера столов' : 'Табло показывает номера заказов')),
      onError: notify.error,
    });
  }

  return (
    <View style={styles.page}>
      <WorkspaceHeaderTitle title={t('Табло заказов')} />
      {link ? <HeaderOpenLink label="Открыть табло" href={link} /> : null}
      <SettingsGate query={status}>
        {() => (
          <SettingsForm editable>
            <SettingsSection
              title="Ссылка для монитора"
              intro="Откройте эту ссылку в браузере монитора или ТВ в зале. Вход не нужен: табло обновляется само и показывает заказы, которые готовятся и уже готовы."
            >
              <SettingsRow label="Ссылка" hint="Адрес короткий, чтобы его можно было набрать с пульта.">
                {link ? <CopyLink link={link} onCopy={copy} />
                  : <Text style={styles.muted} translate>Ссылка появится через несколько секунд — обновите страницу.</Text>}
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Что показывать">
              <SettingsRow label="Номера на табло" hint={MODES.find(({ value }) => value === mode)?.hint ?? ''}>
                <View accessibilityRole="radiogroup" accessibilityLabel={t('Номера на табло')} style={styles.segmented}>
                  {MODES.map((item) => {
                    const active = mode === item.value;
                    return (
                      <FastPressable key={item.value} accessibilityRole="radio" accessibilityState={{ checked: active, disabled: !editable || setMode.isPending }}
                        disabled={!editable || setMode.isPending} onPress={() => choose(item.value)}
                        style={[styles.segment, active && styles.segmentActive, (!editable || setMode.isPending) && styles.segmentDisabled]}>
                        <Text style={[styles.segmentLabel, active && styles.segmentLabelActive]} translate>{item.label}</Text>
                      </FastPressable>
                    );
                  })}
                </View>
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Голосовое объявление"
              intro="Табло может объявлять готовый заказ голосом. Нажмите на значок динамика на экране табло — браузер включает звук только после нажатия.">
              {null}
            </SettingsSection>
          </SettingsForm>
        )}
      </SettingsGate>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  muted: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  segmented: { flexDirection: 'row', maxWidth: 384, padding: 4, borderRadius: 8, backgroundColor: colors.background },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, borderRadius: 6 },
  segmentActive: { backgroundColor: colors.white, elevation: 1, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } },
  segmentDisabled: { opacity: 0.6 },
  segmentLabel: { color: colors.textMuted, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  segmentLabelActive: { color: colors.primary },
});
