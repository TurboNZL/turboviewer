#!/bin/bash
# The key the Android app is signed with, for GitHub Actions (build.yml, native-app.yml): the TurboSuite key, kept encrypted in TurboNZL/turboengine
# (signing/README.md); this repository holds only its passphrase, as the secret TURBOSUITE_SIGNING_PASS. An APK with any other key cannot update the
# installed app, so when the passphrase is there and the key cannot be read, the build stops. Only a build without the secret (a fork) uses the public
# debug key, and that one is never attached to a release (SIGNED_WITH).
set -euo pipefail
if [ -z "${SUITE_PASS:-}" ]; then echo "::warning::no TURBOSUITE_SIGNING_PASS: signing with the public debug key"; echo "SIGNED_WITH=debug" >> "$GITHUB_ENV"; exit 0; fi
if ! curl -fsSL --retry 6 --retry-all-errors "${KEY_URL:-https://raw.githubusercontent.com/TurboNZL/turboengine/main/signing/turbosuite-android.jks.enc}" -o "$RUNNER_TEMP/suite.enc" \
  || ! openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -in "$RUNNER_TEMP/suite.enc" -out "$RUNNER_TEMP/release.jks" -pass env:SUITE_PASS; then
  echo "::error::the signing key could not be read; an APK with another key cannot update the app"; exit 1
fi
{ echo "SIGNED_WITH=suite"; echo "ANDROID_KEYSTORE_PATH=$RUNNER_TEMP/release.jks"; echo "ANDROID_KEYSTORE_PASSWORD=$SUITE_PASS"; echo "ANDROID_KEY_ALIAS=turbosuite"; echo "ANDROID_KEY_PASSWORD=$SUITE_PASS"; } >> "$GITHUB_ENV"
echo "Signing with the TurboSuite key"
