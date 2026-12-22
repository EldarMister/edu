/** app.json and, once there is a key for iPhone, the address by which Google returns to the app there. */
module.exports = ({ config }) => {
  const id = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (!id) return config;
  const iosUrlScheme = `com.googleusercontent.apps.${id.replace('.apps.googleusercontent.com', '')}`;
  return { ...config, plugins: [...config.plugins, ['@react-native-google-signin/google-signin', { iosUrlScheme }]] };
};
