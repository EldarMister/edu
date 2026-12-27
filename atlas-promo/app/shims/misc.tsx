// Small Expo modules the driver's screens import. Cameras, contacts and documents do not exist in the simulator.
import * as React from 'react';
import { View } from 'react-native-web';
import { createRoot } from 'react-dom/client';
import { setStatusBar } from '../bridge';
declare const __APP_VERSION__: string, __VARIANT__: string;
const absent = async () => ({ canceled: true, assets: null });
const refused = { status: 'denied', granted: false, canAskAgain: false };

// expo
export const registerRootComponent = (App: React.ComponentType) => { createRoot(document.getElementById('root')!).render(<App/>); };
// expo-status-bar
export const StatusBar = ({ style }: { style?: string }) => { React.useEffect(() => { setStatusBar(style ?? 'auto'); }, [style]); return null; };
// expo-splash-screen, expo-keep-awake
export const setOptions = () => undefined, preventAutoHideAsync = async () => true, hide = () => undefined, hideAsync = async () => undefined;
export const activateKeepAwakeAsync = async () => undefined, deactivateKeepAwake = async () => undefined;
// expo-glass-effect
export const GlassView = View, isGlassEffectAPIAvailable = () => false, isLiquidGlassAvailable = () => false;
// expo-camera
export const CameraView = View, useCameraPermissions = () => [refused, async () => refused, async () => refused];
// expo-image-picker, expo-document-picker, expo-image-manipulator, expo-contacts, expo-clipboard, expo-sharing
export const launchImageLibraryAsync = absent, launchCameraAsync = absent, getDocumentAsync = absent;
export const requestCameraPermissionsAsync = async () => refused, requestMediaLibraryPermissionsAsync = async () => refused, requestPermissionsAsync = async () => refused;
export const getCameraPermissionsAsync = async () => refused, getMediaLibraryPermissionsAsync = async () => refused;
export const UIImagePickerPreferredAssetRepresentationMode = { Compatible: 'compatible', Current: 'current', Automatic: 'automatic' };
export const manipulateAsync = async (uri: string) => ({ uri, width: 0, height: 0 }), SaveFormat = { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' };
export const isAvailableAsync = async () => false, presentContactPickerAsync = async () => null, shareAsync = async () => undefined;
export const setStringAsync = async (text: string) => { await navigator.clipboard?.writeText(text).catch(() => undefined); return true; }, getStringAsync = async () => '';
// expo-device
export const osName = 'Android', osVersion = '15', isDevice = false, totalMemory = 8 * 1024 ** 3, modelName = 'Simulator', brand = 'Atlas';
// expo/fetch
export const fetch = (...args: Parameters<typeof window.fetch>) => window.fetch(...args);
// expo-constants and the pickers
export const Picker = Object.assign((props: object) => <View {...props}/>, { Item: View });
export const DateTimePickerAndroid = {
  open({ value, onChange }: { value: Date; onChange?: (event: { type: string }, date?: Date) => void }) {
    const input = document.createElement('input'); input.type = 'date'; input.valueAsDate = value; input.style.cssText = 'position:fixed;left:50%;top:40%;opacity:0'; document.body.append(input);
    input.onchange = () => { const date = input.valueAsDate; if (date) onChange?.({ type: 'set' }, date); input.remove(); }; input.oncancel = () => input.remove(); input.showPicker();
  },
};
export default Object.assign(() => null, { expoConfig: { version: __APP_VERSION__, extra: { appVariant: __VARIANT__, expectedRole: __VARIANT__.toUpperCase() }, android: { package: __VARIANT__ === 'driver' ? 'atlas.pro' : 'atlas.kg' } },
  nativeAppVersion: __APP_VERSION__, easConfig: null });
