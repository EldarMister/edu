import { View } from '@/components/themed';
import React from 'react';
import { AppState, PermissionsAndroid, Platform, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import { Asset } from 'expo-asset';
import { createStore } from 'zustand/vanilla';
import { Text } from '@/components/typography';
import { Toggle } from '@/components/ui';
import { colors, fontSize, spacing } from '@/theme';
import { handMetrics, PinchGesture, type HandSample, type Point } from './gesture';
import { HandTargetContext, HandTargetRegistry, type TargetHit } from './targets';
import { HandControlContext, HandPointerContext, type HandPointerState, type HandStatus as Status } from './context';
import { HandPointer } from './HandPointer';
import { waitForCameraForeground } from './cameraLifecycle';
import { HAND_ERRORS, trackerErrorMessage, type TrackerPhase } from './errors';

const STATUS: Record<Status, string> = {
  off: 'Управление выключено', loading: 'Подключаем камеру и модель…', searching: 'Покажите руку камере',
  found: 'Рука обнаружена', paused: 'Камера остановлена. Включите тумблер для продолжения.', error: 'Управление выключено',
};
const CameraWebView = React.memo(WebView);
const TRACKER_ORIGINS = ['file://*'];
let assetPromise: Promise<string> | null = null;
function loadTracker() {
  if (!assetPromise) assetPromise = (async () => {
    const asset = Asset.fromModule(require('../../../assets/hand-control/tracker.html'));
    // PWA model.ts: a failed model download asks to check the connection and retry.
    await asset.downloadAsync().catch(() => { throw new Error(HAND_ERRORS.modelLoad); });
    if (!asset.localUri) throw new Error(HAND_ERRORS.modelLoad);
    return asset.localUri;
  })().finally(() => { assetPromise = null; });
  return assetPromise;
}

function sameHit(a: TargetHit, b: TargetHit) {
  return a.target === b.target && a.revision === b.revision && a.layerVersion === b.layerVersion
    && a.bounds.x === b.bounds.x && a.bounds.y === b.bounds.y && a.bounds.width === b.bounds.width && a.bounds.height === b.bounds.height;
}

/** Camera frames stay inside the local WebView worker; only landmarks reach native UI. */
export function KitchenHandControlProvider({ activeLayer, children }: { activeLayer: string; children: React.ReactNode }) {
  const [registry] = React.useState(() => new HandTargetRegistry());
  registry.activeLayer = activeLayer;
  const targets = React.useMemo(() => ({ registry, layer: 'board' }), [registry]);
  const [status, setStatus] = React.useState<Status>('off');
  const [error, setError] = React.useState('');
  const [trackerUri, setTrackerUri] = React.useState<string | null>(null);
  const [pointer] = React.useState(() => createStore<HandPointerState>(() => ({ cursor: null, highlight: null })));
  const surface = React.useRef<View>(null);
  const web = React.useRef<WebView>(null);
  const generation = React.useRef(0);
  const requested = React.useRef(false);
  const requestingPermission = React.useRef(false);
  const phase = React.useRef<TrackerPhase>('loading');
  const gesture = React.useRef(new PinchGesture<TargetHit>());
  const position = React.useRef<Point | null>(null);
  const lastSample = React.useRef(0);
  const sampleVersion = React.useRef(0);
  const processing = React.useRef(false);
  const layerChangedAt = React.useRef(0);
  const geometry = React.useRef({ x: 0, y: 0, width: 0, height: 0 });

  const clearPointer = React.useCallback(() => {
    sampleVersion.current++;
    gesture.current.reset(); position.current = null;
    lastSample.current = 0;
    const { cursor, highlight } = pointer.getState();
    if (cursor || highlight) pointer.setState({ cursor: null, highlight: null });
  }, [pointer]);
  const stop = React.useCallback((next: Status = 'off') => {
    generation.current++; requested.current = false;
    web.current?.injectJavaScript('window.stopHandTracking?.();true;');
    setTrackerUri(null); setStatus(next); clearPointer();
  }, [clearPointer]);
  const start = React.useCallback(async () => {
    const epoch = ++generation.current;
    requested.current = true; phase.current = 'loading'; setError(''); setStatus('loading');
    try {
      if (Platform.OS === 'android') {
        // Android's own permission activity temporarily backgrounds our activity.
        // Keep that request alive, but never open the camera while still outside it.
        requestingPermission.current = true;
        try {
          const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
          if (permission !== PermissionsAndroid.RESULTS.GRANTED) throw new Error(HAND_ERRORS.permission);
          if (!await waitForCameraForeground(AppState)) {
            if (epoch === generation.current) stop('paused');
            return;
          }
        } finally { requestingPermission.current = false; }
      }
      if (epoch !== generation.current || !requested.current) return;
      const source = await loadTracker();
      if (epoch !== generation.current || !requested.current) return;
      surface.current?.measureInWindow((x, y, width, height) => { geometry.current = { x, y, width, height }; });
      setTrackerUri(source);
    } catch (cause) {
      if (epoch !== generation.current) return;
      stop('error'); setError(cause instanceof Error && cause.message ? cause.message : HAND_ERRORS.generic);
    }
  }, [stop]);
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', state => { if (state !== 'active' && requested.current && !requestingPermission.current) stop('paused'); });
    return () => { sub.remove(); generation.current++; requested.current = false; web.current?.injectJavaScript('window.stopHandTracking?.();true;'); };
  }, [stop]);
  React.useEffect(() => { layerChangedAt.current = Date.now(); clearPointer(); }, [activeLayer, clearPointer]);
  const enabled = status === 'loading' || status === 'searching' || status === 'found';
  React.useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => { if (lastSample.current && Date.now() - lastSample.current > 450) clearPointer(); }, 150);
    return () => clearInterval(timer);
  }, [enabled, clearPointer]);

  const onSample = React.useCallback(async (sample: HandSample | null) => {
    if (!requested.current) return;
    if (Date.now() - layerChangedAt.current < 400) { clearPointer(); return; }
    if (sample && (!Array.isArray(sample.landmarks) || typeof sample.confidence !== 'number' || !Number.isFinite(sample.aspect))) sample = null;
    const metrics = handMetrics(sample);
    if (!metrics) { clearPointer(); setStatus('searching'); return; }
    // Native measurements can outlast a camera frame. Avoid accumulating
    // overlapping measurements, but process hand loss immediately.
    if (processing.current) return;
    const now = Date.now();
    if (lastSample.current && now - lastSample.current > 450) clearPointer();
    const elapsed = Math.min(100, now - lastSample.current);
    lastSample.current = now;
    setStatus('found');
    const bounds = geometry.current;
    const desired = { x: bounds.x + metrics.point.x * Math.max(0, bounds.width - 1), y: bounds.y + metrics.point.y * Math.max(0, bounds.height - 1) };
    if (!position.current) position.current = desired;
    if (!gesture.current.locked) {
      const alpha = 1 - Math.exp(-elapsed / 65);
      position.current = { x: position.current.x + (desired.x - position.current.x) * alpha, y: position.current.y + (desired.y - position.current.y) * alpha };
    }
    const point = { ...position.current };
    const version = sampleVersion.current;
    const pinch = gesture.current;
    processing.current = true;
    try {
      // The pinch captures its target from fresh frames; the moving highlight reads cached ones.
      let hit = pinch.locked ? pinch.lockedTarget
        : pinch.willLock(metrics.pinch, now) ? await registry.hit(point) : await registry.hover(point, now);
      if (version !== sampleVersion.current || !requested.current || Date.now() - now > 450) return;
      const clicked = pinch.update(metrics.pinch, now, hit);
      // Same control in the same place: keep the object, so the highlight frame does not re-render.
      const shown = pointer.getState().highlight;
      if (hit && shown && sameHit(hit, shown)) hit = shown;
      pointer.setState({ cursor: { ...point, locked: pinch.locked }, highlight: hit });
      if (clicked) {
        await registry.activate(clicked, () => requested.current && version === sampleVersion.current && Date.now() - now <= 450);
        if (version === sampleVersion.current) clearPointer();
      }
    } finally {
      processing.current = false;
    }
  }, [registry, clearPointer, pointer]);
  // Loading the file avoids three large string/base64 copies across JS, Java and
  // WebView, which exhaust the standard Android heap on lower-memory devices.
  const source = React.useMemo(() => trackerUri ? { uri: trackerUri } : undefined, [trackerUri]);
  const allowTrackerNavigation = React.useCallback((request: { url: string }) => request.url === 'about:blank' || request.url === trackerUri, [trackerUri]);
  const onCameraError = React.useCallback(() => { stop('error'); setError('Не удалось открыть камеру. Включите управление снова.'); }, [stop]);
  const onCameraMessage = React.useCallback((event: { nativeEvent: { data: string } }) => {
    if (!requested.current || event.nativeEvent.data.length > 20_000) return;
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'ready') { phase.current = 'running'; setStatus('searching'); }
      else if (data.type === 'sample') void onSample(data.sample);
      else if (data.type === 'paused') stop('paused');
      else if (data.type === 'error') { const message = trackerErrorMessage(data.message, phase.current); stop('error'); setError(message); }
    } catch { /* Ignore malformed messages; they cannot activate a native control. */ }
  }, [onSample, stop]);
  const toggle = React.useCallback(() => { if (requested.current) stop(); else void start(); }, [start, stop]);
  const control = React.useMemo(() => ({ enabled, status, error, toggle }), [enabled, status, error, toggle]);
  return (
    <HandTargetContext.Provider value={targets}>
      <HandControlContext.Provider value={control}>
        <HandPointerContext.Provider value={pointer}>
          <View ref={surface} collapsable={false} style={styles.surface} onLayout={() => {
            clearPointer(); surface.current?.measureInWindow((x, y, width, height) => { geometry.current = { x, y, width, height }; });
          }}>
            {children}
            {trackerUri && <View pointerEvents="none" style={styles.tracker}>
              <CameraWebView ref={web} source={source}
                originWhitelist={TRACKER_ORIGINS} javaScriptEnabled domStorageEnabled={false} allowFileAccess
                allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
                allowingReadAccessToURL={trackerUri}
                allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false} mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
                onShouldStartLoadWithRequest={allowTrackerNavigation}
                onError={onCameraError} onMessage={onCameraMessage} />
            </View>}
            <HandPointer />
          </View>
        </HandPointerContext.Provider>
      </HandControlContext.Provider>
    </HandTargetContext.Provider>
  );
}

export function KitchenHandControlSetting({ bare = false }: { bare?: boolean } = {}) {
  const control = React.useContext(HandControlContext);
  if (!control) return null;
  return <View style={bare ? undefined : styles.setting}>
    <View style={styles.row}>
      <Text style={styles.label} translate>Управление рукой</Text>
      <Toggle accessibilityLabel="Управление рукой" checked={control.enabled} onChange={control.toggle} />
    </View>
    {(control.enabled || control.status === 'paused') && <Text style={styles.status} translate>{STATUS[control.status]}</Text>}
    {!!control.error && <Text accessibilityRole="alert" style={[styles.status, { color: colors.danger }]} translate>{control.error}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  surface: { flex: 1 }, tracker: { position: 'absolute', bottom: 0, left: 0, width: 1, height: 1, opacity: 0 },
  setting: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md, marginTop: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.sm },
  label: { fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  status: { fontSize: fontSize.xs, color: colors.textMuted, marginTop: 4 },
});
