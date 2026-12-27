// Modules for tests/helpers/screen.cjs `load`: the named ones as given, the listed source files for real, everything else
// of the app as opaque nodes with their own names.
const { load } = require('./screen.cjs');

exports.appModules = (hooks, known = {}, sources = {}, width = 390) => {
  const loaded = {};
  const base = {
    react: hooks,
    'react-native': { StyleSheet: { create: (value) => value, flatten: (value) => value }, useWindowDimensions: () => ({ width, height: 900 }),
      View: 'View', Image: 'Image', Linking: { openURL: async () => {} }, BackHandler: { addEventListener: () => ({ remove() {} }) } },
    '@/lib/i18n': { useT: () => (text) => text },
    '@/lib/api': { api: {}, apiError: (error) => error.message },
    '@/theme': { colors: {}, spacing: {}, fontSize: {}, radius: {}, ThemeScope: 'ThemeScope', useThemeColor: () => (value) => value },
    '@/components/useGuardedEditorClose': { useGuardedEditorClose: (dirty, close) => ({ dirty, close, markSaved() {} }) },
  };
  const modules = new Proxy({}, { has: () => true, get(_, name) {
    if (name in known) return known[name];
    if (sources[name]) return loaded[name] ??= load(sources[name], modules);
    return base[name] ?? new Proxy({}, { get: (_target, part) => String(part) });
  } });
  return modules;
};
