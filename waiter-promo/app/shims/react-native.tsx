// What the EDU POS code sees as `react-native` in the browser: the browser
// implementation of React Native, answering as an Android phone.
import * as React from 'react';
import * as Web from 'react-native-web';
import { askDialog } from '../dialog';

export * from 'react-native-web';

export const Platform = {
  OS: 'android', Version: 35, isPad: false, isTV: false, isTesting: false,
  constants: { Release: '15', Brand: 'EDU', Model: 'Phone' },
  select: (options: Record<string, unknown>) => options.android ?? options.native ?? options.default,
};
export const Alert = {
  alert(title?: string, message?: string, buttons?: { text?: string; style?: string; onPress?: () => void }[], options?: { cancelable?: boolean; onDismiss?: () => void }) {
    askDialog(title ?? '', message ?? '', buttons?.length ? buttons : [{ text: 'OK' }], options);
  },
};
const schemeListeners = new Set<(value: { colorScheme: string }) => void>();
let scheme: 'light' | 'dark' | null = null;
const systemScheme = () => matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
export const Appearance = {
  getColorScheme: () => scheme ?? systemScheme(),
  setColorScheme(next: 'light' | 'dark' | 'unspecified' | null) { scheme = next === 'light' || next === 'dark' ? next : null; announce(); },
  addChangeListener(listener: (value: { colorScheme: string }) => void) { schemeListeners.add(listener); return { remove: () => { schemeListeners.delete(listener); } }; },
};
const announce = () => schemeListeners.forEach(listener => listener({ colorScheme: Appearance.getColorScheme() }));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!scheme) announce(); });
export function useColorScheme() {
  return React.useSyncExternalStore(change => { const item = Appearance.addChangeListener(change); return () => item.remove(); }, Appearance.getColorScheme);
}
const granted = async () => true;
const nothing = async () => undefined;
export const NativeModules: Record<string, unknown> = {

};
export class NativeEventEmitter { addListener() { return { remove() {} }; } removeAllListeners() {} }
// The real phone always has the app in front; a hidden browser tab must not look like a locked phone to it.
const resumes = new Set<(state: string) => void>(); // Возврат в приложение, например из настроек телефона.
Object.assign(window, { __resume: () => [...resumes].forEach((l) => l('active')) });
export const AppState = { currentState: 'active', isAvailable: true, addEventListener: (kind: string, l: (state: string) => void) => { if (kind === 'change') resumes.add(l); return { remove() { resumes.delete(l); } }; } };
const backHandlers: (() => boolean | null | undefined)[] = [];
export const BackHandler = {
  addEventListener(_event: string, handler: () => boolean | null | undefined) {
    backHandlers.push(handler);
    return { remove: () => { const i = backHandlers.indexOf(handler); if (i >= 0) backHandlers.splice(i, 1); } };
  },
  exitApp() {},
};
export const pressBack = () => { for (const handler of [...backHandlers].reverse()) if (handler()) return; };
export const Linking = {
  openURL: async (url: string) => { if (/^https:/.test(url)) window.open(url, '_blank', 'noopener'); else dispatchEvent(new CustomEvent('phone:link', { detail: url })); },
  openSettings: nothing, sendIntent: nothing, canOpenURL: granted, getInitialURL: async () => null,
  addEventListener: () => ({ remove() {} }),
};
export const Share = { share: async () => ({ action: 'dismissedAction' }) };
export const PermissionsAndroid = { PERMISSIONS: {}, RESULTS: { GRANTED: 'granted' }, request: async () => 'granted', check: granted };
export const ToastAndroid = { SHORT: 0, LONG: 1, show() {} };
export const AccessibilityInfo = {
  isReduceMotionEnabled: async () => false, isReduceTransparencyEnabled: async () => false, isScreenReaderEnabled: async () => false,
  addEventListener: () => ({ remove() {} }), announceForAccessibility() {}, setAccessibilityFocus() {},
};
export const findNodeHandle = () => null;
// The computer types on its own keyboard: nothing ever slides over the phone's screen.
const WebKeyboard = (Web as unknown as { Keyboard: Record<string, unknown> }).Keyboard;
export const Keyboard = { ...WebKeyboard, addListener: () => ({ remove() {} }), isVisible: () => false, metrics: () => undefined, scheduleLayoutAnimation() {},
  dismiss() { (document.activeElement as HTMLElement | null)?.blur(); } };

