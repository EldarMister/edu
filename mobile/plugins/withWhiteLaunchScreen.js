const { AndroidConfig, withAndroidColors, withAndroidColorsNight, withAndroidStyles } = require('@expo/config-plugins');

const COLOR = 'launch_background';
/** The app's dark background (src/theme/palette darkPalette.background). */
const DARK = '#101010';
const TOOLS = 'http://schemas.android.com/tools';

/**
 * A plain white launch screen, so the launch animation (src/features/splash) takes over without a flash
 * or an icon in between:
 * - Android 12+ draws its system splash on white with a transparent icon instead of the launcher icon;
 * - the app window stays white until React Native draws the animation.
 * Expo's own splash config (app.json "splash", no image) makes the pre-12 launch window white.
 * In dark system mode (values-night) all of it is the app's dark background instead.
 */
module.exports = function withWhiteLaunchScreen(config) {
  config = withAndroidColors(config, (mod) => {
    mod.modResults = AndroidConfig.Colors.assignColorValue(mod.modResults, { name: COLOR, value: '#FFFFFF' });
    return mod;
  });
  config = withAndroidColorsNight(config, (mod) => {
    for (const name of [COLOR, 'splashscreen_background']) {
      mod.modResults = AndroidConfig.Colors.assignColorValue(mod.modResults, { name, value: DARK });
    }
    return mod;
  });
  return withAndroidStyles(config, (mod) => {
    const resources = mod.modResults.resources;
    resources.$ = { ...resources.$, 'xmlns:tools': TOOLS };
    const styles = resources.style ?? [];
    const style = (name) => {
      const found = styles.find((entry) => entry.$.name === name);
      if (!found) throw new Error(`withWhiteLaunchScreen: style ${name} is missing`);
      return found;
    };
    const setItem = (entry, name, value, attributes = {}) => {
      entry.item = (entry.item ?? []).filter((item) => item.$.name !== name);
      entry.item.push({ $: { name, ...attributes }, _: value });
    };
    setItem(style('AppTheme'), 'android:windowBackground', `@color/${COLOR}`);
    const launch = style('Theme.App.SplashScreen');
    setItem(launch, 'android:windowSplashScreenBackground', `@color/${COLOR}`, { 'tools:targetApi': '31' });
    setItem(launch, 'android:windowSplashScreenAnimatedIcon', '@android:color/transparent', { 'tools:targetApi': '31' });
    return mod;
  });
};
