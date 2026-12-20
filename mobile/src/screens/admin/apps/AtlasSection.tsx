// Port of PWA features/admin/pages/apps/AtlasSection.tsx: the «Atlas» cabinet of the «Приложения» section.
import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { SlidingTabs } from '@/components/SlidingTabs';
import { Button, Toggle } from '@/components/ui';
import {
  SettingsForm, SettingsGate, SettingsHint, SettingsRow, SettingsSection, settingsStyles,
} from '@/features/settings/SettingsLayout';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, spacing } from '@/theme';
import {
  atlasHoursLines, atlasPaymentsLabel, atlasTabs, downloadAtlasMenu, useAtlasMutations, useAtlasRestaurant, useAtlasStatus,
  type AtlasMenuStats, type AtlasStatus, type AtlasView,
} from '@/services/api/atlas';
import { QrEmpty } from '../qr/qrUi';
import { useQrNotify } from '../qr/useQrSettingsDraft';
import { AtlasAnalytics } from './AtlasAnalytics';
import { AtlasOrders } from './AtlasOrders';
import { AtlasState, AutoGrid } from './atlasUi';

const when = (iso: string | null | undefined) => (iso
  ? new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : null);

/**
 * Приложение «Atlas»: доставка еды. Меню и наличие блюд транслируются из EDU POS в Atlas,
 * заказы доставки приходят сюда, уходят на кухню, а готовность возвращается в Atlas — к курьеру.
 * Пока приложение не подключено, вместо кабинета открывается его страница с кнопкой «Подключить».
 */
export function AtlasSection({ view, onView, onInfo, infoPage }: {
  view: AtlasView;
  onView: (view: AtlasView) => void;
  /** Страница «О приложении» — там же приложение отключают. */
  onInfo: () => void;
  /**
   * PWA: пока Atlas не подключён, кабинет показывает страницу «О приложении» (AppInfoPage app="atlas").
   * Без неё — короткая заглушка с той же кнопкой «Подключить» и окном ключа.
   */
  infoPage?: React.ReactNode;
}) {
  const t = useT();
  const { canSection } = usePermissions();
  const canMenu = canSection('menu');
  const tabs = atlasTabs(canMenu, canSection('orders'));
  const status = useAtlasStatus();
  if (status.data && !status.data.connected) {
    return canMenu
      ? <>{infoPage ?? <AtlasNotConnected onConnected={() => onView('menu')} />}</>
      : <QrEmpty title="Atlas не подключён" text="Подключить приложение может сотрудник с доступом к разделу «Меню»." />;
  }
  const current = tabs.find((tab) => tab.key === view)?.key ?? tabs[0]?.key;
  const newOrders = status.data?.newOrders ?? 0;

  return (
    <View style={styles.page}>
      <View style={styles.tabs}>
        <SlidingTabs
          label={t('Разделы приложения Atlas')}
          items={tabs.map((tab) => ({
            key: tab.key,
            label: tab.label,
            accessory: tab.key === 'orders' && newOrders > 0
              ? <View style={styles.badge}><Text style={styles.badgeText}>{newOrders}</Text></View> : null,
          }))}
          value={current ?? null}
          onChange={onView}
          scroll={{ style: styles.tabsFrame }}
          gap={20}
          pillStyle={styles.tabsBar}
          itemStyle={() => styles.tab}
          textStyle={(active) => [styles.tabText, active && styles.tabTextActive]}
        />
      </View>
      <View style={styles.body}>
        <SettingsGate query={status}>
          {() => status.data ? (
            <>
              {current === 'orders' && <AtlasOrders status={status.data} />}
              {current === 'menu' && <AtlasMenu status={status.data} />}
              {current === 'analytics' && <AtlasAnalytics />}
              {current === 'settings' && <AtlasSettings status={status.data} onInfo={onInfo} />}
            </>
          ) : null}
        </SettingsGate>
      </View>
    </View>
  );
}

const MENU_STATS: { key: keyof Omit<AtlasMenuStats, 'warnings'>; label: string }[] = [
  { key: 'dishes', label: 'Блюд' },
  { key: 'categories', label: 'Категорий' },
  { key: 'variants', label: 'Порций и вариантов' },
  { key: 'modifiers', label: 'Модификаторов' },
  { key: 'photos', label: 'С фото' },
  { key: 'discounts', label: 'Со скидкой' },
  { key: 'unavailable', label: 'Сейчас недоступны' },
];

