const { AndroidConfig, withAndroidColors, withAndroidColorsNight, withAndroidStyles } = require('@expo/config-plugins');

const COLOR = 'app_window_background';
/** The app's dark background (src/theme/palette darkPalette.background). */
const DARK = '#101010';

/**
 * The window under the app's views, seen only in gaps (the keyboard resizing the screen, a transition):
 * the app's own background, white or, in dark system mode (values-night), the dark one.
 * The launch screen is expo-splash-screen's (app.json): always dark with the e, held until the launch
 * animation (src/features/splash) draws the same e in the same place.
 */
module.exports = function withWindowBackground(config) {
  config = withAndroidColors(config, (mod) => {
    mod.modResults = AndroidConfig.Colors.assignColorValue(mod.modResults, { name: COLOR, value: '#FFFFFF' });
    return mod;
  });
  config = withAndroidColorsNight(config, (mod) => {
    mod.modResults = AndroidConfig.Colors.assignColorValue(mod.modResults, { name: COLOR, value: DARK });
    return mod;
  });
  return withAndroidStyles(config, (mod) => {
    const theme = (mod.modResults.resources.style ?? []).find((entry) => entry.$.name === 'AppTheme');
    if (!theme) throw new Error('withWindowBackground: style AppTheme is missing');
    theme.item = (theme.item ?? []).filter((item) => item.$.name !== 'android:windowBackground');
    theme.item.push({ $: { name: 'android:windowBackground' }, _: `@color/${COLOR}` });
    const splash = mod.modResults.resources.style.find((entry) => entry.$.name === 'Theme.App.SplashScreen');
    if (splash) {
      splash.item = (splash.item ?? []).filter((item) => item.$.name !== 'android:windowLightStatusBar');
      splash.item.push({ $: { name: 'android:windowLightStatusBar' }, _: 'false' });
    }
    return mod;
  });
};
