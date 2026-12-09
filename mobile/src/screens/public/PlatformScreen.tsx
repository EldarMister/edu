import { ActivityIndicator, RefreshControl, ScrollView, View, SafeAreaView } from '@/components/themed';
import { BrandLogo } from '@/components/BrandLogo';
import React from 'react';
import { Platform, StyleSheet, useWindowDimensions, type StyleProp, type TextInputInstance as NativeTextInput, type TextInputProps, type ViewStyle } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { Button, Loading } from '@/components/ui';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { ScreenTransition } from '@/components/ScreenTransition';
import { DateField } from '@/components/DateField';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { usePlatformAuth } from '@/store/platformAuth';
import { useNotifications } from '@/store/notifications';
import {
  useCafeStaff, useCafes, useCleanupCafe, useCreateCafe, useDeleteCafe, useDeleteStaff, useHealth, useMemory,
  usePlatformLogin, useResumeCafe, useSetStaffActive, useSuspendCafe, useUpdateSubscription,
  useAppReleases, useSaveAppRelease,
  type AppHealth, type AppPlatform, type AppRelease, type AppReleaseForm, type CleanupScope, type PlatformCafe,
} from '@/services/api/platform';
import { cardShadow, colors, fontSize, radius, spacing } from '@/theme';

type Tab = 'cafes' | 'monitoring' | 'app' | 'settings';
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('ru-RU') : '—');
const isExpired = (iso: string | null) => !!iso && new Date(iso).getTime() < Date.now();
const notify = (message: string, type: 'success' | 'error' | 'danger') =>
  useNotifications.getState().push({ message, type, at: new Date().toISOString() });

/** Платформенная панель супер-админа — порт PWA features/platform (PlatformApp). */
export function PlatformScreen() {
  const token = usePlatformAuth((state) => state.token);
  const hydrated = usePlatformAuth((state) => state.hydrated);
  if (hydrated && token) {
    return <SafeAreaView style={[styles.screen, styles.headerInset]} edges={['top']}>
      <SafeAreaView style={styles.screen} edges={['left', 'right', 'bottom']}><PlatformDashboard /></SafeAreaView>
    </SafeAreaView>;
  }
  return <SafeAreaView style={styles.screen}>
    {!hydrated ? <Loading /> : <PlatformLogin />}
  </SafeAreaView>;
}

function PlatformLogin() {
  const navigation = useNavigation();
  const t = useT();
  const login = usePlatformLogin();
  const [form, setForm] = React.useState({ login: '', password: '' });
  const passwordRef = React.useRef<NativeTextInput>(null);
  const [error, setError] = React.useState<string | null>(null);
  const submit = async () => {
    setError(null);
    try {
      const res = await login.mutateAsync(form);
      usePlatformAuth.getState().setSession(res.accessToken, res.admin);
    } catch (e) { setError(apiError(e)); }
  };
  return <>
    <FastPressable style={styles.loginBack} accessibilityLabel="Назад" hitSlop={12}
      onPress={() => navigation.canGoBack() ? navigation.goBack() : navigation.navigate('PublicHome' as never)}>
      <PwaIcon name="chevronLeft" size={22} color={colors.textMuted} />
    </FastPressable>
    <SheetScrollView contentContainerStyle={styles.loginContent} keyboardShouldPersistTaps="handled">
      <View style={styles.loginCard}>
        <View style={[styles.brandRow, { marginBottom: 4 }]}><BrandLogo /><Text style={styles.loginTitle}>Платформа</Text></View>
        <Text style={styles.loginSubtitle} translate>Панель управления кафе</Text>
        <Text style={styles.label} translate>Логин</Text>
        <PlatformInput containerStyle={{ marginBottom: spacing.md }} accessibilityLabel={t('Логин')}
          autoFocus autoCapitalize="none" autoComplete="username" returnKeyType="next" blurOnSubmit={false}
          onSubmitEditing={() => passwordRef.current?.focus()}
          value={form.login} onChangeText={(value) => setForm((f) => ({ ...f, login: value }))} placeholder="superadmin" />
        <Text style={styles.label} translate>Пароль</Text>
        <PlatformInput inputRef={passwordRef} containerStyle={{ marginBottom: spacing.lg }} accessibilityLabel={t('Пароль')}
          secureTextEntry autoComplete="current-password"
          value={form.password} onChangeText={(value) => setForm((f) => ({ ...f, password: value }))} placeholder="••••••••"
          onSubmitEditing={() => void submit()} />
        {error ? <Text style={[styles.errorText, { marginBottom: spacing.md }]}>{error}</Text> : null}
        <Button size="md" title={login.isPending ? 'Входим…' : 'Войти'} disabled={login.isPending} onPress={() => void submit()} />
      </View>
    </SheetScrollView>
  </>;
}

