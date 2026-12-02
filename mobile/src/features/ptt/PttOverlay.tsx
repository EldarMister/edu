import { ScrollView, View } from '@/components/themed';
import React from 'react';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Image, StyleSheet, useWindowDimensions } from 'react-native';
import { Text } from '@/components/typography';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BottomSheet } from '@/components/BottomSheet';
import { SheetPortalHost, SheetPortalProvider } from '@/components/SheetPortal';
import { useBottomPanelHistory } from '@/components/bottom-panel/context';
import { FastPressable } from '@/components/FastPressable';
import { SlidingTabs } from '@/components/SlidingTabs';
import { PwaIcon } from '@/components/PwaIcon';
import { colors, fontSize, spacing, waiterLayout } from '@/theme';
import { getSocket, useConnectionStatus } from '@/services/socket';
import { useAuth } from '@/store/auth';
import { useCart } from '@/store/cart';
import { terminalTabletWidth } from '@/lib/layout';
import { workspaceRole } from '@/lib/workspaces';
import {
  setPttBackgroundWavMode,
  startPttBackgroundRuntime,
  stopPttBackgroundRuntime,
  updatePttBackgroundChannel,
} from './backgroundRuntime';
import { useRadioVisibility } from './radioVisibility';
import { useAudioPttReceiver } from './useAudioPttReceiver';
import { useAudioPttSender } from './useAudioPttSender';
import { useAndroidWavReceiver } from './useAndroidWavReceiver';
import { useAndroidWavSender } from './useAndroidWavSender';
import { radioJoinOptions } from './androidWavRadio';
import { RadioLauncher } from './RadioLauncher';
import {
  PTT_CHANNEL_STORAGE_KEY,
  PTT_CHANNELS,
  PTT_EVENTS,
  type PttBusyPayload,
  type PttChannel,
  type PttFreePayload,
  type PttPresencePayload,
  type RadioState,
} from './types';

const CIRCLE_SIZE = 122;
const CIRCLE_SIZE_WIDE = 140;

/** Кастомная PNG-иконка рации (белая) — как на PWA (/рация.png). */
const RADIO_ICON = require('../../../assets/radio-icon.png');

function defaultChannelForRole(role?: string): PttChannel {
  if (role === 'WAITER') return 'waiters';
  if (role === 'KITCHEN' || role === 'BAR') return 'kitchen';
  if (role === 'ADMIN' || role === 'OWNER') return 'admin';
  return 'general';
}

function isPttChannel(value: unknown): value is PttChannel {
  return PTT_CHANNELS.some((item) => item.key === value);
}

/** Активная вкладка официанта и лист вкладки «Заказы» из дерева навигации. */
function readWaiterNav(state: unknown): { tab?: string; ordersLeaf?: string } {
  const s = state as { index?: number; routes?: any[] } | undefined;
  const root = s?.routes?.[s.index ?? 0];
  const tabState = root?.state as { index?: number; routes?: any[] } | undefined;
  if (!tabState?.routes) return {};
  const tabRoute = tabState.routes[tabState.index ?? 0];
  const tab = tabRoute?.name as string | undefined;
  let ordersLeaf: string | undefined;
  const stack = tabRoute?.state as { index?: number; routes?: any[] } | undefined;
  if (tab === 'Orders' && stack?.routes) {
    ordersLeaf = stack.routes[stack.index ?? stack.routes.length - 1]?.name;
  }
  return { tab, ordersLeaf };
}

