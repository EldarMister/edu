// `react-native` for the libraries the app uses (Reanimated, SVG, gestures): their browser builds expect React Native Web.
export * from 'react-native-web';
export const Touchable = { Mixin: {} };
export const TurboModuleRegistry = { get: () => null, getEnforcing: () => new Proxy({}, { get: () => () => undefined }) };