/** «Меню»: что и когда ушло в Atlas. Меню транслируется само; здесь — состояние, повтор и выгрузка файлом. */
function AtlasMenu({ status }: { status: AtlasStatus }) {
  const t = useT();
  const { canEditSection } = usePermissions();
  const editable = canEditSection('menu');
  const notify = useQrNotify();
  const { syncMenu } = useAtlasMutations();
  const [exporting, setExporting] = useState(false);
  const menu = status.menu;
  const stats = menu?.stats ?? null;
  const warnings = stats?.warnings ?? [];

  function exportMenu() {
    setExporting(true);
    downloadAtlasMenu(t('Скачать меню файлом')).then(
      () => notify.success(t('Меню сохранено в файл')),
      // «Экспорт файлов недоступен…» comes from the phone, not from the server: it is translated here.
      (error: unknown) => notify.error(error instanceof Error && !('isAxiosError' in error) ? new Error(t(error.message)) : error),
    ).finally(() => setExporting(false));
  }

  // The PWA page has no read-only note: the buttons themselves follow the rights.
  return (
    <SettingsForm editable>
      <SettingsSection
        title="Трансляция меню"
        intro="Меню в Atlas ведётся из EDU POS. Категории, блюда, цены, порции, модификаторы и фото отправляются в Atlas сами — через несколько секунд после изменения. Менять меню в кабинете кафе Atlas, пока приложение подключено, нельзя."
      >
        <SettingsRow label="Состояние">
          {menu?.error ? (
            <AtlasState tone="danger" alert>{`${t('Меню не отправлено')}: ${menu.error}`}</AtlasState>
          ) : menu?.syncedAt ? (
            <AtlasState tone="success">{t('Меню в Atlas совпадает с EDU POS')}</AtlasState>
          ) : (
            <AtlasState>{t('Меню ещё не отправлялось')}</AtlasState>
          )}
          {menu?.syncedAt ? <SettingsHint>{`${t('Последняя отправка')}: ${when(menu.syncedAt)}`}</SettingsHint> : null}
        </SettingsRow>
        {stats ? (
          <SettingsRow label="Отправлено в Atlas">
            <AutoGrid min={150} gap={8}>
              {MENU_STATS.map(({ key, label }) => (
                <View key={key} style={styles.stat}>
                  <Text style={styles.statLabel} translate>{label}</Text>
                  <Text style={styles.statValue}>{(stats[key] ?? 0).toLocaleString('ru-RU')}</Text>
                </View>
              ))}
            </AutoGrid>
          </SettingsRow>
        ) : null}
        {warnings.length > 0 ? (
          <SettingsRow label="Замечания" hint="Эти блюда ушли в Atlas не полностью или не ушли. Исправьте их в разделе «Меню» — трансляция повторится сама.">
            <View style={styles.warnings}>
              {warnings.map((warning) => (
                <View key={warning} style={styles.warning}>
                  <Text style={styles.warningDot}>•</Text>
                  <Text style={styles.warningText}>{warning}</Text>
                </View>
              ))}
            </View>
          </SettingsRow>
        ) : null}
        <SettingsRow>
          <View style={settingsStyles.buttons}>
            <Button title={syncMenu.isPending ? 'Отправляем…' : 'Отправить меню сейчас'} size="md" style={settingsStyles.button}
              disabled={!editable || syncMenu.isPending}
              onPress={() => syncMenu.mutate(undefined, { onSuccess: () => notify.success(t('Меню отправлено в Atlas')), onError: notify.error })} />
            <Button title={exporting ? 'Готовим файл…' : 'Скачать меню файлом'} variant="secondary" size="md" style={settingsStyles.button}
              disabled={exporting} onPress={exportMenu} />
          </View>
          <SettingsHint>Файл — то же меню в формате импорта Atlas (JSON). Он пригодится, чтобы перенести меню вручную.</SettingsHint>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection
        title="Наличие блюд"
        intro="Блюдо показывается в Atlas как недоступное, когда оно в стоп-листе EDU POS или закончилось на складе. Когда блюдо возвращается в продажу, оно снова доступно в Atlas. Обычно это занимает несколько секунд."
      >
        {null}
      </SettingsSection>

      <SettingsSection
        title="Цены и видимость в Atlas"
        intro="В EDU POS для этих заказов заведён источник «Atlas». В карточке блюда, в блоке «Настройки цен и отображение для заведений», для него можно задать отдельную цену или скрыть блюдо из Atlas. Скидка на блюдо передаётся уже в цене: клиент видит старую и новую цену."
      >
        {null}
      </SettingsSection>
    </SettingsForm>
  );
}

const DISPATCH_LABEL: Record<string, string> = {
  MANUAL: 'Вручную — кнопкой «Вызвать курьера Atlas» в заказе',
  ON_READY: 'Автоматически, когда заказ готов',
  BEFORE_READY: 'Автоматически, заранее — чтобы курьер приехал к готовности',
};