/** Визуальные параметры круга и статусной метки по состоянию рации (как в PWA). */
const STATE_STYLES: Record<RadioState, { circle: string; ring: string; label: string; labelBorder: string; bubble: string }> = {
  ready: { circle: colors.primary, ring: 'rgba(0, 91, 255, 0.25)', label: colors.primary, labelBorder: 'rgba(0, 91, 255, 0.35)', bubble: 'rgba(0, 91, 255, 0.4)' },
  speakingSelf: { circle: colors.success, ring: 'rgba(22, 163, 74, 0.25)', label: colors.success, labelBorder: 'rgba(22, 163, 74, 0.4)', bubble: 'rgba(22, 163, 74, 0.45)' },
  speakingOther: { circle: colors.warning, ring: 'rgba(245, 158, 11, 0.3)', label: colors.warning, labelBorder: 'rgba(245, 158, 11, 0.4)', bubble: 'rgba(245, 158, 11, 0.45)' },
  error: { circle: colors.danger, ring: 'rgba(239, 68, 68, 0.3)', label: colors.danger, labelBorder: 'rgba(239, 68, 68, 0.4)', bubble: 'rgba(239, 68, 68, 0.4)' },
};

function RadioHeader({ onClose }: { onClose: () => void }) {
  return (
    <View style={styles.header}>
      <Text style={styles.title} translate>Рация</Text>
      <FastPressable onPress={onClose} hitSlop={12} style={styles.closeBtn}>
        <PwaIcon name="close" size={24} color={colors.textMuted} strokeWidth={2} />
      </FastPressable>
    </View>
  );
}

function RadioChannelTabs({ channel, onChange }: {
  channel: PttChannel; onChange: (next: PttChannel) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.channelTabs} contentContainerStyle={styles.channels}>
      <SlidingTabs
        label="Каналы рации"
        items={PTT_CHANNELS}
        value={channel}
        onChange={onChange}
        pressed
        pillStyle={styles.channelPill}
        itemStyle={(active) => [styles.channelChip, active && styles.channelChipActive]}
        textStyle={(active) => [styles.channelText, active && styles.channelTextActive]}
      />
    </ScrollView>
  );
}

function RadioMetaRow({ onlineCount }: { onlineCount: number }) {
  return (
    <View style={styles.metaOnline}>
      <View style={styles.greenDot} />
      <Text style={styles.metaOnlineText} translate>{onlineCount} онлайн</Text>
    </View>
  );
}

function PushToTalkCircle({
  state,
  disabled,
  size,
  onPressStart,
  onPressStop,
}: {
  state: RadioState;
  disabled: boolean;
  size: number;
  onPressStart: () => void;
  onPressStop: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const shake = useSharedValue(0);
  const grow = useSharedValue(state === 'speakingSelf' ? 1 : 0);
  React.useEffect(() => {
    grow.value = withTiming(state === 'speakingSelf' ? 1 : 0, { duration: reduceMotion ? 0 : 200 });
    if (state !== 'error' || reduceMotion) return;
    const step = (value: number) => withTiming(value, { duration: 85, easing: Easing.inOut(Easing.ease) });
    shake.value = withSequence(step(-3), step(3), step(-2), step(0));
  }, [grow, reduceMotion, shake, state]);
  const circleMotion = useAnimatedStyle(() => ({
    transform: [{ translateX: shake.value }, { scale: 1 + grow.value * 0.12 }],
  }));
  const handlers = React.useRef({ onPressStart, onPressStop });
  handlers.current = { onPressStart, onPressStop };
  // Keep the recognizer stable when talking state changes; replacing an active
  // recognizer would cancel the hold as soon as recording starts.
  const hold = React.useMemo(() => Gesture.LongPress()
    .enabled(!disabled).minDuration(0).maxDistance(72)
    .shouldCancelWhenOutside(false).runOnJS(true)
    .onStart(() => handlers.current.onPressStart())
    .onFinalize(() => handlers.current.onPressStop()), [disabled]);
  const view = STATE_STYLES[state];
  const ringCount = state === 'speakingSelf' ? 3 : state === 'speakingOther' ? 1 : 0;

  return (
    <View style={[styles.circleWrap, { minHeight: size + 30 }]}>
      {Array.from({ length: ringCount }).map((_, index) => (
        <PttRipple
          key={index}
          mode={state === 'speakingSelf' ? 'ripple' : 'soft'}
          delay={index * 220}
          size={size + 22 + index * 22}
          color={view.ring}
          borderWidth={1}
        />
      ))}
      <GestureDetector gesture={hold}><Animated.View collapsable={false} accessible
        accessibilityState={{ disabled }}
        accessibilityRole="button"
        accessibilityLabel="Нажмите и удерживайте, чтобы говорить"
        style={[
          styles.circle,
          { width: size, height: size, borderRadius: size / 2, backgroundColor: view.circle },
          circleMotion,
        ]}
      >
        <Image source={RADIO_ICON} style={{ width: Math.round(size * 0.42), height: Math.round(size * 0.42) }} resizeMode="contain" />
      </Animated.View></GestureDetector>
    </View>
  );
}

function PttRipple({
  mode,
  delay = 0,
  size,
  color,
  borderWidth,
}: {
  mode: 'ripple' | 'soft';
  delay?: number;
  size: number;
  color: string;
  borderWidth: number;
}) {
  const progress = useSharedValue(0);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      progress.value = 0;
      progress.value = mode === 'ripple'
        ? withRepeat(withTiming(1, { duration: 1350, easing: Easing.out(Easing.ease) }), -1, false)
        : withRepeat(withTiming(1, { duration: 850, easing: Easing.inOut(Easing.ease) }), -1, true);
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelAnimation(progress);
    };
  }, [delay, mode, progress]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      {
        scale:
          mode === 'ripple'
            ? interpolate(progress.value, [0, 1], [0.86, 1.28])
            : interpolate(progress.value, [0, 1], [1, 1.08]),
      },
    ],
    opacity:
      mode === 'ripple'
        ? interpolate(progress.value, [0, 0.7, 1], [0.5, 0.18, 0])
        : interpolate(progress.value, [0, 1], [0.72, 0.3]),
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.ring,
        { width: size, height: size, borderRadius: size / 2, borderColor: color, borderWidth },
        animatedStyle,
      ]}
    />
  );
}

