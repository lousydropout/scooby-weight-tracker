# Scooby

The [React Native and Expo prototype](mobile/README.md) includes local testing instructions and the iOS release checklist. The web tracker and AWS deployment remain independent.

[Open the tracker](https://scooby.doingcloudstuff.com/). Sign in with an approved email address and the one-time code. A cached installation may need a reload after the upgrade from the PIN screen.

Tap a weigh-in to edit its weight, local date, time or note, or to delete it. Undo is available for ten seconds. After that, use **Settings → Deleted weigh-ins** to restore it. Deleted items stay in DynamoDB and are excluded from the chart and current weight. All approved accounts share the same history and editing rights.

## Shared profiles, graphs and photos

The app opens on the signed-in person’s profile. Tap the name at the top to switch between pets and people. Select **＋ Add pet** in that menu or choose **Settings → Add pet**. Enter a unique pet name of up to 32 characters. Creating the profile opens its empty history. All three approved members can log and manage readings and photos for every pet and person. Adding a pet does not change sign-in permissions.

Open **Log weight** from any profile and choose the method. The app starts on **Pet only** when viewing a pet and **Person only** when viewing a person. You can switch methods, people and pets without closing the form.

- **Pet only** saves the selected pet’s scale reading. No human measurement is recorded.
- **Person + pet** uses the combined scale reading minus the weight of the person alone. The form previews the result and identifies who will receive any note or photo. Both weights save in one transaction. For example, 151.7 lb together minus 142.6 lb alone saves 9.1 lb for the pet and 142.6 lb for the person. Editing, deleting or restoring one record later leaves the other unchanged.
- **Person only** saves the selected person’s scale reading.
- Tap a chart for the full-screen view. Pick a preset or exact start and end dates. Pinch or use + and − to zoom. Drag or use the arrows to pan. Tap a point to inspect it and tap the weight above the chart to find it in history.
- Choose **Camera** or **Library** while logging or editing a weight to save a picture to that profile’s gallery for the weigh-in date. Editing or deleting the reading later leaves the gallery unchanged. Open a reading to see a link to the day’s photos.

## Photos

Open **Photos → Add photos**, select one or more files, then review their dates and captions. Each profile can have several pictures and readings on the same day, or pictures without any weigh-in. The app suggests the camera’s local capture date when available. Use **Apply to undated** to fill missing dates together, or choose any date individually. The **+** beside a day suggests that date for all selected files.

Review the selection before uploading. Keep Scooby open until the upload finishes. If the connection drops, retry in the same review screen. Each file has a unique request ID. Confirmed uploads drop out of the queue. Closing the app discards unsent selections.

Open a thumbnail to change the date, caption, or image, or to pick a single favorite per day. Moving or deleting the favorite clears that selection. **Deleted photos** restores removed images. Saving a replacement overwrites the previous image. Keep originals in your own photo library.

Image processing happens on the device. The browser must be able to decode each source file, up to 32 MiB. The app uploads a resized JPEG up to 1,440 pixels and 240 KiB, a thumbnail up to 16 KiB, the original capture time when available, and the chosen date and caption. The new JPEGs omit EXIF metadata, including GPS. Photos share the same three-member access as weights.

## Presentation mode

Tap **Present** from Photos, History or the full-screen chart. The start date defaults to one calendar year ago. Choose any start date or **All time**, then press **Play**.

Days and readings always run oldest first. The day’s favorite comes first in both modes. **Shuffle** randomly orders the remaining pictures once per run, keeping them stable as you scrub and reshuffling on replay. **Chronological** uses capture time, falling back to upload time. Extra photos keep the chart on the last actual weight. If a day has no photos the previous picture keeps its date. Before the first reading, only the photo appears. Deleted entries and dates before the selected range are excluded.

Use the slider or arrows to move between slides, or choose a speed from 0.5× to 4×. Playback pauses when you leave the tab or tap **Edit** on a reading. Presentation photos are buffered in memory, with only the current and next image retained for playback.

## Installing on iPhone or iPad

Tap **Add to Home Screen** on the sign-in page or dashboard for the [iOS installation steps](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios). The prompt stays hidden while entering a code and in the installed app. Dismissing the banner or tapping **Got it** saves one preference in that browser. Reopen the guide under **Settings → Add to Home Screen**. An iOS browser tab cannot reliably detect a separate Home Screen installation.

## Architecture

- The React PWA in `web/` uses Vite. The service worker caches the app shell and static assets. The app keeps readings and the short-lived access token in memory. A connection is required to open history or save.
- The dedicated Cognito pool permits only administrator-created accounts. `POST /auth/session` handles email codes, refresh and logout. Sessions last up to 60 days, with refresh-token rotation in a Secure, HttpOnly, SameSite=Strict cookie on the API host. Access tokens expire after 15 minutes.
- API Gateway checks the Cognito JWT and scope on both weight routes. Both Python 3.13 handlers also check issuer, app client, token type and a list of allowed Cognito subjects. Keep that list in both Lambdas. Never include members or credentials in the frontend.
- `GET /me?format=history` resolves the default profile from the verified Cognito subject and returns the allowed profiles. `GET /{profile}?format=history` returns readings and photo metadata. The server pages through both DynamoDB partitions. `GET /{profile}?format=photo&id={id}` fetches an older weigh-in attachment on demand. `POST /{profile}` accepts JSON actions `add`, `edit`, `delete` and `restore`. Each change carries a request UUID for retries. A stale version or duplicate primary key returns 409.
- The original UTC `datetime` is the stable key. Edits set `measuredAt`. Existing items start at version zero. A deletion adds `removedAt`. No data migration is required.

The current PWA requests `?format=history&pets=1` for the full roster, including a map from pet ID to display name. Earlier builds keep their original profile choices. The existing authenticated `POST /{name}` route accepts `POST /pets` with `action=addPet`, a pet name and a request UUID. A transaction reserves the ID and normalized name in the `registry#pets` partition. Retrying the same request returns the same profile. Only a registered pet ID can be used as a tracker. A paired entry specifies both `pair.person` and `pair.pet`. Older clients can still log for Scooby without the pet field.

Scooby keeps the original DynamoDB partition. New pets use the `pet#` prefix with an immutable UUID. Human readings use a dedicated `person#` prefix. Legacy attachments use `photo#` followed by the profile partition. Gallery metadata and daily favorites use `album#`, and image bytes use `image#`. Include all partition types in backups. Paired entries and photo changes use DynamoDB transactions. No public image URLs or additional AWS storage services are required.

`GET /{profile}?format=gallery` lists gallery metadata. `GET /{profile}?format=gallery-photo&id={uuid}` returns a JPEG as base64. Add `&small=1` for a thumbnail. The authenticated POST route supports `addPhoto`, `editPhoto`, `deletePhoto`, `restorePhoto`, and `favoritePhoto`. A weight add or edit can contain a `galleryPhoto` object to save both together.

## Local verification

GitHub Actions runs four checks on pushes and pull requests. Use Python 3.13, Bun 1.4.5 and Node 24 to run the same checks locally. They need no AWS credentials, live user accounts or Terraform workspace access.

- Lambda tests use Moto and a simulated Cognito client. Both line and branch coverage must reach 90% across `src/`.
- Vitest checks the AWS CDK v2 stack, including the staged Python files, API authorization, table keys, regional domain, certificate reference and retention policies. CI also synthesizes the stack and fails on high or critical dependency advisories in either project.
- Vitest and React Testing Library cover the PWA and service worker. Line, statement, branch and function coverage must each reach 80% overall.
- Playwright exercises the production build configuration with a local API in desktop Chromium and mobile WebKit. The server on `127.0.0.1:4281` uses the Python handlers with a fresh in-memory DynamoDB table per test. Login uses a fake code. Tests never send email or write to the live tracker.

The [Scooby tests workflow](https://github.com/lousydropout/scooby-weight-tracker/actions/workflows/tests.yml) has read-only access to repository contents. Scooby's Actions settings allow external actions only at the pinned commits for `actions/checkout`, `actions/setup-node` and `actions/setup-python`. When upgrading one, add the reviewed commit SHA to **Settings → Actions → General** before updating `.github/workflows/tests.yml`. Remove the old entry after the new run passes.

Bun manages the root project and `web/` separately. Commit each `bun.lock` with its corresponding package changes. Use `bun run test` to run Vitest with the project settings. The shorter `bun test` invokes Bun's own runner. Keep Node 24 installed for the CDK CLI and other Node-based tools. When upgrading Bun, update both `packageManager` fields and the version and SHA-256 in `.github/actions/setup-js/action.yml`.

From the repository root, run the Lambda tests and the infrastructure checks.

```sh
python3.13 -m venv .venv
. .venv/bin/activate
python -m pip install -r tests/requirements.txt
AWS_ACCESS_KEY_ID=testing AWS_SECRET_ACCESS_KEY=testing AWS_DEFAULT_REGION=us-west-2 \
  AWS_EC2_METADATA_DISABLED=true PYTHONPATH=src python -B -m coverage run -m unittest discover -s tests -v
python tests/check_coverage.py
bun install --frozen-lockfile --ignore-scripts
bun audit --audit-level=high
bun run build
bun run test
bun run synth
```

Keep the virtual environment active for the browser tests. Install the browser binaries on first use and after Playwright upgrades. On Linux, add `--with-deps` to the install command if system libraries are missing.

```sh
cd web
bun install --frozen-lockfile --ignore-scripts
bun audit --audit-level=high
bun run typecheck
bun run test
bun run build
bunx --no-install playwright install chromium webkit
bun run test:e2e
```

Backend coverage is in `coverage/python.json`. Open `web/coverage/index.html` for frontend coverage. Playwright keeps failed traces in `web/test-results/`. The browser test build goes to `web/.e2e-dist/` so it stays separate from the release in `web/dist/`.

For local UI work point `VITE_API_URL` at a mock API. The production API permits only the two Scooby HTTPS origins. Keep mock settings out of the release.

## Deployment and recovery

The private release was deployed directly to AWS in the personal account in us-west-2. The PWA bucket and CloudFront distribution are managed separately. Keep the private Cognito state and membership files outside the repository. `ops/provision_auth.py` is for initial provisioning or adding approved members with the **existing** state file. It suppresses invitations. Removing someone from the input alone does not revoke access. Remove their subject from both the allowlist and the profile mapping on both Lambdas and disable the account in Cognito.

**AWS CDK manages the live API.** The `ScoobyApi` CloudFormation stack in the personal account in `us-west-2` owns the two functions, their invocation permissions, the table and API Gateway resources. `bun run synth` produces the local template and stages the Python files in `cdk.out/`. Review the [stack inventory and release checks](infra/README.md) before future changes. The legacy Terraform workspace was not modified. Avoid applying its old configuration to CDK-managed resources.

For an emergency direct release, verify the account and current revisions and save private copies of both Lambda packages, configuration, site and data. Deploy the contents of `src/` at the root of the Lambda archive to both handlers. Keep JWT protection on the data routes throughout. Upload built assets before the HTML and worker, revalidate both entry points, then invalidate the Scooby CloudFront cache. Check anonymous reads and writes return 401, test the session endpoint and verify the history against the backup without making test writes.

For recovery, use a known working private release of both functions and the PWA. Never revert to the public PIN build or remove the gateway authorizer. Do not restore an old table snapshot over newer readings.