/** «Настройки»: с каким кафе Atlas связаны, автоприём и время приготовления по умолчанию. */
function AtlasSettings({ status, onInfo }: { status: AtlasStatus; onInfo: () => void }) {
  const t = useT();
  const { canEditSection } = usePermissions();
  const editable = canEditSection('menu');
  const notify = useQrNotify();
  const restaurant = useAtlasRestaurant();
  const { settings } = useAtlasMutations();
  const saved = status.defaultPrepMinutes ?? 20;
  const [prep, setPrep] = useState(String(saved));
  useEffect(() => setPrep(String(saved)), [saved]);
  const prepValue = Number(prep);
  const prepValid = Number.isInteger(prepValue) && prepValue >= 1 && prepValue <= 240;
  const data = restaurant.data;

  return (
    <SettingsForm editable>
      <SettingsSection title="Связь с Atlas">
        <SettingsRow label="Кафе в Atlas" hint={data?.address || undefined}>
          <AtlasState>{data?.name ?? status.restaurant?.name}</AtlasState>
        </SettingsRow>
        <SettingsRow label="Ключ" hint="Ключ хранится в зашифрованном виде. Чтобы сменить кафе или ключ, отключите приложение и подключите заново.">
          <AtlasState mono>{status.keyPrefix}…</AtlasState>
        </SettingsRow>
        {status.connectedAt ? (
          <SettingsRow label="Подключено">
            <AtlasState>{when(status.connectedAt)}</AtlasState>
          </SettingsRow>
        ) : null}
        {restaurant.isError ? (
          <SettingsRow label="Состояние">
            <AtlasState tone="danger" alert>{t('Atlas сейчас не отвечает. Заказы и меню обновятся, когда связь восстановится.')}</AtlasState>
          </SettingsRow>
        ) : null}
      </SettingsSection>

      <SettingsSection title="Приём заказов">
        <SettingsRow label="Автоприём" toggle
          hint="Новые заказы принимаются сами и сразу уходят на кухню. Заказы с переводом по QR всё равно ждут, пока менеджер подтвердит оплату.">
          <Toggle
            checked={!!status.autoAccept}
            disabled={!editable || settings.isPending}
            accessibilityLabel={t('Автоприём')}
            onChange={(autoAccept) => settings.mutate({ autoAccept }, {
              onSuccess: () => notify.success(t(autoAccept ? 'Автоприём включён' : 'Автоприём выключен')),
              onError: notify.error,
            })}
          />
        </SettingsRow>
        <SettingsRow label="Время приготовления, мин" hint="Подставляется при приёме заказа и используется при автоприёме. От 1 до 240 минут.">
          <View style={settingsStyles.inline}>
            <TextInput accessibilityLabel="Время приготовления, мин" style={[settingsStyles.input, styles.prep, !prepValid && settingsStyles.invalid]}
              keyboardType="number-pad" value={prep} editable={editable} maxLength={3}
              onChangeText={(value) => setPrep(value.replace(/\D/g, '').slice(0, 3))} />
            <Button title="Сохранить" size="md" style={settingsStyles.button}
              disabled={!editable || !prepValid || prepValue === saved || settings.isPending}
              onPress={() => settings.mutate({ defaultPrepMinutes: prepValue }, { onSuccess: () => notify.success(t('Время приготовления сохранено')), onError: notify.error })} />
          </View>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Курьер">
        <SettingsRow label="Вызов курьера Atlas" hint="Меняется в кабинете кафе Atlas: «Настройки» → «Доставка».">
          <AtlasState>{data ? t(DISPATCH_LABEL[data.courierDispatch] ?? data.courierDispatch) : '—'}</AtlasState>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Время работы">
        <SettingsRow label="Время работы в Atlas"
          hint="Вне этого времени кафе в Atlas закрыто и заказы не приходят. Меняется в кабинете кафе Atlas: «Настройки» → «Время работы».">
          <AtlasState>
            {!data ? '—' : !data.hours?.days ? t('Заказы принимаются в любое время') : atlasHoursLines(data.hours.days, t).join('\n')}
          </AtlasState>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Оплата">
        <SettingsRow label="Способы оплаты в Atlas" hint="Меняются в кабинете кафе Atlas: «Настройки» → «Оплата».">
          <AtlasState>{data ? t(atlasPaymentsLabel(data)) : '—'}</AtlasState>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Отключение" intro="Отключить приложение можно на его странице. История заказов и аналитика сохранятся.">
        <SettingsRow>
          <View style={settingsStyles.buttons}>
            <Button title="Открыть страницу приложения" variant="secondary" size="md" style={settingsStyles.button} onPress={onInfo} />
          </View>
        </SettingsRow>
      </SettingsSection>
    </SettingsForm>
  );
}

