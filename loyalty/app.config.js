const { existsSync } = require('node:fs');
const { join } = require('node:path');

/** Of Firebase: without it an Android build works, but receives no notifications. See README, «Уведомления». */
const SERVICES = './google-services.json';

/** app.json and what depends on the keys: the address by which Google returns to the app on iPhone, and Firebase on Android. */
module.exports = ({ config }) => {
  const push = existsSync(join(__dirname, SERVICES));
  const id = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  const iosUrlScheme = `com.googleusercontent.apps.${id?.replace('.apps.googleusercontent.com', '')}`;
  return {
    ...config,
    extra: { ...config.extra, push },
    android: { ...config.android, ...(push && { googleServicesFile: SERVICES }) },
    plugins: [...config.plugins, ...(id ? [['@react-native-google-signin/google-signin', { iosUrlScheme }]] : [])],
  };
};