function PlatformDashboard() {
  const admin = usePlatformAuth((state) => state.admin);
  const { width } = useWindowDimensions();
  const [tab, setTab] = React.useState<Tab>('cafes');
  const tabs: { key: Tab; label: string }[] = [
    { key: 'cafes', label: 'Кафе' }, { key: 'monitoring', label: 'Мониторинг' }, { key: 'app', label: 'Приложение' },
    { key: 'settings', label: 'Настройки' },
  ];
  return <View style={styles.screen}>
    <View style={styles.header}>
      <View style={[styles.headerLeft, width >= 640 && styles.headerLeftWide]}>
        <View style={styles.brandRow}><BrandLogo /><Text style={styles.headerTitle}>Платформа</Text></View>
        {/* Четыре вкладки не помещаются в узкий телефон: ряд прокручивается вбок. */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabsScroll} contentContainerStyle={styles.tabs}>
          {tabs.map((item) => <FastPressable key={item.key} onPress={() => setTab(item.key)} accessibilityRole="tab"
            accessibilityState={{ selected: tab === item.key }} style={[styles.tab, width < 640 && styles.tabNarrow, tab === item.key && styles.tabActive]}>
            <Text style={[styles.tabText, tab === item.key && { color: colors.primary }]} translate>{item.label}</Text>
          </FastPressable>)}
        </ScrollView>
      </View>
      <View style={styles.headerRight}>
        {width >= 640 && admin?.name ? <Text style={styles.adminName}>{admin.name}</Text> : null}
        <FastPressable hitSlop={10} onPress={() => usePlatformAuth.getState().logout()}>
          <Text style={styles.logout} translate>Выйти</Text>
        </FastPressable>
      </View>
    </View>
    <ScreenTransition style={styles.screen} transitionKey={tab}>
      {tab === 'cafes' ? <CafesPage /> : tab === 'monitoring' ? <MonitoringPage /> : tab === 'app' ? <AppReleasesPage /> : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={[styles.card, { padding: 20 }]} accessibilityLabel="Внешний вид"><ThemeSwitch compact={false} /></View>
        </ScrollView>
      )}
    </ScreenTransition>
  </View>;
}

function CafesPage() {
  const t = useT();
  const query = useCafes();
  const { width } = useWindowDimensions();
  const [showCreate, setShowCreate] = React.useState(false);
  const pull = usePullRefresh();
  if (query.isLoading) return <PageSpinner />;
  if (query.isError || !query.data) {
    return <View style={styles.content}><View style={styles.errorBox}><Text style={styles.errorText}>{apiError(query.error)}</Text></View></View>;
  }
  const cafes = query.data;
  const twoColumns = width >= 1024;
  const cellWidth = (Math.min(width, 1024) - 32 - 12) / 2;
  return <View style={styles.screen}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={() => pull.run(() => query.refetch())} />}>
      <View style={styles.rowBetween}>
        <Text style={styles.heading}>{t('Кафе')} · {cafes.length}</Text>
        <Button size="md" title="+ Создать кафе" onPress={() => setShowCreate(true)} />
      </View>
      <View style={[styles.cafeGrid, twoColumns && styles.cafeGridWide]}>
        {cafes.map((cafe) => <View key={cafe.id} style={twoColumns ? { width: cellWidth } : undefined}><CafeCard cafe={cafe} fill={twoColumns} /></View>)}
      </View>
    </ScrollView>
    {showCreate ? <CreateCafeModal onClose={() => setShowCreate(false)} /> : null}
  </View>;
}

function CafeCard({ cafe, fill = false }: { cafe: PlatformCafe; fill?: boolean }) {
  const t = useT();
  const suspend = useSuspendCafe();
  const resume = useResumeCafe();
  const updateSub = useUpdateSubscription();
  const [date, setDate] = React.useState(cafe.paidUntil ? cafe.paidUntil.slice(0, 10) : '');
  const [showSuspend, setShowSuspend] = React.useState(false);
  const [showManage, setShowManage] = React.useState(false);
  const suspended = cafe.status === 'suspended';
  // PWA DatePicker onValidityChange: a half-typed date disables «Сохранить».
  const [dateValid, setDateValid] = React.useState(true);
  const { width } = useWindowDimensions();
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); notify(ok, 'success'); }
    catch (e) { notify(apiError(e), 'error'); }
  };
  return <View style={[styles.card, { padding: spacing.lg }, fill && styles.flex]}>
    <View style={styles.cafeHead}>
      <View style={styles.flexShrink}>
        <Text style={styles.cafeName} numberOfLines={1}>{cafe.name}</Text>
        <Text style={styles.cafeMeta}>{cafe.staffCount} {t('сотр.')} · {cafe.ordersCount} {t('заказов')} · {t('с')} {fmtDate(cafe.createdAt)}</Text>
      </View>
      <View style={[styles.statusPill, { backgroundColor: suspended ? colors.dangerSoft : colors.successSoft }]}>
        <Text style={[styles.statusPillText, { color: suspended ? colors.danger : colors.success }]} translate>{suspended ? 'Приостановлено' : 'Работает'}</Text>
      </View>
    </View>
    {suspended && cafe.suspendedReason ? <Text style={styles.reason}>{cafe.suspendedReason}</Text> : null}
    <View style={styles.subscriptionRow}>
      <View style={{ width: 160 }}>
        <Text style={styles.dateLabel} translate>Оплачено до</Text>
        <DateField accessibilityLabel={t('Оплачено до')} value={date} onChangeText={setDate} onValidityChange={setDateValid}
          style={{ height: 36, borderRadius: 12, borderColor: colors.border, ...(width >= 1024 ? { fontSize: 15 } : null) }} />
      </View>
      <Button size="md" variant="secondary" title="Сохранить" style={{ height: 36 }} disabled={updateSub.isPending || !dateValid}
        onPress={() => {
          if (!dateValid || updateSub.isPending) return;
          void act(() => updateSub.mutateAsync({ id: cafe.id, paidUntil: date ? new Date(date).toISOString() : null }), 'Подписка обновлена');
        }} />
      {cafe.paidUntil ? <Text style={[styles.expiry, isExpired(cafe.paidUntil) && { color: colors.danger }]}>
        {isExpired(cafe.paidUntil) ? t('срок истёк') : `${t('до')} ${fmtDate(cafe.paidUntil)}`}
      </Text> : null}
    </View>
    <View style={{ marginTop: spacing.md }}>
      {suspended ? (
        <Button size="md" title="Возобновить работу" disabled={resume.isPending} onPress={() => void act(() => resume.mutateAsync(cafe.id), 'Кафе возобновлено')} />
      ) : (
        <FastPressable disabled={suspend.isPending} onPress={() => setShowSuspend(true)}
          style={({ pressed }) => [styles.outlineDanger, pressed && { backgroundColor: colors.dangerSoft }]}>
          <Text style={styles.outlineDangerText} translate>Приостановить</Text>
        </FastPressable>
      )}
    </View>
    <FastPressable onPress={() => setShowManage(true)} style={({ pressed }) => [styles.manageLink, pressed && { backgroundColor: colors.background }]}>
      <Text style={styles.manageLinkText} translate>Управление · очистка · удаление</Text>
    </FastPressable>
    {showManage ? <ManageCafeModal cafe={cafe} onClose={() => setShowManage(false)} /> : null}
    {showSuspend ? (
      <Dialog onClose={() => setShowSuspend(false)} maxWidth={384}>
        <Text style={styles.dialogTitle}>{t('Приостановить')} «{cafe.name}»?</Text>
        <Text style={styles.dialogText} translate>Персонал не сможет войти, QR-меню отключится. Возобновить можно в любой момент.</Text>
        <View style={styles.dialogActions}>
          <Button size="md" variant="secondary" title="Отмена" style={styles.flex} onPress={() => setShowSuspend(false)} />
          <Button size="md" variant="danger" fontWeight="600" title={suspend.isPending ? 'Приостанавливаем…' : 'Приостановить'} style={styles.dangerAction}
            disabled={suspend.isPending} onPress={() => void act(() => suspend.mutateAsync({ id: cafe.id }), 'Кафе приостановлено').then(() => setShowSuspend(false))} />
        </View>
      </Dialog>
    ) : null}
  </View>;
}