/** Stand-in for the «О приложении» page while it is not passed in: the same «Подключить» and key dialog. */
function AtlasNotConnected({ onConnected }: { onConnected: () => void }) {
  const editable = usePermissions().canEditSection('menu');
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.offline}>
      <QrEmpty title="Atlas не подключён" text="В кабинете кафе Atlas откройте «Настройки» → «EDU POS» и нажмите «Создать ключ». Ключ показывается один раз — скопируйте его." />
      <Button title="Подключить" size="md" style={settingsStyles.button} disabled={!editable} onPress={() => setOpen(true)} />
      {!editable ? <Text style={styles.offlineNote} translate>Подключить приложение может сотрудник с правом изменять раздел «Меню».</Text> : null}
      <AtlasConnectDialog visible={open} onClose={() => setOpen(false)} onConnected={() => { setOpen(false); onConnected(); }} />
    </View>
  );
}

/**
 * PWA AppInfoPage, окно «Подключить Atlas»: Atlas подключается ключом кафе из его кабинета.
 * Ошибка ключа остаётся в окне: по всплывающему сообщению её не успеть прочитать.
 */
export function AtlasConnectDialog({ visible, onClose, onConnected }: { visible: boolean; onClose: () => void; onConnected: () => void }) {
  const t = useT();
  const notify = useQrNotify();
  const { connect } = useAtlasMutations();
  const [key, setKey] = useState('');
  const [keyError, setKeyError] = useState<string | null>(null);
  const connecting = connect.isPending;
  const ready = key.trim().length >= 20 && !connecting;
  useEffect(() => { if (visible) setKeyError(null); }, [visible]);

  function submit() {
    if (!ready) return;
    setKeyError(null);
    connect.mutate(key.trim(), {
      onSuccess: () => {
        setKey('');
        notify.success(t('Atlas подключён'));
        onConnected();
      },
      onError: (error) => setKeyError(apiError(error)),
    });
  }

  return (
    <BottomSheet modal={448} visible={visible} onClose={onClose} title={t('Подключить Atlas')}
      footer={
        <View style={styles.dialogFooter}>
          <Button title="Отмена" variant="secondary" size="md" style={settingsStyles.button} onPress={onClose} />
          <Button title={connecting ? 'Подключаем…' : 'Подключить'} size="md" style={settingsStyles.button} disabled={!ready} onPress={submit} />
        </View>
      }>
      <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.dialog}>
        <Text style={styles.dialogText} translate>В кабинете кафе Atlas откройте «Настройки» → «EDU POS», нажмите «Создать ключ» и вставьте его сюда.</Text>
        <Text style={styles.fieldLabel} translate>Ключ кафе Atlas</Text>
        <TextInput accessibilityLabel="Ключ кафе Atlas" style={[settingsStyles.input, styles.keyInput, keyError ? settingsStyles.invalid : null]}
          value={key} onChangeText={(value) => { setKey(value); setKeyError(null); }} placeholder="atlaspos_…"
          autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false} autoFocus
          returnKeyType="done" onSubmitEditing={submit} />
        {keyError ? <Text accessibilityRole="alert" style={styles.keyError}>{keyError}</Text> : null}
        <Text style={styles.dialogMuted} translate>
          Меню из EDU POS сразу отправится в Atlas и заменит меню, которое там было. Пока приложение подключено, меню в Atlas меняется только через EDU POS.
        </Text>
      </SheetScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  tabs: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.card },
  tabsFrame: { flexGrow: 0, borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, paddingVertical: 8, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabText: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textSecondary },
  tabTextActive: { color: colors.primary },
  tabsBar: { borderBottomWidth: 2, borderBottomColor: colors.primary },
  // PWA .atlas-tab-badge: red with white digits.
  badge: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.danger },
  badgeText: { fontSize: 11, lineHeight: 13, fontWeight: '600', color: colors.white, fontVariant: ['tabular-nums'] },
  body: { flex: 1 },

  stat: { paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.card },
  statLabel: { color: colors.textMuted, fontSize: 12.5, lineHeight: 17 },
  statValue: { marginTop: 2, color: colors.textPrimary, fontSize: 20, lineHeight: 26, fontWeight: '600', fontVariant: ['tabular-nums'] },
  warnings: { gap: 4, paddingTop: 8 },
  warning: { flexDirection: 'row' },
  warningDot: { width: 14, color: colors.warning, fontSize: 14, lineHeight: 20 },
  warningText: { flex: 1, color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  prep: { width: 120 },

  offline: { flex: 1, alignItems: 'center', paddingHorizontal: 16, gap: 12, backgroundColor: colors.card },
  offlineNote: { maxWidth: 420, color: colors.textMuted, fontSize: 13, lineHeight: 19, textAlign: 'center' },

  dialog: { gap: 12, paddingBottom: 8 },
  dialogText: { color: colors.textSecondary, fontSize: 14, lineHeight: 24 },
  dialogMuted: { color: colors.textMuted, fontSize: 14, lineHeight: 24 },
  dialogFooter: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  fieldLabel: { color: colors.textPrimary, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  keyInput: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  keyError: { color: colors.danger, fontSize: 14, lineHeight: 24 },
});
