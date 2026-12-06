// react-native-background-actions ships ios/Package.swift, and its podspec compiles every ios/*.swift,
// so Xcode builds the Swift package manifest as app code and fails with
// "Unable to find module dependency: 'PackageDescription'". The pod needs only the .h/.m files.
const fs = require('fs');
const path = require('path');

const manifest = path.join(__dirname, '..', 'node_modules', 'react-native-background-actions', 'ios', 'Package.swift');
if (fs.existsSync(manifest)) {
  fs.rmSync(manifest);
  console.log('fix-ios-pods: removed react-native-background-actions/ios/Package.swift');
}