function CreateCafeModal({ onClose }: { onClose: () => void }) {
  const create = useCreateCafe();
  const [form, setForm] = React.useState({ cafeName: '', ownerName: '', ownerPhone: '', ownerPassword: '' });
  const [error, setError] = React.useState<string | null>(null);
  const set = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value }));
  const ready = !!form.cafeName && !!form.ownerName && !!form.ownerPhone && form.ownerPassword.length >= 4;
  const submit = async () => {
    setError(null);
    try {
      await create.mutateAsync(form);
      notify(`Кафе «${form.cafeName}» создано`, 'success');
      onClose();
    } catch (e) { setError(apiError(e)); }
  };
  return <Dialog onClose={onClose} maxWidth={448}>
    <Text style={styles.dialogTitle} translate>Новое кафе</Text>
    <Text style={styles.dialogHint} translate>Создаст кафе, владельца (OWNER) и настройки. Телефон — логин владельца.</Text>
    <View style={{ marginTop: spacing.lg, gap: spacing.md }}>
      <LabeledInput label="Название кафе" value={form.cafeName} onChange={(v) => set('cafeName', v)} placeholder="Кафе Бахор" />
      <LabeledInput label="Имя владельца" value={form.ownerName} onChange={(v) => set('ownerName', v)} placeholder="Алишер" />
      <LabeledInput label="Телефон владельца (логин)" value={form.ownerPhone} onChange={(v) => set('ownerPhone', v)} placeholder="+996700123456" phone />
      <LabeledInput label="Пароль владельца" value={form.ownerPassword} onChange={(v) => set('ownerPassword', v)} placeholder="мин. 4 символа" raw />
    </View>
    {error ? <Text style={[styles.errorText, { marginTop: spacing.md }]}>{error}</Text> : null}
    <View style={styles.dialogActions}>
      <Button size="md" variant="secondary" title="Отмена" style={styles.flex} onPress={onClose} />
      <Button size="md" title={create.isPending ? 'Создаём…' : 'Создать'} style={styles.flex} disabled={!ready || create.isPending} onPress={() => void submit()} />
    </View>
  </Dialog>;
}

const SCOPE_LABEL: Record<CleanupScope, string> = {
  orders: 'Заказы и продажи',
  menu: 'Меню (категории, блюда)',
  warehouse: 'Склад (сырьё, закупки)',
};

function ManageCafeModal({ cafe, onClose }: { cafe: PlatformCafe; onClose: () => void }) {
  const t = useT();
  return <Dialog onClose={onClose} maxWidth={512}>
    <View style={styles.dialogHeader}>
      <Text style={[styles.dialogTitle, styles.flexShrink]}>{t('Управление')} · {cafe.name}</Text>
      <FastPressable onPress={onClose} hitSlop={10} accessibilityLabel="Закрыть"><Text style={styles.closeGlyph}>✕</Text></FastPressable>
    </View>
    <CleanupSection cafe={cafe} />
    <StaffSection cafe={cafe} />
    <DangerZone cafe={cafe} onDeleted={onClose} />
  </Dialog>;
}

