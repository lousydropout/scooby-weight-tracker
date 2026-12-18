# Scooby for iPhone

The [Expo project](https://expo.dev/accounts/lousydropout/projects/scooby) uses the same private family API and email-code sign-in as the PWA. The mobile client talks to Cognito directly. Signing in opens your own history. Tap your name to switch people, switch pets or create a permanent pet profile. The gold + opens a personal, pet or paired weigh-in. In Together mode the form tells you which profile gets the note and photo.

The chart shows a range and its change in pounds. Tap a point to inspect it. Open an entry to edit it or move it to trash. Restore it in Settings for that profile. Gallery photos belong to the date independently of individual weigh-ins. Bulk photo imports, gallery management, full-screen chart controls and presentations remain in the PWA. This version has no Apple Health integration.

## Local development

Use Bun 1.4.5 and Node 24 from the mobile directory. Native projects, Expo state, signing files, generated bundles and local environment files are ignored. Run the automated checks from a clean checkout with the following commands.

~~~sh
cd mobile
bun install --frozen-lockfile
bun run typecheck
bun run test
bun audit
python3 -m venv ../.venv
../.venv/bin/python -m pip install -r ../tests/requirements.txt
PYTHON=../.venv/bin/python bun run test:api
~~~

The integration test spawns a loopback server on a random port, uses Moto and the real Lambda handlers, then shuts down. The phone and web app use the same pure TypeScript source in web/src for measurement validation, paired calculations and calendar days. The Expo app has a separate Bun lockfile. The two dependency overrides address advisories in minimatch through Expo fingerprinting and css-what through react-native-svg. Recheck both when upgrading Expo.

For a manual local session, start the mock API in one terminal from mobile. Start Expo in another. These commands assume a simulator or one Android emulator with adb port forwarding.

~~~sh
../.venv/bin/python tests/server.py
~~~

~~~sh
# Android emulator only
adb reverse tcp:4282 tcp:4282
adb reverse tcp:8087 tcp:8087

EXPO_PUBLIC_SCOOBY_MOCK=1 bunx expo start --localhost --port 8087 --clear
~~~

Check for **Local test account** under the sign-in form. Use any synthetic email such as qa@example.org and code 123456. The fixture uses isolated credentials, a temporary database and an independent device storage namespace. It requires a development bundle. Restart the server to reset the fixture. Clear only the test app’s local data or sign out before resetting a fixture with unsynced writes.

## Account and device storage

- Authorization and the family roster come from the backend. All approved family members can manage all profiles. A refresh token is stored in SecureStore after the API approves the current profile. The access token stays in memory. Simultaneous requests share one rotation.
- Each account has a device-only key for its encrypted SQLite snapshot. The snapshot contains visited histories, gallery metadata and pending writes, including unsynced JPEGs. Full gallery photos are fetched on demand. An optional app lock gates access when the app returns to the foreground. It is a UI lock and uses the operating system’s biometric or device authentication.
- Saves enter the local queue before sending. Retries reuse the original UUID and expected record version. Sync runs on foreground, reconnect, manual retry and periodically while open. It does not require background execution. After conflicts, check the current data before discarding the pending change and entering it again. A lost response may mean the server already saved it.
- Sign out after syncing to clear this member’s local snapshot, key, session and reminder. Remote token revocation is best effort if disconnected. An expired session requires signing back in as the same member to recover local changes. Uninstalling can destroy unsynced changes.
- Daily reminders are local. The app does not register for remote push notifications. Photos and notes are shared with the household. Camera and system library selection are optional.

## Release configuration

This checkout is linked to @lousydropout/scooby. The application identifier is com.doingcloudstuff.scooby. Its availability on your Apple team remains to be checked. For a new checkout, obtain the existing **public app client ID** using the personal AWS account. This is the only AWS value needed by the binary. Keep credentials, pool membership, client secrets and Apple keys out of the bundle.

~~~sh
cd mobile
umask 077
APP_CLIENT=$(aws lambda get-function-configuration --region us-west-2 \
  --function-name scooby-stirred-heron-get \
  --query Environment.Variables.SCOOBY_CLIENT --output text) &&
  printf 'EXPO_PUBLIC_COGNITO_CLIENT_ID=%s\n' "$APP_CLIENT" > .env.local
unset APP_CLIENT
~~~

A regular development run without the test flag uses the live family service. For the release archive run the checks below with that flag unset. The preparation script creates a dedicated one-line .env.production.local file from the public identifier. The repository-level .easignore limits the archive to the mobile app, that generated file and four shared modules. The pre-install hook checks for that file. Keep it on the machine running EAS CLI. A remote Git checkout alone does not have this file.

~~~sh
unset EXPO_PUBLIC_SCOOBY_MOCK
bun run prepare:ios
bun run eas-build-pre-install
bunx expo install --check
bunx expo-doctor@latest
bun run export:ios
bun run check:ios
bunx eas-cli@28.5.0 project:info
bunx eas-cli@28.5.0 config --platform ios --profile production --non-interactive
bunx eas-cli@28.5.0 build:inspect -p ios -e production -s archive -o "$(mktemp -d)/archive"
~~~

To test native project generation without Xcode, use a fresh copy of the archive. Change into its mobile directory, run a frozen Bun install and run the following commands. The generated native directory belongs in that temporary copy.

~~~sh
bunx expo prebuild --platform ios --no-install
bun run export:ios
bun run check:ios
~~~

The export contains JavaScript bytecode and assets. A signed iOS binary still requires a separate build. The app uses platform encryption via CryptoKit, Keychain and TLS. Confirm the encryption declaration and permissions with the Apple account holder before submission.

## First TestFlight build

**Stop here for local preparation.** The next commands consume cloud build capacity or upload to Apple. Only run them after release approval. Use the original checkout and the linked Expo account. Verify active Apple Developer membership, team, App Store Connect access and the bundle ID before creating or selecting signing credentials.

~~~sh
bunx eas-cli@28.5.0 build --platform ios --profile production
~~~

Check the selected app, build number, signing team and the returned EAS build ID. Select or create the matching App Store Connect record and use the exact build ID to avoid submitting a different build.

~~~sh
bunx eas-cli@28.5.0 submit --platform ios --profile production --id "$EAS_BUILD_ID"
~~~

After processing, add the build to the intended internal TestFlight group. The [Expo iOS submission guide](https://docs.expo.dev/submit/ios/) describes the Apple setup and submission process. No tester is automatically granted access to the family API.

### What to test on a real iPhone

1. Request a code for an invited account. Check code autofill and the initial profile. Relaunch, switch profiles and verify access to an existing family photo.
2. Enable Face ID, background the app and verify it stays locked on cancellation. Return from the camera and ensure the in-progress note and attachment survive.
3. Use real, agreed readings only on the live service. Check the combined calculation and photo destination. Confirm the result in the PWA. Keep fictional profiles in the local fixture.
4. Check an offline save, reconnect and verify that it appears exactly once. Test conflicting edits in the fixture.
5. Schedule a reminder, verify delivery on the device and disable it. Sign out and check that reopening requires an email code.
