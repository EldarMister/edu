const { withAndroidManifest, withProjectBuildGradle } = require('@expo/config-plugins');

module.exports = function withPttBackgroundService(config) {
  config = withProjectBuildGradle(config, (configWithGradle) => {
    const radioCmakeMarker = '// Keep native radio object paths short on Windows.';
    if (!configWithGradle.modResults.contents.includes(radioCmakeMarker)) {
      configWithGradle.modResults.contents += `
${radioCmakeMarker}
if (org.apache.tools.ant.taskdefs.condition.Os.isFamily('windows')) {
    subprojects { nativeProject ->
        if (nativeProject.name == 'react-native-audio-api') {
            nativeProject.pluginManager.withPlugin('com.android.library') {
                nativeProject.androidComponents.finalizeDsl { androidDsl ->
                    def projectKey = Integer.toHexString(nativeProject.projectDir.canonicalPath.hashCode())
                    def stagingDir = new File(System.getProperty('java.io.tmpdir'), 'edu-ptt-' + projectKey)
                    androidDsl.externalNativeBuild.cmake.buildStagingDirectory(stagingDir)
                }
            }
        }
    }
}
`;
    }
    return configWithGradle;
  });

  return withAndroidManifest(config, (configWithManifest) => {
    const manifest = configWithManifest.modResults.manifest;
    manifest.$ = manifest.$ ?? {};
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] ?? 'http://schemas.android.com/tools';

    const application = manifest.application?.[0];
    if (!application) return configWithManifest;

    application.service = application.service ?? [];
    const serviceName = 'com.asterinet.react.bgactions.RNBackgroundActionsTask';
    let service = application.service.find((item) => item.$?.['android:name'] === serviceName);

    if (!service) {
      service = { $: { 'android:name': serviceName } };
      application.service.push(service);
    }

    service.$ = service.$ ?? {};
    service.$['android:exported'] = 'false';
    service.$['android:foregroundServiceType'] = 'mediaPlayback';
    service.$['tools:node'] = 'merge';

    return configWithManifest;
  });
};