function CleanupSection({ cafe }: { cafe: PlatformCafe }) {
  const cleanup = useCleanupCafe();
  const [scopes, setScopes] = React.useState<Set<CleanupScope>>(new Set());
  const [confirming, setConfirming] = React.useState(false);
  const toggle = (scope: CleanupScope) => setScopes((prev) => {
    const next = new Set(prev);
    next.has(scope) ? next.delete(scope) : next.add(scope);
    return next;
  });
  // Меню/склад тянут заказы (история ссылается на них) — показываем это.
  const willAlsoClearOrders = (scopes.has('menu') || scopes.has('warehouse')) && !scopes.has('orders');
  const run = async () => {
    try {
      await cleanup.mutateAsync({ id: cafe.id, scopes: [...scopes] });
      notify('Данные очищены', 'danger');
      setScopes(new Set());
      setConfirming(false);
    } catch (e) { notify(apiError(e), 'error'); }
  };
  return <View style={styles.section}>
    <Text style={styles.sectionTitle} translate>Частичная очистка данных</Text>
    <View style={{ gap: 6 }}>
      {(Object.keys(SCOPE_LABEL) as CleanupScope[]).map((scope) => {
        const checked = scopes.has(scope);
        return <FastPressable key={scope} accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={() => toggle(scope)}
          style={({ pressed }) => [styles.checkRow, pressed && { backgroundColor: colors.background }]}>
          <View style={[styles.checkbox, checked && styles.checkboxOn]}>{checked ? <PwaIcon name="check" size={12} color={colors.white} /> : null}</View>
          <Text style={styles.checkLabel} translate>{SCOPE_LABEL[scope]}</Text>
        </FastPressable>;
      })}
    </View>
    {willAlsoClearOrders ? <Text style={styles.warningText} translate>Меню и склад связаны с историей — заказы тоже будут очищены.</Text> : null}
    {!confirming ? (
      <FastPressable disabled={scopes.size === 0} onPress={() => setConfirming(true)}
        style={({ pressed }) => [styles.outlineDanger, styles.outlineDangerInline, pressed && { backgroundColor: colors.dangerSoft }, scopes.size === 0 && { opacity: 0.4 }]}>
        <Text style={styles.outlineDangerText} translate>Очистить выбранное</Text>
      </FastPressable>
    ) : (
      <View style={styles.confirmBox}>
        <Text style={styles.dangerSmall} translate>Очистить безвозвратно? Это нельзя отменить.</Text>
        <View style={styles.confirmActions}>
          <SmallButton title="Отмена" onPress={() => setConfirming(false)} />
          <SmallButton danger title={cleanup.isPending ? 'Очищаем…' : 'Очистить'} disabled={cleanup.isPending} disabledOpacity={0.5} onPress={() => void run()} />
        </View>
      </View>
    )}
  </View>;
}

function StaffSection({ cafe }: { cafe: PlatformCafe }) {
  const t = useT();
  const { data: staff, isLoading } = useCafeStaff(cafe.id, true);
  const setActive = useSetStaffActive(cafe.id);
  const remove = useDeleteStaff(cafe.id);
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); notify(ok, 'success'); }
    catch (e) { notify(apiError(e), 'error'); }
  };
  return <View style={styles.section}>
    <Text style={styles.sectionTitle} translate>Персонал</Text>
    {isLoading ? <View style={styles.staffSpinner}><ActivityIndicator color={colors.primary} size="small" /></View> : <View style={{ gap: 6 }}>
      {staff?.map((person) => <View key={person.id} style={styles.staffRow}>
        <View style={styles.flex}>
          <Text style={styles.staffName} numberOfLines={1}>
            {person.name} <Text style={styles.staffRole}>· {person.role}</Text>
            {!person.isActive ? <Text style={styles.staffOff}> ({t('отключён')})</Text> : null}
          </Text>
          <Text style={styles.staffPhone}>{person.phone}</Text>
        </View>
        <FastPressable onPress={() => void act(() => setActive.mutateAsync({ userId: person.id, isActive: !person.isActive }), person.isActive ? 'Сотрудник отключён' : 'Сотрудник включён')}
          style={({ pressed }) => [styles.staffButton, pressed && { backgroundColor: colors.background }]}>
          <Text style={styles.staffButtonText} translate>{person.isActive ? 'Отключить' : 'Включить'}</Text>
        </FastPressable>
        {person.role !== 'OWNER' ? (
          <FastPressable onPress={() => void act(() => remove.mutateAsync(person.id), 'Сотрудник удалён')}
            style={({ pressed }) => [styles.staffDelete, pressed && { backgroundColor: colors.dangerSoft }]}>
            <Text style={styles.staffDeleteText} translate>Удалить</Text>
          </FastPressable>
        ) : null}
      </View>)}
    </View>}
  </View>;
}

function DangerZone({ cafe, onDeleted }: { cafe: PlatformCafe; onDeleted: () => void }) {
  const t = useT();
  const remove = useDeleteCafe();
  const [step, setStep] = React.useState(0); // 0 — скрыто, 1..3 — подтверждения
  const [typed, setTyped] = React.useState('');
  const doDelete = async () => {
    try {
      await remove.mutateAsync({ id: cafe.id, confirmName: typed });
      notify(`Кафе «${cafe.name}» удалено`, 'danger');
      onDeleted();
    } catch (e) { notify(apiError(e), 'error'); }
  };
  return <View style={styles.dangerZone}>
    <Text style={styles.dangerTitle} translate>Опасная зона</Text>
    <Text style={styles.dangerHint} translate>Удаление кафе стирает ВСЕ его данные безвозвратно.</Text>
    {step === 0 ? <Button size="md" variant="danger" fontWeight="600" title="Удалить кафе" style={{ marginTop: spacing.md, borderRadius: radius.sm }} onPress={() => setStep(1)} /> : null}
    {step === 1 ? <ConfirmStep text={`${t('Удалить кафе')} «${cafe.name}»? ${t('Все заказы, меню, склад и персонал будут удалены.')}`}
      confirmLabel="Понимаю, далее" onCancel={() => setStep(0)} onConfirm={() => setStep(2)} /> : null}
    {step === 2 ? <ConfirmStep text={`${t('Это действие НЕОБРАТИМО.')} ${t('Данные кафе')} «${cafe.name}» ${t('восстановить будет нельзя.')}`}
      confirmLabel="Да, продолжить" onCancel={() => setStep(0)} onConfirm={() => setStep(3)} /> : null}
    {step === 3 ? <View style={{ marginTop: spacing.md }}>
      <Text style={styles.dangerSmall} translate>Введите название кафе для подтверждения:</Text>
      <PlatformInput containerStyle={{ marginTop: spacing.sm }} value={typed} onChangeText={setTyped} placeholder={cafe.name}
        autoCapitalize="none" autoCorrect={false} />
      <View style={styles.confirmActions}>
        <SmallButton title="Отмена" onPress={() => { setStep(0); setTyped(''); }} />
        <SmallButton danger title={remove.isPending ? 'Удаляем…' : 'Удалить навсегда'} disabled={typed.trim() !== cafe.name || remove.isPending} onPress={() => void doDelete()} />
      </View>
    </View> : null}
  </View>;
}