// Browser text has no native line measurement; report one line, which is all the app asks about.
type LayoutEvent = { nativeEvent: { layout: { width: number; height: number } } };
type TextExtras = { onTextLayout?: (event: unknown) => void; onLayout?: (event: LayoutEvent) => void; maxFontSizeMultiplier?: number; allowFontScaling?: boolean;
  adjustsFontSizeToFit?: boolean; minimumFontScale?: number; textBreakStrategy?: string; lineBreakStrategyIOS?: string };
const WebText = (Web as unknown as { Text: React.ComponentType<Record<string, unknown>> }).Text;
export const Text = React.forwardRef<unknown, TextExtras & Record<string, unknown>>(function Text({ onTextLayout, maxFontSizeMultiplier, allowFontScaling,
  adjustsFontSizeToFit, minimumFontScale, textBreakStrategy, lineBreakStrategyIOS, ...props }, ref) {
  const { onLayout } = props as TextExtras;
  const measured = onTextLayout ? (event: LayoutEvent) => {
    onLayout?.(event);
    const { width, height } = event.nativeEvent.layout;
    onTextLayout({ nativeEvent: { lines: [{ x: 0, y: 0, width, height, ascender: height * .78, descender: height * .22, capHeight: height * .6, baseline: height * .78, text: '' }] } });
  } : onLayout;
  // Телефон сам уменьшает подпись, которая не помещается; браузер этого не умеет.
  const node = React.useRef<HTMLElement | null>(null), set = React.useRef({ own: '', ours: '' });
  React.useLayoutEffect(() => {
    const element = node.current; if (!element || !adjustsFontSizeToFit) return;
    // Размер, заданный экраном, может лежать прямо на элементе: вернуть его, а не стереть.
    if (element.style.fontSize !== set.current.ours || !set.current.ours) set.current.own = element.style.fontSize;
    element.style.fontSize = set.current.own; set.current.ours = '';
    const size = parseFloat(getComputedStyle(element).fontSize), range = document.createRange(); range.selectNodeContents(element);
    const need = range.getBoundingClientRect().width, room = element.getBoundingClientRect().width;
    if (room > 0 && need > room + .5) { element.style.fontSize = `${size * Math.max(minimumFontScale ?? .5, room / need * .99)}px`; set.current.ours = element.style.fontSize; }
  });
  const both = (element: HTMLElement | null) => { node.current = element; if (typeof ref === 'function') ref(element); else if (ref) (ref as React.MutableRefObject<unknown>).current = element; };
  return <WebText {...props} {...(measured ? { onLayout: measured } : {})} ref={adjustsFontSizeToFit ? both : ref}/>;
});

// The app asks which field is being typed into; the browser build only knows the DOM element.
const WebInput = (Web as unknown as { TextInput: { State: Record<string, unknown> } }).TextInput;
WebInput.State.currentlyFocusedInput ??= () => { const field = document.activeElement; return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field : null; };

// В браузерной версии нет absoluteFillObject, а экраны клиента на нём держатся.
const fill = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 };
export const StyleSheet = Object.assign(Object.create(null), Web.StyleSheet, { absoluteFillObject: fill, absoluteFill: (Web.StyleSheet as unknown as { absoluteFill: object }).absoluteFill, create: Web.StyleSheet.create, flatten: Web.StyleSheet.flatten, compose: Web.StyleSheet.compose, hairlineWidth: 1 / Math.max(1, Math.round(devicePixelRatio)) });
export const ActionSheetIOS = { showActionSheetWithOptions() {} };
