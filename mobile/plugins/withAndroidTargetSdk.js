const fs = require('node:fs');
const path = require('node:path');
const { AndroidConfig, withDangerousMod, withGradleProperties, withProjectBuildGradle } = require('@expo/config-plugins');

// Expo SDK 52's generated Android project defaults to target API 34.
module.exports = function withAndroidTargetSdk(config) {
  config = withGradleProperties(config, (mod) => {
    AndroidConfig.BuildProperties.updateAndroidBuildProperty(mod.modResults, 'android.compileSdkVersion', '36');
    AndroidConfig.BuildProperties.updateAndroidBuildProperty(mod.modResults, 'android.targetSdkVersion', '36');
    return mod;
  });

  config = withProjectBuildGradle(config, (mod) => {
    const dependency = /classpath\(['"]com\.android\.tools\.build:gradle(?::[^'"]+)?['"]\)/;
    if (!dependency.test(mod.modResults.contents)) throw new Error('Android Gradle Plugin dependency is missing');
    mod.modResults.contents = mod.modResults.contents.replace(dependency, "classpath('com.android.tools.build:gradle:8.10.1')");
    return mod;
  });

  return withDangerousMod(config, ['android', (mod) => {
    const wrapper = path.join(mod.modRequest.platformProjectRoot, 'gradle/wrapper/gradle-wrapper.properties');
    const contents = fs.readFileSync(wrapper, 'utf8');
    const distribution = /gradle-[\d.]+-(?:all|bin)\.zip/;
    if (!distribution.test(contents)) throw new Error('Gradle wrapper distribution is missing');
    fs.writeFileSync(wrapper, contents.replace(distribution, 'gradle-8.11.1-bin.zip'));
    return mod;
  }]);
};
