# Scooby roadmap

The immediate goal is to make the family’s weight history useful at a glance while keeping each number traceable to a weigh-in. Items below describe priorities, with no release dates assigned.

## Insights in the PWA

- **PWA Insights.** Compare weight over 7, 30 or 90 days or the full history. Distinguish estimated starting weights from recorded ones. Show a three-reading moving average and link milestones to History.
- **Target comparison.** Try a weight or range separately for each profile in the current tab. Decide whether targets should persist and who can see or change them before adding cloud storage.

## Gallery and pet profiles

- **Photo browsing.** The PWA now includes compact date groups, a continuous grid, a full-screen swipe and zoom viewer, and Then & Now comparisons. Select multiple photos to move or delete them after confirmation.
- **Pet details.** The PWA supports portraits, breed, birthday, adoption date, age on historical entries, renaming and reversible archiving. The Expo prototype still uses the earlier roster.

## Next PWA work

1. **Test on a physical iPhone.** In Safari and the installed app, check one-handed logging, camera access, the keyboard in landscape, large text, VoiceOver, photo swiping and Home Screen upgrades. Confirm names, values and dates stay visible when space is tight.
2. **Make date ranges easier to follow.** Label the list month and chart range separately. Offer “Use chart dates” when starting a presentation, keeping one year as the default. Give the graph more room before the first photo appears.
3. **Test larger galleries.** Measure thumbnail loading and scrolling across hundreds of photo dates. Check the header and tabs across desktop views, plus pinch zoom and recovery from interrupted batch edits on iOS.
4. **Refine playback.** Offer a start-at-first-photo option and caption visibility. Keep shuffle within each date, preserve favorite priority and respect reduced motion.

See the [December usability audit](docs/pwa-ux-audit-2026-12-18.md) for the 45 original observations and checks for the fixes already released.

## Data and reliability

- **Exports.** Let a signed-in member export a selected profile’s recorded weights to CSV and download dated photos. Include units, timestamps and a clear profile label. Keep calculated estimates out of recorded history.
- **Recovery.** Verify automated backups and rehearse a restore into isolated resources. Check paired entries, gallery metadata and image bytes together.
- **Monitoring.** Review API error rates, latency and AWS spending. Keep weights, notes, pictures and sign-in codes out of diagnostic logs.
- **Offline entry.** Decide how to protect pending entries on shared devices. Test reconnection, interrupted saves, duplicate requests and sign-out before enabling a persistent queue.

## Native app candidates

The [Expo prototype](mobile/README.md) is a separate project in this repository. Check the PWA changes on the phone before choosing the next native feature.

- Explore permission-based photo matching, optional reminders, Face ID and widgets with explicit privacy choices for shared devices.
- Revisit Apple Health only with a clear boundary around the signed-in person’s own measurements.
- Keep paid builds and Apple submissions separate from local prototype testing. See the [TestFlight preparation notes](mobile/README.md#release-configuration).

## Recently shipped

- [PWA usability fixes](https://github.com/lousydropout/scooby-weight-tracker/commit/8e7143d) synchronized photos and chart values during rotation and swiping, preserved the presentation slide after a save, protected unsaved drafts, made attachment ownership explicit, and improved undated imports and keyboard chart inspection.
