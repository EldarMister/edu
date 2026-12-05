const { withAppBuildGradle } = require('@expo/config-plugins');

const MARKER = '// Package only the ABIs being built';

/**
 * Prebuilt native libraries (WebRTC for LiveKit, FFmpeg, …) ship for every ABI and are packaged even when
 * reactNativeArchitectures leaves some out. Keep the APK to the architectures of the build:
 * scripts/build-apk.cjs passes ARM for phones and adds x86_64 only to QA builds for the emulator.
 */
module.exports = function withPackagedAbis(config) {
  return withAppBuildGradle(config, (mod) => {
    const gradle = mod.modResults;
    if (gradle.contents.includes(MARKER)) return mod;
    const anchor = '    defaultConfig {';
    if (!gradle.contents.includes(anchor)) throw new Error('withPackagedAbis: defaultConfig is missing');
    gradle.contents = gradle.contents.replace(anchor, `${anchor}
        ${MARKER} (plugins/withPackagedAbis.js).
        ndk { abiFilters(*((findProperty('reactNativeArchitectures') ?: 'armeabi-v7a,arm64-v8a').split(',').collect { it.trim() })) }`);
    return mod;
  });
};
