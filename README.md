# Scooby

[![Scooby tests](https://github.com/lousydropout/scooby-weight-tracker/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/lousydropout/scooby-weight-tracker/actions/workflows/tests.yml?query=branch%3Amain)

Scooby tracks family and pet weights, milestones, notes and photos. Use the [web app](https://scooby.doingcloudstuff.com/) or try the [React Native and Expo prototype](mobile/README.md).

[Run locally](#run-locally) · [Run tests](#local-verification) · [Roadmap](ROADMAP.md) · [PWA usability audit](docs/pwa-ux-audit-2026-12-18.md) · [Prepare for TestFlight](mobile/README.md#release-configuration) · [Deploy to AWS](#deployment-and-recovery)

## Appearance

Open **Settings → Appearance** in either app. **System** is the default and follows the device as it switches between light and dark mode. Choose **Light** or **Dark** to keep that theme. Each browser and mobile installation remembers its own choice across sign-outs. Other family members’ devices are unaffected.

## Run locally

Choose the [web app](#web-app) for a browser or the [Expo app](#expo-app) for a simulator or emulator. Both use the real Python handlers with simulated AWS services. Each server has its own temporary database. No AWS credentials, live account, email delivery or Apple signing are needed.

**Local sign-in** works with `qa@example.org` and code `123456`. The PWA opens on Scooby’s profile. The Expo prototype opens on Vincent’s profile. The web app starts empty. The Expo app includes sample readings for Vincent and Scooby.

### Set up once

Use Bun 1.4.5, Node 24 and Python 3.13. Start each terminal in the repository root, for example `cd ~/src/scooby`. The commands below use a macOS or Linux shell.

```sh
python3.13 -m venv .venv
.venv/bin/python -m pip install -r tests/requirements.txt
```

If you use `uv`, you can run these two commands instead, even if `python3.13` is missing from your path.

```sh
uv venv --python 3.13 .venv
uv pip install --python .venv/bin/python -r tests/requirements.txt
```

### Web app

Run the following in one terminal after [setup](#set-up-once).

```sh
cd web
bun install --frozen-lockfile --ignore-scripts
bun run build:e2e && ../.venv/bin/python -B e2e/server.py
```

Open [http://127.0.0.1:4281](http://127.0.0.1:4281) and use the local sign-in above. Use this exact address because the server checks the browser origin. The build points at `/mock` and the same server handles both the app and API. Plain `bun run dev` defaults to the production API, which rejects local sign-in.

After editing the web app, rerun `bun run build:e2e` from `web/` in a second terminal and reload the page. This keeps your sample data. Stop the server with Ctrl+C to reset it. Stop it before running Playwright, which also uses port 4281.

### Expo app

Use an Android emulator with `adb` or an iOS Simulator on macOS with Xcode. Start the emulator or simulator first. Use Expo Go compatible with SDK 58. The local API listens on the development computer’s loopback address, so scanning the QR code on a physical phone won’t reach it.

**Terminal 1** starts the mobile API on port 4282. Leave it running.

```sh
cd mobile
bun install --frozen-lockfile
../.venv/bin/python -B tests/server.py
```

**Terminal 2** starts Expo. Run the two `adb` commands only for Android, with one emulator connected.

```sh
cd mobile
# Android only
adb reverse tcp:4282 tcp:4282
adb reverse tcp:8087 tcp:8087

# Android or iOS
EXPO_PUBLIC_SCOOBY_MOCK=1 bunx expo start --go --localhost --port 8087 --clear
```

Press **a** for Android or **i** for iOS. Look for **Local test account** before entering `qa@example.org` and `123456`. If the label is missing, stop Expo and restart with the mock flag. Without it, the app targets the live family service.

Expo reloads your edits while the API keeps running. To start over, sync or discard pending test writes, sign out and press Ctrl+C in both terminals. Restarting the API resets its database. The app keeps a separate local cache until sign-out.

## Using the web app

On the [live tracker](https://scooby.doingcloudstuff.com/), sign in with an approved email address and the one-time code sent to your inbox.

Tap a weigh-in to edit its weight, local date, time or note, or to delete it. Undo is available for ten seconds. After that, use **Settings → Deleted weigh-ins** to restore it. Deleted items stay in DynamoDB and are excluded from the chart and current weight. All approved accounts share the same history and editing rights.

## Shared profiles, graphs and photos

The PWA opens on Scooby’s history after sign-in and on reload. The signed-in person is preselected for paired weigh-ins and exercise. A reminder link opens the specified pet’s health journal. Tap the name at the top to switch between pets and people. Select **＋ Add pet** in that menu or choose **Settings → Add pet**. Enter a unique pet name of up to 32 characters. Creating the profile opens its empty history. All three approved members can log and manage readings and photos for every pet and person. Adding a pet does not change sign-in permissions.

### Pet profiles

Tap a pet’s portrait or choose **Settings → Edit pet profile**. Add an optional breed, birthday, adoption date and picture. The app saves a small portrait separately from the photo gallery. Your pet’s age appears beside weigh-ins and photos dated on or after its birthday. Renaming keeps the same history.

**Archive pet** hides the profile from the PWA’s profile picker and new weigh-in forms for the family. Choose **Settings → Restore** beside the pet’s name to bring everything back. Archived names remain reserved. Archiving organizes the PWA and leaves data and access permissions intact. Older clients, including the Expo prototype, can still list archived pets.

### Logging a weight

Open **Log weight** from any profile and choose the method. The app starts on **Pet only** when viewing a pet and **Person only** when viewing a person. You can switch methods, people and pets without closing the form.

- **Pet only** saves the selected pet’s scale reading. No human measurement is recorded.
- **Person + pet** uses the combined scale reading minus the weight of the person alone. Choose **Attach note and photo to** to give the note and photo to either profile. The current profile is selected by default. Both weights save in one transaction. For example, 151.7 lb together minus 142.6 lb alone saves 9.1 lb for the pet and 142.6 lb for the person. Editing, deleting or restoring one record later leaves the other unchanged.
- **Person only** saves the selected person’s scale reading.
- Tap a chart for the full-screen view. Pick a preset or exact start and end dates. Pinch or use + and − to zoom. Drag or use the arrows to pan. Tap a point to inspect it and tap the weight above the chart to find it in history. With a keyboard, focus the chart and use the arrow keys to step through readings. Home and End jump to the first and last visible readings.
- Choose **Camera** or **Library** while logging or editing a weight to save a picture to that profile’s gallery for the weigh-in date. Editing or deleting the reading later leaves the gallery unchanged. Open a reading to see a link to the day’s photos.

## Insights in the PWA

Choose a person or pet, then open **Insights**. The comparison ends on that profile’s latest weigh-in. Choose **7 days**, **30 days**, **90 days** or **All time**. Tap the chart to inspect the same dates in full screen.

- The change in pounds and percent uses the last weight recorded on the starting date. When that date falls between weigh-ins, Scooby estimates the starting weight by linear interpolation and labels the comparison **Estimated**. For a shorter history or **All time**, the comparison starts at the first recorded weight. Calculations use unrounded values.
- Tap **3-reading average** to hide or show the dashed line. Each average uses the current and two previous weigh-ins, even if an earlier reading lies outside the chart. The line appears when at least two averages are visible.
- Tap the latest weight or an all-time milestone to open that entry in History. Deleted readings and calculated estimates never count toward milestones. Tied weights link to the earliest occurrence.
- Tap **Compare with a target** to try a single weight or a range. The target applies to the selected profile in the current tab. Switching profiles keeps each comparison separate. Reloading or signing out clears the targets. They are never sent to AWS.

## Photos

Open **Photos → Add photos** and select one or more files. Scooby shows the camera’s local capture time when available. Tap **Gallery date** to see a dot on each date with a weigh-in for the current profile. The count shows how many readings share that date. You can also pick a date without a reading.

Tap a suggested weigh-in to change the gallery date while keeping the original timestamp. Scooby suggests the nearest reading on each side within a week. If both are farther away, it shows the single closest date and its distance. The **+** beside a day starts all selected photos on that date. If several photos lack a timestamp, you can apply a date to all the undated photos together.

**Photos → Find matching photos** checks capture dates on your device against all weigh-ins for the current profile. Choose a batch of photos or, in supported browsers, a folder including its subfolders. On iPhone the web app can search only what you select. The search includes the weigh-in date and two days on either side. Each match appears once, with the earlier weigh-in suggested if two are equally close. Check the pictures you want, then tap **Review** to adjust dates or captions. Use **Select undated photos** to include pictures with missing dates. If only undated photos remain in a small batch, choose dates for the whole batch directly. Review opens the next missing date before you upload.

In landscape, **History** shows rotating photos alongside the graph. The full-screen graph uses photos in its date range. Tap a reading to see that day’s photos when available. Each photo displays its own gallery date. Rotation advances every eight seconds and starts paused with reduced motion. The carousel opens on the newest gallery date. Swipe left on the photo or tap the right arrow for the next photo. Swipe right or tap the left arrow for the previous one. Both gestures and arrows wrap at either end, pause rotation and move the chart to the photo’s assigned gallery date. The play button resumes rotation. The headline and chart follow the visible photo even during rotation. A separate **Latest** line shows the newest recorded weight when it differs. Choosing a chart range filters the photos too. If you select a reading with no photo in the landscape carousel, **Add photo** opens that weigh-in for editing.

A solid dot marks a recorded weight. If several readings share the photo’s date, Scooby keeps the selected reading or picks the latest one. For a date between weigh-ins, Scooby estimates the weight by linear interpolation between the two surrounding readings. A hollow marker, **≈** and **Estimated** identify the estimate. The chart shows weights to one decimal place. Scooby never saves estimates or projects beyond the first or last reading. On the full-screen graph, **Add weigh-in** opens a blank weight field for the photo’s date.

Review the selection before uploading. Keep Scooby open until the upload finishes. If the connection drops, retry in the same review screen. Each file has a unique request ID. Confirmed uploads drop out of the queue. Closing the app discards unsent selections.

Closing a changed weigh-in or photo editor asks whether to keep editing or discard changes. Drafts stay in memory until you save, discard, or leave the app.

### Exporting a profile

Choose the person or pet, then open **Settings → Export history**. Exports cover that profile’s loaded history across all dates, regardless of the current filters. Use **Refresh history** first if someone has just made changes on another device. Files saved to your device are private family data and remain there after sign-out.

- **Download CSV** includes the profile name, local calendar day, UTC timestamp, original weight in pounds and note. It excludes deleted readings and estimates. Formula-like text gets a protective leading apostrophe for spreadsheet apps.
- **Prepare photo ZIP** retrieves saved JPEGs and a CSV index of dates, captions, favorites and older weigh-in attachments. The images have the resolution stored by Scooby. Deleted photos and attachments on deleted readings are excluded. The profile portrait is separate.
- For more than 100 photos, select and download each part in order. Keep the export open until **Download ZIP** appears. Cancelling stops queued work. A failed or stale part can be retried after refreshing history. These files are for personal use and do not contain the full database state.

In **Settings → Export history**, switch **Photo files** to **Originals** to export only verified originals. Each ZIP part holds at most 32 MiB of source files and 100 images. It includes a CSV index. These downloads may contain location metadata.

### Originals and recovery

New PWA gallery uploads, replacements and weigh-in photos save the exact file supplied by the browser in private S3. All three members can download it, including any embedded GPS, camera and capture metadata. iOS can convert files before sharing them with the browser. A Live Photo’s video and Apple Photos edit history may be absent. Keep an independent backup. Profile portraits stay thumbnail-only.

- Open a photo to check **Original saved** and select **Download original**. The app verifies the file’s size and SHA-256 digest. Identical files on the same profile share storage. Each gallery entry still has its own date and caption.
- **Display copy only** means Scooby needs the original from your device. Choose **Photos → Restore originals → Choose originals**, select one or more files and review the side-by-side matches. Matching compares thumbnail pixels and capture times on this device. If the suggested picture is wrong, choose a different gallery photo or skip the file. Only confirmed pairs upload when you tap **Restore**. Existing dates, captions, favorites and weigh-in links stay intact.
- Keep the PWA open during transfer. If a transfer fails, retry before leaving the screen. Scooby checks S3 before saving the gallery link. A failed or cancelled operation may leave an unlinked file. Deleting a gallery entry hides its download and keeps the file for restoration. Replacement switches the active link and keeps previous bytes in S3. There is no automatic purge.

### Browsing and comparing photos

Filter by **year or month**, **Favorites**, or **Without weigh-ins**. Combine them to find, for example, favorite photos from one year that have no recorded weight on the assigned date. An estimated weight still counts as a missing reading. Photos load as you scroll, with a **Show more photos** fallback. The open gallery holds up to 96 recent thumbnails in memory, with at most five thumbnail downloads in flight. The cache keys include profile, photo ID and version. Signing out clears the in-memory caches.

Use **Date groups** for weigh-in counts or **Compact grid** for a continuous view. Tap a thumbnail for full screen. Swipe left for a later photo or right for an earlier one. Navigation follows the assigned gallery date within the current filter. Within a day, capture time takes priority, with upload time as the fallback. Pinch or use + and − to zoom. Drag to pan, then tap the percentage to reset before swiping.

The viewer shows the caption, that day’s weigh-in notes and the pet’s age when available. The headline uses the day’s latest reading. Photos between readings show an estimate. Dates outside recorded history have no weight.

**Then & Now** compares the oldest and newest photos in the current view. For a specific pair, tap **Select**, choose two thumbnails and tap **Then & Now**. Zoom each side separately. The comparison shows elapsed days and the weight difference when both dates have weights.

To move or delete several photos, tap **Select**, pick the photos and choose **Change date** or **Delete**. Review and confirm the action. The app saves each item separately. If the connection fails, check the remaining selection before retrying. Deleted photos can be restored individually.

Tap **Edit** in the full-screen viewer to change the date, caption, or image, or to pick a single favorite per day. Moving or deleting the favorite clears that selection. **Deleted photos** restores removed images. Saving a replacement changes the active photo.

Image processing happens on the device. The browser must be able to decode each source file, up to 32 MiB. Alongside the original, Scooby uploads a display JPEG up to 1,440 pixels and 240 KiB, a medium JPEG up to 800 pixels and 90 KiB, a thumbnail up to 16 KiB, the original capture time when available, and the chosen date and caption. The new JPEGs omit EXIF metadata, including GPS. Photos share the same three-member access as weights.

## Offline recording

Open **Settings → Offline recording → Enable offline recording** while connected. Setup is optional and applies to one signed-in member in that browser.

1. Go offline. Use the regular tracker or reopen the app and choose **Offline recording**. Log a new weight, a paired measurement, a completed exercise session or photos. Exercise progress is saved on this phone about every five seconds and when you stop.
2. Check the pending count. History, edits and deletes still require a connection. The offline calendar cannot show weigh-in matches.
3. Reconnect with Scooby open. If you reopened offline, tap **Reconnect to sync**. Sign in as the same family member if prompted. The app retries temporary failures using the original request IDs. A conflict holds that entry for review while the rest sync. Check the saved history before choosing **Retry this entry** or **Discard local copy**.
4. Each confirmation removes that pending entry and its original photo from browser storage. **Discard local copy** leaves any server copy intact. Sync or discard all pending items before turning off offline recording.

If the app closes during exercise, open **Offline recording** or **Review unfinished exercise**. **Review saved progress** ends the session at the last checkpoint. **Resume exercise** includes time away unless you paused before closing and restarts GPS if it was enabled. Gaps add no estimated distance. Only reviewed sessions that you save are uploaded. The latest seconds can be lost if the app closes before a checkpoint finishes.

Open **Settings → Offline recording → Storage and sync** for an estimate of browser storage used by the whole site, queued payload size, unfinished walks, the oldest pending item, conflicts, retry progress and the latest confirmed upload in this session. The estimate refreshes when you expand it. Older entries may have an unknown size. These diagnostics stay on the device.

The queue stores the profile list, pending entries and selected files in IndexedDB. A device-stored key encrypts these records without an additional PIN. Anyone who can open the unlocked app can access pending entries. Sign-out locks the queue until the same member signs in again. Original files can include location metadata. Clearing website data, reinstalling the PWA or losing browser storage may erase pending items. Keep original photos until sync is confirmed.

## Exercise and pet health

Each pet’s **History** dashboard shows the latest weight and change since the previous reading, today’s exercise, a weekly summary, upcoming or overdue reminders and the four most recent photos by gallery date. The strip runs from earlier dates on the left to later dates on the right. Within a day, it uses capture time when available and upload time otherwise. Tap **Set goals** to share optional daily miles, minutes and walk count with everyone who manages this pet. Goals start off. Leave a field blank to disable it, then save. Changing a goal does not change the exercise journal.

Save as many walks, runs or play sessions as you like on one date. Each session can be edited, deleted or restored separately under **Health**. Two walks count as two sessions on one active day. Both contribute to the day’s progress. Distance goals use the displayed total rounded to hundredths of a mile. Time goals use active seconds, including stationary time unless paused. Walk count includes activities named Walk or Walking, including titles like Morning walk.

Tap the weekly summary or **Insights → Activity**. Switch between day, week (Monday through Sunday) and calendar month. Tap distance or duration to change the chart and tap a day for individual sessions. Time-only sessions count toward duration and streaks. Partial GPS distances contribute only the measured portion and are excluded from the farthest-session record. A streak counts consecutive dates with exercise and stays active through the end of the day after the last session.

**Week vs. last week** compares elapsed weekdays. On Friday both rows run Monday through Friday. Past weeks use all seven days. **Daily averages** covers the last 7 or 30 calendar days through the end of the selected period or today, whichever comes first. Days off count toward the divisor. The colored marks show active dates, oldest on the left. The change in active days compares against the preceding window of the same length. Distance uses only recorded miles. A dash means none of the logged sessions measured distance.

**All-time records** includes the most time and the most sessions in one day, plus the fastest complete five-minute GPS interval. Short edge intervals and sessions with interrupted GPS cannot set the speed record. Tap a record to visit that day.

Select a pet, tap **Exercise**, choose Walk, Run or Play and tap **Start exercise**. GPS is optional. Grant location access only if you want a distance estimate. Keep the app visible and the screen on. Scooby requests a screen wake lock where supported. The browser can suspend GPS while locked or in another app, and reloading or closing the page can lose a session unless you enable offline recording.

**GPS distance** starts on independently of **Save GPS route**. A dash means no distance has been measured. Keep Scooby visible and check the accuracy under the distance. After a temporary error the tracker gives the current watch five seconds to recover, then tries again. It also restarts after 30 seconds without a usable reading. Brief errors between fresh fixes can still count toward distance. Pauses, hidden screens and prolonged outages start a new segment.

If there is no distance after one active minute, check location permission and tap **Retry GPS**. The timer continues. When you stop, **GPS details** in review shows reading counts, interruptions, retries and any permission or visibility issues. These diagnostics stay in the draft on your device and are excluded from uploads. If there is still no measurement, enter miles manually or save time only.

Open **Insights → Activity → Day** and choose **Distance** or **Duration**. **Timeline** places sessions on a local clock. Sessions without start times appear separately. **Totals** compares their duration or distance. Tap a session bar to jump to its five-minute chart. Read from left to right and scroll sideways for longer sessions. Bars use the interval start time. The duration scale runs to five minutes, and distance bars share the same scale across the day. Stripes indicate a gap in distance measurements. Expand **Exact times and distances** for the table.

Tap **Pace** (minutes per mile) or **Speed** (mph) on a measured session to see each interval’s average. Rates use active seconds and unrounded meters. A stationary interval has zero speed and no pace. GPS gaps can reduce the measured speed. Each pace or speed chart scales to its own session. Whole-session rates require positive distance and are hidden for interrupted GPS.

You can also expand **5-minute splits** while tracking, in the review screen, in Health or under the weekly and monthly activity summaries. Each expanded chart has its own metric switch. New tracked sessions keep partial first and last intervals. A walk from 09:03 to 09:17 has four rows ending at 09:05, 09:10, 09:15 and 09:17. Accepted GPS segments crossing a boundary are divided by elapsed time. A dash means there was no measured distance during that interval. Split meters add up to the recorded distance before rounding to miles. Editing start time, duration or distance drops the measured breakdown. Old and manually entered sessions have no invented splits.

Use **Pause exercise** to suspend time and GPS together, then **Resume exercise**. Elapsed time includes breaks. Moving time, speed and live pace are estimates from GPS. **Split alerts** adds an on-screen update and a chime on supported devices at five-minute clock marks while recording in the foreground. Pauses keep the clock aligned. Walk review compares active time with up to seven earlier walks and distance with complete measured walks in that group.

**Save GPS route** starts off for every new session. If enabled, the phone draws the trail locally and can retain it with unfinished exercise when offline recording is enabled. Saving with **Keep family route** on stores the path privately with the journal entry in DynamoDB. All three members can choose **View route**. The north-up drawing uses no external map provider. Routes may reveal your home. Turn **Keep family route** off and save to remove it. Deleting the whole entry is reversible and keeps the route for restore. Earlier copies may remain in backups.

Online walks show the signed-in walker, start time and pause status to the family on the pet dashboard. No live coordinates are shared. The dashboard checks about every 30 seconds while visible. Status disappears after 105 seconds without an update. Stopping ends live status before review, and the saved session appears in today’s list after saving and refreshing. Under **Health → Family walk alerts**, each device can opt into generic start and finish notifications for other family members. This works independently of daily reminders. Offline sessions don’t send delayed alerts.

 GPS ignores inaccurate fixes, small movements and implausible jumps. When tracking resumes after a gap, the next fix starts a new segment. Tap **Stop exercise** to check minutes, seconds and miles, correct the distance or clear it to keep time only. Tap **Save exercise** to record it on the selected pet. GPS estimates may be low on short or winding paths. Use **Health → Add entry → Exercise** to enter a past activity manually.

All approved family members can manage each pet’s **Health** journal. Track medication names, dosage and schedule, symptoms, vaccinations, appointments, vet visits, grooming and other events. Edit, delete or restore an entry from the journal. Photos for the same date are linked through the existing gallery. Health records are separate from Memories and videos.

### Family timeline

Open **History → Family timeline** on a pet to see walks and other exercise, weigh-ins, gallery photos, milestones and non-medication journal entries. The dashboard shows the most recent walk based on the word “walk” or “walking” in its activity title. Use the refresh arrow to check for other family members’ changes. Filter the list by activity type, expand notes, or tap a photo to open the viewer.

**Exercised with** defaults to the signed-in person when creating a session. Change it before saving if someone else took the walk. Timed sessions use the local start time, and manual entries can leave it blank. **Logged by** identifies the original signed-in recorder, even if another person edits the entry. Older entries without a known recorder or time stay unlabeled. Activities with no time follow timed entries on the same date. Photos use their gallery date and show a capture time only when the dates match. Deleted entries and future dates stay out of the timeline.

### Reminders

Set a reminder date on any journal entry and optionally repeat every N days. The Health tab flags due items and lists reminders in date order. **Done** clears a one-off reminder or advances a repeat to the next scheduled date after today. This shared action does not create a treatment or dose log.

**Daily notifications** is off by default. It covers all active pets for the browser or installed app where you enable it. On iPhone, install Scooby on the Home Screen and open it there before opting in. Turn it off on that device to unsubscribe. The check runs at 9 AM Pacific, including daylight saving time. If any reminder is due or overdue, the device gets one generic alert linking to a pet with a due item. Check the in-app list even when push is enabled. Device permissions, connectivity and browser support affect delivery.

### Vet report

Choose **Health → Vet report** to prepare a private PDF on the device. It defaults to six months, with a graph and recorded weights, journal entries, vet milestones and all medications marked current. Titles and dosage are included. Notes and up to six chosen photos are optional and start off. Check the file before sharing it. Downloaded copies are outside Scooby’s access controls.

## Memories and milestones

Open **Memories** for the selected pet or person. Choose **Add milestone** to save a title, date, category and optional note. All three family members can manage these events. Tap **Edit** to change or delete a saved event. Restore it from **Deleted milestones**.

- **Photos** belong to a profile and calendar day. Every event on that day shows the same gallery. Use **Add photos** on a milestone to open that date, then choose photos or use the camera. Changing or deleting the milestone leaves photos and weights in place.
- **On this day** shows a photo from the same calendar date in each earlier year with a match. **Then & Now** compares the earliest and latest distinct photo dates. Monthly highlights prefer the earliest starred photo, then the first available photo. Tap a picture for the viewer.
- **Birthdays and adoption anniversaries** use dates from the pet profile. Edit those dates in the profile. Scooby uses February 28 for February 29 anniversaries in non-leap years. A saved event with the same date and category takes the place of the automatic label.
- **Chart markers** show events between the first and last readings. Open the full-screen chart and tap the flag to see dates and titles for the visible range. Markers never create readings.
- Open **Year in Review** from Memories or Present. Turn on **Milestones** to add dated title cards, even for a year with no photos or weights. Changing years resets this choice. Event notes stay out of the video.

## Presentation mode

Tap **Present** from Photos, History or the full-screen chart. The start date defaults to one calendar year ago. Choose any start date or **All time**, then press **Play**. The sliders button opens **Presentation options**. Start at the first photo, set an inclusive through date, or hide photo captions. When opening from a chart, **Use chart dates** copies its current window. The weight display includes the change since the first recorded weight in the window and age when a birthday is available.

Days and readings always run oldest first. The day’s favorite comes first in both modes. **Shuffle** randomly orders the remaining pictures once per run, keeping them stable as you scrub and reshuffling on replay. **Chronological** uses capture time, falling back to upload time. Both modes use the same one-decimal estimates for photos between weigh-ins in the selected range. Photos before the first or after the last reading appear without a weight. If a day has no photos, the previous picture keeps its date. Deleted entries and dates before the selected range are excluded.

Use the slider or arrows to move between slides, or choose a speed from 0.5× to 4×. Playback pauses when you leave the tab or tap **Edit** on a reading. Adding a reading from an estimated slide keeps that photo in view and leaves playback paused. The graph carousel and presentation choose medium or large JPEGs using measured frame size and screen density. Older photos get medium previews on demand. The viewer uses large JPEGs for zoom. The app can show a thumbnail while loading, preloads adjacent pictures and keeps at most 12 display images in memory. No original downloads are needed during playback.

### Year in Review and video export

- **Year in Review** uses a calendar year, independently of the presentation dates. Choose a year to see one highlight for each month with activity. It uses the first starred photo in that month, then the first other photo if there is no favorite, then the final weigh-in if there is no photo and weights are enabled. The closing weight change uses the first and last recorded weights of the year.
- **Export video** (the clapperboard) previews the current presentation dates and photo order. Both previews have a slider, play button and speed selector. Videos include the profile name and photos. Pet weights start on, human weights and all captions start off. Turn on **Weights** for a weights-only history. Turning it off hides the chart, measurements and weigh-in-only moments. Notes never appear in the video. Changing an option resets the preview.
- Choose **Create video** and keep Scooby open. The PWA renders a silent 720 × 960 video on the device using WebCodecs and [Mediabunny](https://mediabunny.dev/guide/writing-media-files). It uses MP4 with H.264 when available, then WebM with VP8. If neither encoder is supported, you can still use the slideshow. The app respects reduced motion and shortens long captions to fit the frame. If a long export exceeds 96 MiB, use a shorter range or a yearly review.
- Play the finished file before choosing **Save MP4**, **Save WebM**, or **Share** on devices that support file sharing. The video stays in memory until you leave the preview or change its settings. Any saved or shared copies are outside Scooby’s sign-in protections.

## Installing on iPhone or iPad

Tap **Add to Home Screen** on the sign-in page or dashboard for the [iOS installation steps](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios). The prompt stays hidden while entering a code and in the installed app. Dismissing the banner or tapping **Got it** saves one preference in that browser. Reopen the guide under **Settings → Add to Home Screen**. An iOS browser tab cannot reliably detect a separate Home Screen installation.

### Updating Scooby

Open **Settings → Check for updates** while connected. The build ID identifies the installed web app. A dot on Settings means a different build is available. Choose **Later** or **Reload to update** after saving drafts. No uninstall is needed. Scooby checks when you reconnect, when you return to the foreground (at most once per five minutes), and hourly while visible. A check never reloads the app automatically.

## Architecture

- [The Solid entry point](web/src/main.tsx) mounts the PWA. [The actor adapter](web/src/reactive.ts) subscribes before starting each XState actor, exposes its snapshots through a signal and stops the actor when its Solid owner is disposed. Drafts live in their editor until submission. Switching profiles disposes the previous tracker. [The photo loader](web/src/usePictures.ts) scopes requests to a profile, photo version and size, ignores late results and prefetches adjacent pictures after the visible image loads.
- The Solid 2 PWA in `web/` uses Vite. [XState 5 machines](web/src/flows) coordinate sign-in, profile switching and refreshes, weigh-in changes and undo, exercise recording, push settings, photo search and gallery changes, presentation playback, and video, ZIP and PDF preparation. Solid renders each state and holds editable form fields. The machines run in the browser and their snapshots are never persisted. The service worker caches the app shell and static assets. The app keeps readings and the short-lived access token in memory. A connection is required to open history and confirm changes on the server. [Offline recording](#offline-recording) is opt-in and uses an XState sync queue.
- The dedicated Cognito pool permits only administrator-created accounts. `POST /auth/session` handles email codes, refresh and logout. Sessions last up to 60 days, with refresh-token rotation in a Secure, HttpOnly, SameSite=Strict cookie on the API host. Access tokens expire after 15 minutes.
- API Gateway checks the Cognito JWT and scope on both weight routes. Both Python 3.13 handlers also check issuer, app client, token type and a list of allowed Cognito subjects. Keep that list in both Lambdas. Never include members or credentials in the frontend.
- `GET /me?format=history` resolves the default profile from the verified Cognito subject and returns the allowed profiles. `GET /{profile}?format=history` returns readings and photo metadata. The server pages through both DynamoDB partitions. `GET /{profile}?format=photo&id={id}` fetches an older weigh-in attachment on demand. `POST /{profile}` accepts JSON actions `add`, `edit`, `delete` and `restore`. Each change carries a request UUID for retries. A stale version or duplicate primary key returns 409.
- The original UTC `datetime` is the stable key. Edits set `measuredAt`. Existing items start at version zero. A deletion adds `removedAt`. No data migration is required.

The current PWA requests `?format=history&pets=1&details=1` for the full roster and versioned `petDetails`. Only the selected pet’s details include its portrait. The legacy `pets.scooby` field stays “Scooby” for compatibility. The PWA uses the updated display name from `petDetails`. Earlier builds keep their original profile choices. The existing authenticated `POST /{name}` route accepts `POST /pets` with `action=addPet`, a pet name and a request UUID. A transaction reserves the ID and normalized name in the `registry#pets` partition. Retrying the same request returns the same profile. Only a registered pet ID can be used as a tracker. A paired entry specifies both `pair.person` and `pair.pet`. Older clients can still log for Scooby without the pet field.

The full history response also includes `milestones` for the selected profile. The authenticated profile route accepts `addMilestone`, `editMilestone`, `deleteMilestone` and `restoreMilestone`. Each write includes a request UUID. Changes to an existing event require its ID and version. Include the `milestone#` partition for each profile in backups. Annual events derived from profile dates are calculated locally.

For this upgrade deploy both API handlers before the PWA. The authenticated `POST /pets` route also supports `editPet`, `archivePet` and `restorePet` with the immutable ID, expected version and request UUID. Name reservation and release share a transaction with the profile update. Existing pets start at version zero. No data migration is required.

The stack enables DynamoDB deletion protection and a 35-day point-in-time recovery window. See the [recovery procedure](infra/README.md#recovery-checks) before restoring.

Scooby keeps the original DynamoDB partition. New pets use the `pet#` prefix with an immutable UUID. Human readings use a dedicated `person#` prefix. Legacy attachments use `photo#` followed by the profile partition. Gallery metadata and daily favorites use `album#`, and image bytes use `image#`. Pet care uses the `care#` prefix followed by the profile partition. Versioned daily activity goals use `goals#` followed by the same partition. The `push#devices` partition holds sensitive web push subscriptions and delivery dates. Include all partition types in backups. Review subscription changes since a backup before enabling notifications on a restored table. Paired entries and photo changes use DynamoDB transactions. Originals live separately in a private, encrypted, versioned S3 bucket. See [original recovery](infra/README.md#photo-originals).

`GET /{profile}?format=gallery` lists gallery metadata. `GET /{profile}?format=gallery-photo&id={uuid}` returns a JPEG as base64. Add `&small=1` for a thumbnail or `&medium=1` for a medium display copy. The authenticated POST route supports `addPhoto`, `editPhoto`, `deletePhoto`, `restorePhoto`, and `favoritePhoto`. A weight add or edit can contain a `galleryPhoto` object to save both together.

## Local verification

GitHub Actions runs five test jobs and a report job on pushes and pull requests. Complete [local setup](#set-up-once) first. The checks need no AWS credentials, live user accounts or Terraform workspace access.

- [Restore tests](tests/test_restore_drill.py) run a simulated backup and restore with synthetic photos and paired weights, then exercise failure and cleanup paths. See [recovery checks](infra/README.md#recovery-checks).
- Lambda tests use Moto and a simulated Cognito client. Both line and branch coverage must reach 90% across `src/`.
- Vitest checks the AWS CDK v2 stack, including the staged Python files, API authorization, table keys, regional domain, certificate reference and retention policies. CI also synthesizes the stack and checks all three Bun projects for high or critical dependency advisories.
- Vitest and DOM Testing Library cover the PWA and service worker. Line, statement, branch and function coverage must each reach 90% overall. From `web/`, run `bunx --no-install vitest run tests/flows.test.ts tests/workflowPaths.test.ts tests/workflowRaces.test.ts tests/reliabilityPaths.test.ts tests/updates.test.tsx` to check the workflows. [Path tests](web/tests/workflowPaths.test.ts) use `xstate/graph` to generate paths for a bounded set of events. [Transition tests](web/tests/flows.test.ts) and [race tests](web/tests/workflowRaces.test.ts) use simulated clocks and controlled promises to exercise timeouts, cancellation, retries and late responses. [Reliability tests](web/tests/reliabilityPaths.test.ts) replay generated exercise and playback paths and check retry boundaries, queue arrivals and sign-in cooldowns.
- Playwright exercises the production build configuration with a local API in desktop Chromium and mobile WebKit. The server on `127.0.0.1:4281` uses the Python handlers with a fresh in-memory DynamoDB table per test. Login uses a fake code. Tests never send email or write to the live tracker.
- The [mobile checks](mobile/README.md#local-development) run Bun unit tests and a Lambda integration test. CI also exports the iOS bundle with a placeholder client ID and checks that local test settings are absent.

### GitHub test reports

Open a [Scooby tests run](https://github.com/lousydropout/scooby-weight-tracker/actions/workflows/tests.yml) and scroll to **Test report**. It lists each suite, failure details, skipped tests and reasons, files with the lowest coverage, and slow tests. Feature groups are estimates based on file and test names. Each browser execution counts separately. Coverage changes are percentage points against the preceding successful push to main. If the baseline is unavailable the report still shows current coverage.

Download the web, Lambda or browser artifact, unzip it and open `html/index.html`. Playwright includes screenshots and traces on failure. To inspect a trace locally from `web/`, run `bunx --no-install playwright show-trace /path/to/trace.zip`. Test artifacts expire after 14 days. The `scooby-summary` artifact retains the Markdown report and coverage totals for 30 days.

The report job has read-only access to Actions and repository contents. Only the pinned commits of `actions/checkout`, `actions/setup-node`, `actions/setup-python` and `actions/upload-artifact` are allowed in repository settings. When upgrading one, add the reviewed commit SHA to **Settings → Actions → General** before updating `.github/workflows/tests.yml`. Remove the old entry after the new run passes. Run `python3 -m unittest discover -s ops/ci -v` to test the report generator locally.

### Running checks locally

Bun manages the root project, `web/` and `mobile/` separately. Commit each `bun.lock` with its corresponding package changes. Use `bun run test` in each directory to invoke its configured runner. The root and web projects use Vitest. Mobile uses Bun’s test runner. When upgrading Bun, update all three `packageManager` fields, `mobile/eas.json` and the version and SHA-256 in `.github/actions/setup-js/action.yml`.

From the repository root, run the Lambda tests and the infrastructure checks.

```sh
. .venv/bin/activate
AWS_ACCESS_KEY_ID=testing AWS_SECRET_ACCESS_KEY=testing AWS_DEFAULT_REGION=us-west-2 \
  AWS_EC2_METADATA_DISABLED=true PYTHONPATH=src python -B -m coverage run -m unittest discover -s tests -v
python tests/check_coverage.py
bun install --frozen-lockfile --ignore-scripts
bun audit --audit-level=high
bun run build
bun run test
bun run synth
```

The browser suite builds the last React release from Git commit `c451233` in a temporary directory with its own frozen Bun lockfile. A shallow checkout needs that commit in its history. The upgrade test changes which build the loopback server serves at the same origin, waits for the new service worker, and checks the session, theme, reading and cache contents. The deployed bundle contains only the Solid app.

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

The WebKit dashboard screenshots cover light and dark themes at 390 × 844 and 844 × 390 CSS pixels. To review an intentional layout change on Linux, run `bun run test:e2e --project=webkit-mobile -g "dashboard screenshots" --update-snapshots=changed` from `web/`. Inspect each changed PNG before committing. The fixture uses fixed dates, the app icon and synthetic weights. CI never updates the baselines.

The 1,080-photo gallery check scrolls to the last tile within 30 seconds, verifies that appending pages preserves the first tile, and checks that the grid avoids full-size downloads and limits mounted images. This budget detects large regressions on CI runners. It does not predict a physical iPhone’s frame rate.

Backend coverage is in `coverage/python.json`. Open `web/coverage/index.html` for frontend coverage. Playwright keeps failed traces in `web/test-results/`. The browser test build goes to `web/.e2e-dist/` so it stays separate from the release in `web/dist/`.

## Deployment and recovery

The private release was deployed directly to AWS in the personal account in us-west-2. The PWA bucket and CloudFront distribution are managed separately. Keep the private Cognito state and membership files outside the repository. `ops/provision_auth.py` is for initial provisioning or adding approved members with the **existing** state file. It suppresses invitations. Removing someone from the input alone does not revoke access. Remove their subject from both the allowlist and the profile mapping on both Lambdas and disable the account in Cognito.

**AWS CDK manages the live API.** The `ScoobyApi` CloudFormation stack in the personal account in `us-west-2` owns the two functions, their invocation permissions, the table and API Gateway resources. `bun run synth` produces the local template and stages the Python files in `cdk.out/`. Review the [stack inventory and release checks](infra/README.md) before future changes. The legacy Terraform workspace was not modified. Avoid applying its old configuration to CDK-managed resources.

For an emergency direct release, verify the account and current revisions and save private copies of both Lambda packages, configuration, site and data. Deploy the contents of `src/` at the root of the Lambda archive to both handlers. Keep JWT protection on the data routes throughout. Upload built assets before the HTML and worker, revalidate both entry points, then invalidate the Scooby CloudFront cache. Check anonymous reads and writes return 401, test the session endpoint and verify the history against the backup without making test writes.

For recovery, use a known working private release of both functions and the PWA. Never revert to the public PIN build or remove the gateway authorizer. Do not restore an old table snapshot over newer readings.