function ConfirmStep({ text, confirmLabel, onCancel, onConfirm }: { text: string; confirmLabel: string; onCancel: () => void; onConfirm: () => void }) {
  return <View style={{ marginTop: spacing.md }}>
    <Text style={styles.dangerSmall}>{text}</Text>
    <View style={styles.confirmActions}>
      <SmallButton title="Отмена" onPress={onCancel} />
      <SmallButton danger title={confirmLabel} onPress={onConfirm} />
    </View>
  </View>;
}

function SmallButton({ title, onPress, danger = false, disabled = false, disabledOpacity = 0.4 }: {
  title: string; onPress: () => void; danger?: boolean; disabled?: boolean; disabledOpacity?: number;
}) {
  return <FastPressable disabled={disabled} onPress={onPress} accessibilityRole="button"
    style={({ pressed }) => [styles.smallButton, danger ? styles.smallDanger : styles.smallSecondary, pressed && { opacity: 0.85 }, disabled && { opacity: disabledOpacity }]}>
    <Text style={[styles.smallButtonText, { color: danger ? colors.white : colors.textPrimary }]} translate>{title}</Text>
  </FastPressable>;
}

const STATUS_LABEL: Record<AppHealth['status'], string> = { ok: 'Всё в порядке', warning: 'Предупреждение', degraded: 'Сбой' };
const STATUS_TONE: Record<AppHealth['status'], { bg: string; fg: string }> = {
  ok: { bg: colors.successSoft, fg: colors.success },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  degraded: { bg: colors.dangerSoft, fg: colors.danger },
};
function fmtUptime(sec: number) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return [d ? `${d}д` : '', h ? `${h}ч` : '', `${m}м`].filter(Boolean).join(' ');
}

function MonitoringPage() {
  const health = useHealth();
  const memory = useMemory();
  const { width } = useWindowDimensions();
  const pull = usePullRefresh();
  if (health.isLoading) return <PageSpinner />;
  const h = health.data;
  const m = memory.data;
  const healthColumns = width >= 640 ? 3 : 2;
  const memoryColumns = width >= 640 ? 4 : 2;
  return <ScrollView contentContainerStyle={styles.content}
    refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={() => pull.run(() => Promise.all([health.refetch(), memory.refetch()]))} />}>
    <Text style={styles.heading} translate>Мониторинг сервера</Text>
    {h ? <View style={[styles.card, { padding: 20 }]}>
      <View style={styles.rowBetween}>
        <Text style={styles.cardTitle} translate>Состояние</Text>
        <View style={[styles.statusPill, { backgroundColor: STATUS_TONE[h.status].bg, paddingHorizontal: 12 }]}>
          <Text style={[styles.statusPillText, { color: STATUS_TONE[h.status].fg }]} translate>{STATUS_LABEL[h.status]}</Text>
        </View>
      </View>
      <StatGrid columns={healthColumns} items={[
        { label: 'База данных', value: h.database === 'ok' ? 'OK' : 'Ошибка', bad: h.database !== 'ok' },
        { label: 'Окружение', value: h.env },
        { label: 'Версия (commit)', value: h.commit ? h.commit.slice(0, 8) : '—' },
        { label: 'Миграции применено', value: `${h.migrations.appliedCount} / ${h.migrations.localCount}`, bad: h.migrations.behind },
        { label: 'Отставание', value: h.migrations.behind ? 'есть' : 'нет', bad: h.migrations.behind },
        { label: 'Упавшие миграции', value: h.migrations.failed.length ? String(h.migrations.failed.length) : 'нет', bad: h.migrations.failed.length > 0 },
      ]} />
      {h.error ? <Text style={styles.healthError}>{h.error}</Text> : null}
    </View> : null}
    {m ? <View style={[styles.card, { padding: 20 }]}>
      <Text style={styles.cardTitle} translate>Память и аптайм</Text>
      <StatGrid columns={memoryColumns} items={[
        { label: 'Аптайм', value: fmtUptime(m.uptimeSec) },
        { label: 'RSS (биллинг)', value: `${m.rssMb} МБ` },
        { label: 'Heap занято', value: `${m.heapUsedMb} МБ` },
        { label: 'Heap всего', value: `${m.heapTotalMb} МБ` },
      ]} />
    </View> : null}
    <Text style={styles.footnote} translate>Обновляется автоматически каждые 15 секунд.</Text>
  </ScrollView>;
}

// iOS decimal-pad ставит «,» для ru/ky, а Android numberDecimal не даёт вторую точку — версия «2.1.0» не набирается.
const VERSION_KEYBOARD = Platform.OS === 'ios' ? 'numbers-and-punctuation' as const : 'default' as const;
const RELEASE_VERSION = /^[1-9]\d?\.\d\.\d$/;

/** Версии идут счётчиком из трёх цифр: 2.0.9 → 2.1.0, 2.9.9 → 3.0.0. */
function nextVersion(version: string) {
  if (!RELEASE_VERSION.test(version)) return null;
  const [major, minor, patch] = version.split('.').map(Number);
  if (patch < 9) return `${major}.${minor}.${patch + 1}`;
  if (minor < 9) return `${major}.${minor + 1}.0`;
  return `${major + 1}.0.0`;
}
const RELEASE_TITLE: Record<AppPlatform, string> = { ios: 'iPhone · App Store', android: 'Android · Google Play' };