function RadioStatusText({
  state,
  title,
  hint,
  hintDanger = false,
}: {
  state: RadioState;
  title: string;
  hint: string;
  hintDanger?: boolean;
}) {
  const color = STATE_STYLES[state].label;
  return (
    <View style={styles.statusWrap}>
      <View style={[styles.statusLabel, { borderColor: STATE_STYLES[state].labelBorder }]}>
        <Text style={[styles.statusLabelText, { color }]} numberOfLines={1} translate>{title}</Text>
      </View>
      <Text style={[styles.statusHint, hintDanger && styles.statusHintDanger]}>{hint}</Text>
    </View>
  );
}

export function PttOverlay({ navigationState }: { navigationState?: unknown }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= 1024;
  const user = useAuth((s) => s.user);
  const workspace = useAuth((s) => s.workspace);
  const connected = useConnectionStatus();
  const role = user && workspace ? workspaceRole(user, workspace) : user?.role;
  const isWaiter = role === 'WAITER';
  const [open, setOpen] = React.useState(false);
  const [hostSize, setHostSize] = React.useState<{ width: number; height: number } | null>(null);
  const [channel, setChannel] = React.useState<PttChannel>(() => defaultChannelForRole(role));
  const [onlineCount, setOnlineCount] = React.useState(0);
  const [busySpeaker, setBusySpeaker] = React.useState<{ id: string; name?: string } | null>(null);
  const [joined, setJoined] = React.useState<{ channel: PttChannel; wav: boolean } | null>(null);
  const ready = !!user?.id && connected && joined?.channel === channel;
  const nativeWav = ready && joined.wav;
  const opusSender = useAudioPttSender(channel, ready && !nativeWav, workspace);
  const wavSender = useAndroidWavSender(channel, nativeWav);
  const sender = nativeWav ? wavSender : opusSender;
  const opusReceiver = useAudioPttReceiver(channel, !!user?.id, nativeWav);
  const wavReceiver = useAndroidWavReceiver(channel, nativeWav);
  const playingSpeaker = wavReceiver.speaker ?? opusReceiver.speaker;
  const stopRadio = sender.stop;
  const closeRadio = React.useCallback(() => {
    stopRadio();
    setOpen(false);
  }, [stopRadio]);

  // Кнопка рации у официанта — только на «Столах», списке «Заказов» и «Профиле».
  // Прячем на «Меню», подробном заказе и в личном кабинете.
  const cabinetOpen = useRadioVisibility((s) => s.cabinetOpen);
  const shiftGateOpen = useRadioVisibility((s) => s.shiftGateOpen);
  const adminTablesOpen = useRadioVisibility((s) => s.adminTablesOpen);
  const overlayOpen = useRadioVisibility((s) => s.blockingOverlays > 0);
  const { temporary } = useBottomPanelHistory();
  const waiterNav = React.useMemo(() => isWaiter ? readWaiterNav(navigationState) : null, [isWaiter, navigationState]);
  // PWA WaiterApp: picking a table opens the menu and cart, where the radio is hidden; any tab change, including
  // coming back to «Столы / Заказ», shows the tables again with the radio while the table stays selected.
  // Every table pick sets tabletMenuOpen (TablesScreen), even the same table again; a tab change clears it.
  const cartTableId = useCart((s) => s.tableId);
  const waiterTab = waiterNav?.tab;
  const tabletMenuOpen = useRadioVisibility((s) => s.tabletMenuOpen);
  React.useEffect(() => { useRadioVisibility.setState({ tabletMenuOpen: false }); }, [waiterTab]);
  const tabletOrdering = width >= terminalTabletWidth && !!cartTableId && tabletMenuOpen;
  const screenAllowsRadio = React.useMemo(() => {
    if (overlayOpen) return false;
    if (!isWaiter || !waiterNav) return true;
    if (shiftGateOpen) return false;
    const { tab, ordersLeaf } = waiterNav;
    if (!tab) return true;
    if (tab === 'Menu') return false;
    if (tab === 'Tables' && tabletOrdering) return false;
    if (tab === 'Orders') return ordersLeaf !== 'OrderDetail';
    if (tab === 'Profile') return !cabinetOpen;
    return true;
  }, [overlayOpen, isWaiter, waiterNav, cabinetOpen, shiftGateOpen, tabletOrdering]);

  React.useEffect(() => {
    if (!screenAllowsRadio) closeRadio();
  }, [screenAllowsRadio, closeRadio]);
  // Имя последнего говорившего (из channel_busy) — фолбэк на время
  // воспроизведения, если бэкенд не кладёт senderName в аудио-сообщение.
  const lastSpeakerNameRef = React.useRef<string | undefined>(undefined);
  // На широком экране PWA использует общий нижний отступ без запаса под навигацию официанта.
  const floatingBottom = isWaiter && !wide
    ? waiterLayout.navBarHeight + spacing.lg + insets.bottom
    : insets.bottom + spacing.xl;


  // Последний выбранный канал переживает перезапуск приложения.
  React.useEffect(() => {
    let cancelled = false;
    void AsyncStorage.getItem(PTT_CHANNEL_STORAGE_KEY).catch(() => null).then((stored) => {
      if (cancelled) return;
      setChannel(isPttChannel(stored) ? stored : defaultChannelForRole(role));
    });
    return () => {
      cancelled = true;
    };
  }, [role]);

  React.useEffect(() => {
    if (!user?.id) return undefined;
    void startPttBackgroundRuntime(channel).catch(error => console.warn('[ptt] Фоновая рация недоступна:', error));
    return () => {
      void stopPttBackgroundRuntime();
    };
    // Runtime должен жить всё время авторизованной staff-сессии.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  React.useEffect(() => {
    updatePttBackgroundChannel(channel);
  }, [channel]);

  // PWA 67f9ef0: канал считается подключённым только после ack именно этого канала;
  // повторяем join с нарастающей паузой (0.5 → 5 с), пока сокет на связи.
  React.useEffect(() => {
    if (!user?.id) return undefined;
    const sock = getSocket();
    let revision = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reset = () => {
      revision++;
      clearTimeout(timer);
      setJoined(null);
      setOnlineCount(0);
    };
    const join = () => {
      reset();
      const expected = revision;
      const attempt = (delay: number) => {
        if (expected !== revision || !sock.connected) return;
        const options = radioJoinOptions(channel);
        sock.timeout(3000).emit(PTT_EVENTS.JOIN, options,
          (error: Error | null, ack?: { ok?: boolean; channel?: PttChannel; onlineCount?: number; nativeWav?: boolean }) => {
            if (expected !== revision) return;
            if (!error && ack?.ok && (ack.channel === undefined || ack.channel === channel)) {
              if (typeof ack.onlineCount === 'number') setOnlineCount(ack.onlineCount);
              const wav = options.nativeWav && ack.nativeWav === true;
              setJoined({ channel, wav });
              setPttBackgroundWavMode(wav);
            } else {
              timer = setTimeout(() => attempt(Math.min(5000, delay * 2)), delay);
            }
          });
      };
      attempt(500);
    };
    join();
    sock.on('connect', join);
    sock.on('disconnect', reset);
    return () => {
      revision++;
      clearTimeout(timer);
      sock.off('connect', join);
      sock.off('disconnect', reset);
    };
  }, [channel, user?.id]);

  React.useEffect(() => {
    const sock = getSocket();
    const onPresence = (payload: PttPresencePayload) => {
      if (payload.channel === channel) setOnlineCount(payload.onlineCount);
    };
    const onBusy = (payload: PttBusyPayload) => {
      if (payload.channel === channel || payload.channel === 'general') {
        setBusySpeaker({ id: payload.speaker?.id ?? 'unknown', name: payload.speaker?.name });
        if (payload.speaker?.name) lastSpeakerNameRef.current = payload.speaker.name;
      }
    };
    const onFree = (payload: PttFreePayload) => {
      if (payload.channel === channel || payload.channel === 'general') setBusySpeaker(null);
    };
    const onDisconnect = () => {
      setJoined(null);
      setBusySpeaker(null);
      setOnlineCount(0);
    };
    sock.on(PTT_EVENTS.PRESENCE, onPresence);
    sock.on(PTT_EVENTS.CHANNEL_BUSY, onBusy);
    sock.on(PTT_EVENTS.CHANNEL_FREE, onFree);
    sock.on('disconnect', onDisconnect);
    return () => {
      sock.off(PTT_EVENTS.PRESENCE, onPresence);
      sock.off(PTT_EVENTS.CHANNEL_BUSY, onBusy);
      sock.off(PTT_EVENTS.CHANNEL_FREE, onFree);
      sock.off('disconnect', onDisconnect);
    };
  }, [channel]);

  const changeChannel = (next: PttChannel) => {
    if (next === channel) return;
    sender.stop();
    setBusySpeaker(null);
    setChannel(next);
    updatePttBackgroundChannel(next);
  };

  // Keep the radio busy until the buffered audio finishes playing.
  const receivingFromOther =
    !sender.talking && (!!playingSpeaker || (!!busySpeaker && busySpeaker.id !== user?.id));
  const speakerName =
    playingSpeaker?.name ?? busySpeaker?.name ?? lastSpeakerNameRef.current ?? 'Сотрудник';
  const state: RadioState = !connected
    ? 'error'
    : sender.talking
      ? 'speakingSelf'
      : receivingFromOther
        ? 'speakingOther'
        : 'ready';

  const statusTitle =
    state === 'error'
      ? 'Ошибка подключения'
      : state === 'speakingSelf'
        ? 'Вы говорите'
        : state === 'speakingOther'
          ? `Говорит: ${speakerName}`
          : ready ? 'Готово к разговору' : 'Подключаем канал…';

  const statusHint =
    state === 'error'
      ? 'Восстанавливаем связь…'
      : state === 'speakingSelf'
        ? 'Отпустите для остановки'
        : state === 'speakingOther'
          ? 'Дождитесь освобождения канала'
          : !ready ? 'Ожидаем соединения с рацией'
            : (sender.deniedReason ?? (sender.preparing ? 'Подключаем микрофон…' : 'Нажмите и удерживайте'));
  const outerView = STATE_STYLES[state];

  return (
    <View pointerEvents="box-none" style={styles.overlayHost} collapsable={false}
      onLayout={(event) => { const { width: w, height: h } = event.nativeEvent.layout; setHostSize((old) => old?.width === w && old.height === h ? old : { width: w, height: h }); }}>
      <SheetPortalProvider>
      <RadioLauncher
        visible={!!hostSize && screenAllowsRadio && (open || temporary === 0)}
        opened={open}
        bottom={floatingBottom}
        state={state}
        palette={{ circle: outerView.circle, bubble: outerView.bubble, shadow: colors.primary }}
        forceDocked={adminTablesOpen}
        hostSize={hostSize}
        onOpen={() => setOpen(true)}
      />

      <BottomSheet
        visible={open}
        onClose={closeRadio}
        inline
        openingMotion="radio"
        sheet
        panelStyle={styles.pttSheet}
        maxHeight="55%"
        draggable={!sender.talking}
        bodyDraggable={false}
        backdropColor="rgba(0,0,0,0.3)"
        bodyStyle={styles.sheetBody}
        headerContent={<View style={styles.radioHeader}>
          <RadioHeader onClose={closeRadio} />
          <RadioChannelTabs channel={channel} onChange={changeChannel} />
          <RadioMetaRow onlineCount={onlineCount} />
        </View>}
      >
        <PushToTalkCircle
          state={state}
          size={wide ? CIRCLE_SIZE_WIDE : CIRCLE_SIZE}
          disabled={!ready || state === 'error' || receivingFromOther}
          onPressStart={() => void sender.start()}
          onPressStop={sender.stop}
        />
        <RadioStatusText
          state={state}
          title={statusTitle}
          hint={statusHint}
          hintDanger={state === 'ready' && !!sender.deniedReason}
        />
      </BottomSheet>
      <SheetPortalHost />
      </SheetPortalProvider>
    </View>
  );
}

