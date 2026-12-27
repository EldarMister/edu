// expo, expo-constants, expo-crypto, expo-network, expo-splash-screen, expo-system-ui, expo-device, expo-asset: ровно то, что спрашивают экраны официанта.
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { networkOnline, onNetwork } from '../bridge';
declare const __APP_VERSION__: string;
export const registerRootComponent = (App: React.ComponentType) => { createRoot(document.getElementById('root')!).render(<App/>); };
export const requireNativeModule = (name?: string) => new Proxy({}, { get: () => () => (name === 'ExpoPushTokenManager' ? Promise.resolve('film') : undefined) }), requireOptionalNativeModule = (name: string) => (name === 'EduPower' ? { isIgnoringBatteryOptimizations: () => !(window as any).__FIRST || !!(window as any).__POWER, openBatteryOptimizationSettings: () => 'list' } : null);
let id = 0;
export const randomUUID = () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}`;
export const getNetworkStateAsync = async () => ({ isConnected: networkOnline(), isInternetReachable: networkOnline(), type: 'WIFI' });
export const addNetworkStateListener = (listener: (state: object) => void) => ({ remove: onNetwork(() => listener({ isConnected: networkOnline(), isInternetReachable: networkOnline(), type: 'WIFI' })) });
export const setOptions = () => undefined, preventAutoHideAsync = async () => true, hide = () => undefined, hideAsync = async () => undefined;
export const setBackgroundColorAsync = async () => undefined;
export const osName = 'Android', osVersion = '15', isDevice = true, modelName = 'Phone', brand = 'EDU', deviceName = 'Phone', DeviceType = {}, deviceType = 1;
export class Asset { constructor(public uri: string) {} localUri = this.uri; static fromModule(m: string | { uri: string }) { return new Asset(typeof m === 'string' ? m : m.uri); } async downloadAsync() { return this; } }
export default { expoConfig: { version: __APP_VERSION__, extra: { eas: { projectId: 'film' } }, android: { package: 'edu.pos' } }, nativeAppVersion: __APP_VERSION__, nativeBuildVersion: '36', easConfig: null, appOwnership: null, executionEnvironment: 'standalone' };
export const CryptoDigestAlgorithm = { SHA256: 'SHA-256', SHA1: 'SHA-1', MD5: 'MD5' }, digestStringAsync = async (_a: string, text: string) => [...text].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7).toString(16).padStart(8, '0');