/** PWA AppReleasesPage: версии мобильного приложения — по ним приложение предлагает обновиться или не пускает работать. */
function AppReleasesPage() {
  const query = useAppReleases();
  const pull = usePullRefresh();
  if (query.isLoading) return <PageSpinner />;
  if (query.error) {
    return <View style={styles.content}><View style={styles.errorBox}><Text style={styles.errorText}>{apiError(query.error)}</Text></View></View>;
  }
  return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
    refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={() => pull.run(() => query.refetch())} />}>
    <View>
      <Text style={styles.heading} translate>Версии приложения</Text>
      <Text style={styles.releaseIntro} translate>Приложение сравнивает свою версию с этими при запуске. Ниже последней — предлагает обновиться (можно отложить). Ниже минимальной — не пускает работать, пока не обновят. Пустое поле — проверка выключена.</Text>
    </View>
    {query.data?.map((release) => <ReleaseCard key={release.platform} release={release} />)}
  </ScrollView>;
}

function releaseForm(release: AppRelease): AppReleaseForm {
  return { latestVersion: release.latestVersion ?? '', minVersion: release.minVersion ?? '', storeUrl: release.storeUrl ?? '', notes: release.notes ?? '' };
}

function ReleaseCard({ release }: { release: AppRelease }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const [form, setForm] = React.useState<AppReleaseForm>(() => releaseForm(release));
  React.useEffect(() => setForm(releaseForm(release)), [release]);
  const set = (key: keyof AppReleaseForm, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const save = useSaveAppRelease(release.platform);
  const changed = JSON.stringify(form) !== JSON.stringify(releaseForm(release));
  // Следующая от последней известной: сохранённой или (для iPhone) той, что уже в App Store.
  const known = [release.latestVersion, release.store?.version].filter((value): value is string => !!value && RELEASE_VERSION.test(value))
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true })).pop();
  const next = known ? nextVersion(known) : null;
  const twoColumns = width >= 640;
  const half = twoColumns ? styles.releaseHalf : undefined;
  return <View style={[styles.card, { padding: 20 }]} accessibilityLabel={RELEASE_TITLE[release.platform]}>
    <View style={styles.releaseHead}>
      <Text style={styles.cardTitle}>{RELEASE_TITLE[release.platform]}</Text>
      {release.updatedAt ? <Text style={styles.releaseMeta}>
        {t('Изменено')} {new Date(release.updatedAt).toLocaleString('ru-RU')}{release.updatedBy ? ` · ${release.updatedBy}` : ''}
      </Text> : null}
    </View>
    {release.platform === 'ios' ? <Text style={styles.releaseNote}>
      {release.store
        ? <><Text translate>Сейчас в App Store:</Text> <Text style={styles.releaseStrong}>{release.store.version}</Text>. <Text translate>Если она новее последней версии ниже, приложение сразу предложит её.</Text></>
        : t('App Store сейчас не ответил — используется только последняя версия ниже.')}
    </Text> : <Text style={styles.releaseNote} translate>Google Play не сообщает вышедшую версию — впишите её, когда сборка станет доступна в Play (в том числе в закрытом тестировании).</Text>}
    <View style={[styles.releaseFields, twoColumns && styles.releaseFieldsWide]}>
      <ReleaseField label="Последняя версия" hint="Три цифры, как version в app.json: 2.0.9 → 2.1.0, 2.9.9 → 3.0.0" style={half}>
        <View style={styles.releaseVersionRow}>
          <PlatformInput containerStyle={styles.flex} value={form.latestVersion} keyboardType={VERSION_KEYBOARD} placeholder={next ?? '2.0.1'}
            autoCapitalize="none" autoCorrect={false} onChangeText={(value) => set('latestVersion', value)} />
          {next && form.latestVersion !== next ? <Button size="md" variant="secondary" title={`${t('Следующая')}: ${next}`}
            onPress={() => set('latestVersion', next)} /> : null}
        </View>
      </ReleaseField>
      <ReleaseField label="Минимальная версия" hint="Старее неё приложение не работает" style={half}>
        <PlatformInput value={form.minVersion} keyboardType={VERSION_KEYBOARD} placeholder={t('Не требуется')}
          autoCapitalize="none" autoCorrect={false} onChangeText={(value) => set('minVersion', value)} />
      </ReleaseField>
      <ReleaseField label="Ссылка на стор" hint="Пусто — стандартная ссылка">
        <PlatformInput value={form.storeUrl} placeholder={release.defaultStoreUrl} keyboardType="url"
          autoCapitalize="none" autoCorrect={false} onChangeText={(value) => set('storeUrl', value)} />
      </ReleaseField>
      <ReleaseField label="Что нового" hint="Покажем в окне обновления">
        <PlatformInput value={form.notes} maxLength={2000} multiline textAlignVertical="top" style={styles.releaseNotes}
          placeholder={t('Например: возврат упаковки на склад, исправления в заказах')} onChangeText={(value) => set('notes', value)} />
      </ReleaseField>
    </View>
    {save.error ? <Text accessibilityRole="alert" style={styles.releaseError}>{apiError(save.error)}</Text> : null}
    <View style={styles.releaseActions}>
      {changed ? <Button size="md" variant="secondary" title="Отменить" disabled={save.isPending} onPress={() => setForm(releaseForm(release))} /> : null}
      <Button size="md" title="Сохранить" disabled={!changed} loading={save.isPending}
        onPress={() => save.mutate(form, { onSuccess: () => notify('Версии сохранены', 'success') })} />
    </View>
  </View>;
}

