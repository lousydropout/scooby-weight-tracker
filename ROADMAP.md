# Scooby roadmap

The immediate goal is to make the family’s weight history useful at a glance while keeping each number traceable to a weigh-in. Items below describe priorities, with no release dates assigned.

## Insights in the PWA

- **PWA Insights.** Compare weight over 7, 30 or 90 days or the full history. Distinguish estimated starting weights from recorded ones. Show a three-reading moving average and link milestones to History.
- **Target comparison.** Try a weight or range separately for each profile in the current tab. Decide whether targets should persist and who can see or change them before adding cloud storage.

## Gallery and pet profiles

- **Photo browsing.** The PWA now includes compact date groups, a continuous grid, a full-screen swipe and zoom viewer, and Then & Now comparisons. Select multiple photos to move or delete them after confirmation.
- **Memories.** Save milestones independently of readings. Browse anniversaries, photos from previous years, automatic comparisons and monthly picks. Chart flags and optional Year in Review titles link events to their dates.
- **Pet details.** The PWA supports portraits, breed, birthday, adoption date, age on historical entries, renaming and reversible archiving. The Expo prototype still uses the earlier roster.

## Pet health and activity

The pet dashboard combines weight changes, daily goal progress, reminders and recent photos. Activity insights show a daily session timeline, five-minute pace and speed, matched weekday comparisons, monthly totals, rolling 7- and 30-day averages, streaks and records. The PWA has an exercise timer, foreground GPS estimates, a health journal, shared reminders, opt-in daily push notifications and private vet reports. The next field check is a physical iPhone walk with a known distance, a screen lock, a low-power interruption and a return to the app. Verify Home Screen push delivery and the notification link on that phone.

## Next PWA work

1. **Test on a physical iPhone.** In Safari and the installed app, check one-handed logging, camera access, the keyboard in landscape, large text, VoiceOver, photo swiping and Home Screen upgrades. Confirm names, values and dates stay visible when space is tight.
2. **Make date ranges easier to follow.** Label the list month and chart range separately.
3. **Verify on devices.** Check memory use while preparing ZIP parts, interrupted transfers, pinch zoom and desktop headers. Repeat the large gallery test on an iPhone.
4. **Check exported videos on iPhone.** Verify preview, saving and sharing with large photo histories, low memory and reduced motion.

See the [December usability audit](docs/pwa-ux-audit-2026-12-18.md) for the 45 original observations and checks for the fixes already released.

## Data and reliability

- **Recovery.** CI checks simulated recovery and the [isolated restore tool](infra/README.md#automated-verification) verifies table contents and original file bytes. Repeat the isolated DynamoDB recovery drill periodically, checking item keys, paired entries, gallery metadata and image bytes together.
- **Monitoring.** Review API error rates, latency and AWS spending. Keep weights, notes, pictures and sign-in codes out of diagnostic logs.
- **Offline entry.** [Offline recording](README.md#offline-recording) supports new weights, photos and recoverable walks. Check storage pressure and interrupted sync on a physical iPhone.

## Native app candidates

The [Expo prototype](mobile/README.md) is a separate project in this repository. Check the PWA changes on the phone before choosing the next native feature.

- Explore permission-based photo matching, optional reminders, Face ID and widgets with explicit privacy choices for shared devices.
- Revisit Apple Health only with a clear boundary around the signed-in person’s own measurements.
- Keep paid builds and Apple submissions separate from local prototype testing. See the [TestFlight preparation notes](mobile/README.md#release-configuration).

## Recently shipped

- Settings shows the PWA build, offers updates and reports local storage and sync status. XState tests cover late exercise events, queue arrivals, playback interruptions and sign-in cooldowns.

- The PWA runs on Solid 2 and XState 5. The Expo prototype remains separate. The browser suite checks the React upgrade, iPhone dashboard snapshots in both themes and orientations, and gallery performance with 1,080 photos. The web suite enforces 90% overall coverage for lines, statements, functions and branches.

- Presentation date shortcuts, age and weight changes, caption controls, Year in Review and on-device video export.

- Profile CSV downloads and dated photo ZIPs, gallery filtering and bounded thumbnail caching. The stack enables deletion protection and 35-day point-in-time recovery. An isolated restore passed on December 18, 2026.

- [PWA usability fixes](https://github.com/lousydropout/scooby-weight-tracker/commit/8e7143d) synchronized photos and chart values during rotation and swiping, preserved the presentation slide after a save, protected unsaved drafts, made attachment ownership explicit, and improved undated imports and keyboard chart inspection.