const styles = StyleSheet.create({
  overlayHost: { ...StyleSheet.absoluteFillObject, zIndex: 200, elevation: 20 },
  sheetBody: {
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
  },
  pttSheet: {
    width: '100%',
    maxWidth: 576,
    alignSelf: 'center',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  title: { fontSize: fontSize.xl, fontWeight: '600', color: colors.textPrimary },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioHeader: { paddingHorizontal: spacing.lg },
  channelTabs: { flexGrow: 0, marginBottom: spacing.md },
  channels: { gap: spacing.sm },
  channelChip: {
    flexShrink: 0,
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  channelChipActive: {
    borderColor: 'transparent',
    backgroundColor: 'transparent',
  },
  channelPill: { borderRadius: 999, backgroundColor: colors.primary },
  channelText: { fontSize: fontSize.sm, lineHeight: 20, fontWeight: '500', color: colors.textSecondary },
  channelTextActive: { color: colors.white },
  metaOnline: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: spacing.md,
  },
  metaOnlineText: { fontSize: fontSize.sm, color: colors.textMuted },
  greenDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success },
  circleWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
  },
  ring: {
    position: 'absolute',
  },
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusWrap: { alignItems: 'center', gap: 6, paddingBottom: spacing.xs },
  statusLabel: {
    maxWidth: '90%',
    borderWidth: 1,
    borderRadius: 999,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.lg,
    paddingVertical: 5,
  },
  statusLabelText: { fontSize: fontSize.sm, fontWeight: '600' },
  statusHint: { fontSize: 13, color: colors.textMuted },
  statusHintDanger: { color: colors.danger, fontWeight: '500' },
});