function ReleaseField({ label, hint, style, children }: { label: string; hint?: string; style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  return <View style={[styles.releaseField, style]}>
    <Text style={styles.releaseLabel} translate>{label}</Text>
    {children}
    {hint ? <Text style={styles.releaseHint} translate>{hint}</Text> : null}
  </View>;
}

function StatGrid({ columns, items }: { columns: number; items: { label: string; value: string; bad?: boolean }[] }) {
  return <View style={styles.statGrid}>
    {items.map((item) => <View key={item.label} style={{ width: `${100 / columns}%`, paddingRight: spacing.lg }}>
      <Text style={styles.statLabel} translate>{item.label}</Text>
      <Text style={[styles.statValue, item.bad && { color: colors.danger }]} translate>{item.value}</Text>
    </View>)}
  </View>;
}

function LabeledInput({ label, value, onChange, placeholder, phone = false, raw = phone }: {
  label: string; value: string; onChange: (value: string) => void; placeholder: string; phone?: boolean;
  /** Logins and passwords are typed as is: no auto-capitalisation or autocorrect. */
  raw?: boolean;
}) {
  return <View>
    <Text style={styles.label} translate>{label}</Text>
    <PlatformInput value={value} onChangeText={onChange} placeholder={placeholder}
      keyboardType={phone ? 'phone-pad' : 'default'} autoCapitalize={raw ? 'none' : 'sentences'} autoCorrect={!raw} />
  </View>;
}

/** Центрированная карточка (PWA `fixed inset-0 flex items-center justify-center px-4` + `rounded-2xl p-5`). */
function Dialog({ onClose, children, maxWidth }: { onClose: () => void; children: React.ReactNode; maxWidth: number }) {
  const { width } = useWindowDimensions();
  const panelStyle: ViewStyle = { width: Math.min(width - 32, maxWidth), borderRadius: 16 };
  // The panel always adds a 10px spacer below the body, so the content keeps 20 − 10 at the bottom.
  return <BottomSheet visible presentation="dialog" centerInViewport hideHandle hideHeader onClose={onClose} panelStyle={panelStyle}
    maxHeight="88%" paddingBottomInset={0} bodyStyle={styles.dialogBody}>
    <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.dialogContent}>{children}</SheetScrollView>
  </BottomSheet>;
}

/** PWA `.input`: focus:border-primary + focus:ring-2 ring-primary/15. */
function PlatformInput({ containerStyle, inputRef, style, onFocus, onBlur, ...props }: TextInputProps & {
  containerStyle?: StyleProp<ViewStyle>; inputRef?: React.Ref<NativeTextInput>;
}) {
  const [focused, setFocused] = React.useState(false);
  return <View style={containerStyle}>
    {focused ? <View pointerEvents="none" style={styles.inputRing} /> : null}
    <TextInput {...props} ref={inputRef} style={[styles.input, focused && styles.inputFocused, style]}
      onFocus={(event) => { setFocused(true); onFocus?.(event); }} onBlur={(event) => { setFocused(false); onBlur?.(event); }} />
  </View>;
}

/** PWA Spinner h-7 w-7 in `flex justify-center py-16`: top-aligned, not centred on the screen. */
function PageSpinner() {
  return <View style={styles.pageSpinner}><ActivityIndicator color={colors.primary} size={Platform.OS === 'android' ? 28 : 'small'} /></View>;
}

