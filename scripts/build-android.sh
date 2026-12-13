#!/usr/bin/env bash
# Build the signed Android release: an AAB for Google Play and an APK to install directly.
#
# Always in this order, so the app can never carry an old or untested website:
#   tests -> website -> copy into the app -> signed build -> check the result.
#
# First time on a computer: run scripts/android-signing.ps1 (it needs the signing password).
# Every upload to Google Play needs a higher versionCode in android/app/build.gradle.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f android/keystore.properties ]; then
  echo "STOP: this computer is not set up for signing yet." >&2
  echo "Run scripts/android-signing.ps1 first." >&2
  exit 1
fi

echo "==> tests"
npm test

echo "==> website"
npm run build

echo "==> copy the website into the app"
npx cap sync android

# Android Studio brings its own Java and the Android tools.
export JAVA_HOME="${JAVA_HOME:-/c/Program Files/Android/Android Studio/jbr}"
export ANDROID_HOME="${ANDROID_HOME:-$(cygpath -m "$LOCALAPPDATA")/Android/Sdk}"
echo "==> signed build"
(cd android && sh ./gradlew --console=plain bundleRelease assembleRelease)

echo "==> check the result"
AAB=android/app/build/outputs/bundle/release/app-release.aab
APK=android/app/build/outputs/apk/release/app-release.apk
node scripts/check-android-build.mjs "$AAB" "$APK"

echo
echo "For Google Play: $AAB"
echo "To install directly: $APK"