/** The PWA has no pull-to-refresh; show the native indicator only for a real pull, not for polling or saves. */
function usePullRefresh() {
  const [refreshing, setRefreshing] = React.useState(false);
  const mounted = React.useRef(true);
  React.useEffect(() => () => { mounted.current = false; }, []);
  return {
    refreshing,
    run: (work: () => Promise<unknown>) => {
      setRefreshing(true);
      void work().finally(() => { if (mounted.current) setRefreshing(false); });
    },
  };
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1, minWidth: 0 },
  loginBack: { position: 'absolute', top: 12, left: 16, zIndex: 1 },
  headerInset: { backgroundColor: colors.card },
  loginContent: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  loginCard: { width: '100%', maxWidth: 384, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, padding: 24, ...cardShadow },
  loginTitle: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  loginSubtitle: { marginBottom: 20, fontSize: 14, color: colors.textMuted },
  label: { marginBottom: 6, fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  input: { height: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.white, paddingHorizontal: 14, fontSize: 15, color: colors.textPrimary },
  inputFocused: { borderColor: colors.primary },
  inputRing: { position: 'absolute', top: -2, left: -2, right: -2, bottom: -2, borderWidth: 2, borderRadius: radius.md + 2, borderColor: 'rgba(0,91,255,0.15)' },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingHorizontal: 16, paddingVertical: 12 },
  headerLeft: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  headerLeftWide: { gap: spacing.lg },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerTitle: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  adminName: { fontSize: fontSize.sm, color: colors.textMuted },
  logout: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  tabsScroll: { flexGrow: 0, maxWidth: '100%' },
  tabs: { flexDirection: 'row', borderRadius: radius.sm, backgroundColor: colors.background, padding: 4 },
  tab: { borderRadius: 6, paddingHorizontal: 16, paddingVertical: 6 },
  tabNarrow: { paddingHorizontal: 12 },
  tabActive: { backgroundColor: colors.white, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  tabText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textMuted },
  content: { width: '100%', maxWidth: 1024, alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 20, gap: spacing.lg },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  heading: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, ...cardShadow },
  pageSpinner: { alignItems: 'center', paddingVertical: 64 },
  staffSpinner: { alignItems: 'center', justifyContent: 'center', height: 52 },
  cardTitle: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  cafeGrid: { gap: spacing.md },
  cafeGridWide: { flexDirection: 'row', flexWrap: 'wrap' },
  cafeHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  cafeName: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  cafeMeta: { marginTop: 2, fontSize: 12, color: colors.textMuted },
  statusPill: { flexShrink: 0, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  statusPillText: { fontSize: 12, fontWeight: '600' },
  reason: { marginTop: spacing.sm, overflow: 'hidden', borderRadius: radius.sm, backgroundColor: 'rgba(239,68,68,0.05)', paddingHorizontal: 10, paddingVertical: 6, fontSize: 12, color: colors.danger },
  subscriptionRow: { marginTop: spacing.md, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md },
  dateLabel: { marginBottom: 4, fontSize: 12, color: colors.textMuted },
  expiry: { paddingBottom: 8, fontSize: 12, color: colors.textMuted },
  outlineDanger: { height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, borderWidth: 1, borderColor: 'rgba(239,68,68,0.4)' },
  outlineDangerInline: { alignSelf: 'flex-start', marginTop: spacing.md, paddingHorizontal: spacing.lg },
  outlineDangerText: { fontSize: fontSize.sm, fontWeight: '600', color: colors.danger },
  manageLink: { marginTop: spacing.sm, alignItems: 'center', borderRadius: radius.sm, paddingVertical: spacing.sm },
  manageLinkText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  dialogTitle: { fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  dialogText: { marginTop: 6, fontSize: fontSize.sm, lineHeight: 20, color: colors.textSecondary },
  dialogHint: { marginTop: 4, fontSize: 12, color: colors.textMuted },
  dialogActions: { marginTop: 20, flexDirection: 'row', gap: spacing.md },
  dangerAction: { flex: 1, borderRadius: radius.sm },
  dialogBody: { paddingHorizontal: 0, paddingVertical: 0 },
  dialogContent: { padding: 20, paddingBottom: 10 },
  dialogHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  closeGlyph: { fontSize: 15, color: colors.textMuted },
  section: { marginTop: 20, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.lg },
  sectionTitle: { marginBottom: spacing.sm, fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.sm, paddingHorizontal: 4, paddingVertical: 6 },
  checkbox: { width: 16, height: 16, borderRadius: 4, borderWidth: 1, borderColor: colors.slate300, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkLabel: { fontSize: fontSize.sm, color: colors.textPrimary },
  warningText: { marginTop: spacing.sm, fontSize: 12, color: colors.warning },
  confirmBox: { marginTop: spacing.md, borderRadius: radius.sm, borderWidth: 1, borderColor: 'rgba(239,68,68,0.3)', backgroundColor: 'rgba(239,68,68,0.05)', padding: spacing.md },
  confirmActions: { marginTop: spacing.sm, flexDirection: 'row', gap: spacing.sm },
  dangerSmall: { fontSize: fontSize.sm, color: colors.danger },
  smallButton: { flex: 1, height: 32, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  smallSecondary: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  smallDanger: { backgroundColor: colors.danger },
  smallButtonText: { fontSize: 13, fontWeight: '600' },
  staffRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  staffName: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  staffRole: { fontSize: 12, fontWeight: '400', color: colors.textMuted },
  staffOff: { fontSize: 12, color: colors.danger },
  staffPhone: { fontSize: 12, color: colors.textMuted },
  staffButton: { borderWidth: 1, borderColor: colors.border, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 },
  staffButtonText: { fontSize: 12, fontWeight: '500', color: colors.textSecondary },
  staffDelete: { borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 },
  staffDeleteText: { fontSize: 12, fontWeight: '500', color: colors.danger },
  dangerZone: { marginTop: 20, borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(239,68,68,0.3)', backgroundColor: 'rgba(239,68,68,0.05)', padding: spacing.lg },
  dangerTitle: { fontSize: fontSize.sm, fontWeight: '600', color: colors.danger },
  dangerHint: { marginTop: 4, fontSize: 12, color: colors.textSecondary },
  statGrid: { marginTop: spacing.lg, marginRight: -spacing.lg, flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 },
  statLabel: { fontSize: 12, color: colors.textMuted },
  statValue: { marginTop: 2, fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  healthError: { marginTop: spacing.md, overflow: 'hidden', borderRadius: radius.sm, backgroundColor: 'rgba(239,68,68,0.05)', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 12, color: colors.danger },
  footnote: { fontSize: 12, color: colors.textMuted },
  errorBox: { borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(239,68,68,0.2)', backgroundColor: 'rgba(239,68,68,0.05)', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  errorText: { fontSize: fontSize.sm, color: colors.danger },
  // PWA AppReleasesPage: card p-5, поля grid gap-3 sm:grid-cols-2, подпись text-xs muted, подсказка text-xs light.
  releaseIntro: { marginTop: 4, fontSize: fontSize.sm, lineHeight: 20, color: colors.textMuted },
  releaseHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
  releaseMeta: { fontSize: 12, color: colors.textMuted },
  releaseNote: { marginTop: spacing.sm, fontSize: fontSize.sm, lineHeight: 20, color: colors.textSecondary },
  releaseStrong: { fontWeight: '700', color: colors.textPrimary },
  releaseFields: { marginTop: spacing.lg, gap: spacing.md },
  releaseFieldsWide: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md },
  releaseField: { width: '100%' },
  releaseHalf: { width: '48.5%' },
  releaseLabel: { marginBottom: 4, fontSize: 12, color: colors.textMuted },
  releaseHint: { marginTop: 4, fontSize: 12, color: colors.textLight },
  releaseVersionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  releaseNotes: { height: 84, paddingTop: 8, paddingBottom: 8 },
  releaseError: { marginTop: spacing.md, fontSize: fontSize.sm, color: colors.danger },
  releaseActions: { marginTop: spacing.lg, flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
});
