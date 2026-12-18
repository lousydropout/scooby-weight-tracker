# Scooby on iPhone · December 18, 2026

The app now opens Scooby’s history and keeps the signed-in person selected for logging. The next improvements are making the latest walk visible on short portrait screens and showing an immediate confirmation after saving.

## Scope

This walkthrough used mobile WebKit with an iPhone browser profile, synthetic records, a simulated sign-in and intercepted API calls. It covers 390 × 844 and 375 × 667 portrait, 844 × 390 and 667 × 375 landscape, dark and light themes, and a 130% text-size stress test. Steps 28–29 simulate side insets of 47 px and a bottom inset of 21 px. The private walkthrough includes screenshots. This report is text only.

Steps 1–24 used the deployed PWA at `71e9e48` with a sample pet selected. Steps 25–26 verified the first exercise corrections, and 27–42 used `8b77730`. Steps 40–42 specifically reproduced the former sign-in default with an empty personal profile. Steps 43–53 used the updated landing build. The status of each step describes the version shown. The findings below distinguish outstanding risks from verified fixes.

The review covers finding the last walk, recording and checking another walk, reading activity totals, weighing, photos, presentation and installation guidance. Physical GPS, screen lock, native camera and photo sheets, Home Screen installation, actual keyboard and cutout behavior, Dynamic Type and VoiceOver require device checks. One simulated viewport rotation kept a stale layout width until reload. Portrait checks were repeated at the correct layout width. This observation needs a real phone before drawing conclusions about rotation.

## Priority findings

### Last walk visibility · High

Steps 3 and 4. On the short screen, the time and person disappear behind the footer. This hides the answer to “Who walked Scooby last?”

Move this line into the activity card, ahead of the weekly totals. Keep a link to the full timeline.

Load History at 375 × 667 with completed goals and again with partial distances. Check the time and name before scrolling.

### Save confirmation · High

Steps 12 and 14. The exercise sheet closes onto Health. The first row starts below the fold, so the family has to scroll or return to History to verify the save.

Show a brief confirmation with time and participant, plus a View timeline action. Announce it through a status region.

Start from an exercise filter, log a walk with another person and verify the confirmation appears once. Return to the same filter.

### Landscape photos · Medium

Steps 36 and 49. The compact header makes more room for the gallery. The filters and footer still occupy most of the short screen.

Keep the date selector and Add photos visible. Group secondary actions behind a Filters button.

At 667 × 375, verify a complete photo, date and weigh-in count appear immediately.

### Landscape activity · Medium

Steps 38 and 50. The period is now visible at 667 × 375, but the time and distance totals still need a scroll.

Place the active period and totals in a compact row, with more room for the chart.

Check both short landscape sizes and verify the active date stays visible during period changes.

### Larger text · Medium

Steps 4 and 5. A 30% simulated increase in text size removes the gaps between the five labels. The primary buttons still fit.

Use the same padded, scrollable treatment as landscape. Treat 130% as a stress test and verify actual settings separately.

Check text size and page zoom on an iPhone, including focus order, tab visibility and a long pet name.

### Correct a session · Medium

Steps 7 and 23. The timeline and day view separate walks well, but editing requires another search in Health. With three walks named Walk the wrong one is easy to choose.

Open the journal editor by entry ID directly from a session. Preserve the selected date, filter and scroll position.

Edit just the middle of three walks. Check that the other two and the prior filter survive.

### Time-only wording · Medium

Steps 9 and 14. Time-only works. The dashboard still warns that distances are missing or partial. The week view gives a more precise count.

Reuse the weekly wording on History. Separate deliberate time-only sessions from partial GPS totals.

Save one of each kind and verify the summary reports their separate counts.

### Default profile · Fixed

Steps 41 and 51. The old landing screen could suggest that there were no weigh-ins for Scooby. It actually described the signed-in person.

The PWA now opens on Scooby. Signed-in identity still determines the preselected person for paired weigh-ins and exercise.

Sign in with each family identity and switch between people and pets. Check that a reminder link opens Health.

### Landscape shortcut · Fixed

Steps 40 and 44. The previous shortcut started at y=389 on a 375 px screen and y=407 on a 390 px screen. It now starts at y=204 at both sizes with the install prompt visible.

The empty state names the person. The compact layout puts the button within reach before scrolling.

Verify the button is fully above the footer at both widths, then tap it to return to Scooby.

### Landscape navigation · Fixed

Steps 17 and 43. The old History header squeezed five labels into a column about 240 px wide. A compact header and wider tab strip now give each label room.

Keep each tab full height. The newest capture also fits the graph, photo controls and installation prompt.

Try both orientations on a phone with a cutout and repeat with increased text size.

### First timeline entry · Fixed

Steps 30 and 48. At first the screen showed a count but no events. The new compact landscape header now leaves room for the latest complete walk.

Retain the short header and verify the layout with expanded browser toolbars.

Open Family timeline at 667 × 375 and 844 × 390 with the install banner dismissed. Confirm the time and both names are visible.

### Exercise review · Fixed

Steps 11 and 25. The first review sheet put Save at y=800 on a 667 px screen and focused optional mileage. The follow-up places Save at y=601–659.

Keep the pinned action and neutral time-only copy. Optional mileage no longer takes initial focus.

Confirm the action remains above the bottom inset and the on-screen keyboard on a phone.

### Journal readability · Fixed

Steps 13 and 26. The original label and time ran together. In the follow-up, distance, time, participant and photo actions can be scanned separately.

Keep one row for distance and duration, one for the time and participant, and one for photos. Edit controls now include accessible descriptions.

Confirm VoiceOver announces enough context to distinguish identically titled walks.

## Walkthrough

1. **Sign in · Good.** A labeled field and one prominent action make sign-in easy to start. The privacy line only explains who may sign in. Explain that the three family members can see shared records before a first log.
2. **Install Scooby · Good.** The sheet pairs each action with a recognizable icon. The last line explains where to look if the option is missing. Keep the large dismissal button. Check the system Share sheet on a real phone.
3. **Check today · Good.** At 390 × 844, both goals, the latest walk and the overdue visit are visible. The five tabs are dense but easy to reach visually. Keep the two large actions. Give the last walk equal prominence on shorter screens.
4. **Check on a short phone · High.** At 375 × 667 the fixed action bar covers the line with the walker and time. Its card ends at y=610, behind controls starting at y=592. Put the last walk inside the activity card, above the weekly link. Keep it visible on first paint.
5. **Read larger text · High.** At 130% simulated type size the five navigation labels visually run together. On the normal compact layout each label has a 44 px high target. Allow these tabs to scroll horizontally with padding and a visible next item. Test with iOS Larger Text and page zoom.
6. **Identify the two walks · Good.** Both sessions appear in time order with the weigh-in between them. “Walk with Jackie” and “Logged by Vincent” answer different questions. Keep those roles separate. Include the last walk summary in the dashboard button’s accessible name.
7. **Filter exercise · Medium.** The total switches to nine sessions. The list still shows who logged each one. To correct a session you have to find it again in Health. Offer a direct edit action on the selected session. Restore this filter and scroll position afterward.
8. **Prepare a walk · Good.** The selected pet, walk type and GPS choice are explicit. The large Start button is within thumb reach. The app discloses the foreground restriction. Preserve these controls. Check GPS permissions and lock interruptions on real hardware.
9. **Run the timer · Good.** Time is easy to read and Stop is a single large target. The test used time only. Keep the high contrast. The wake-lock message is visible but actual device behavior was not measured.
10. **Review time only · Medium.** I explicitly disabled GPS. “No usable GPS distance” reads like an error, and the optional mileage field receives focus. Respect the choice with “Time only selected”. Offer Add distance without focusing the field. Check whether the iOS keyboard opens.
11. **Find Save on a small screen · High.** On a 375 × 667 screen Save exercise begins at y=800. It requires scrolling even without a keyboard. On the taller layout it still grazes the bottom edge. Pin Save above the bottom safe area. Put notes and optional distance behind clear expansion controls.
12. **After saving · High.** Saving returned me to Health. The new participant first appeared below the screen at y=691, with no visible confirmation. Nothing here tells me the timeline updated. Announce the saved walk and participant in a brief status with View timeline. Return to the prior filter when possible.
13. **Distinguish repeated walks · High.** The duration, distance source and start time run together. Add photos wraps into the participant line. All three pencil controls have the same accessible name, Edit Walk. Separate details and actions onto distinct rows. Include date, start and participant in each edit button’s accessible name.
14. **Verify the handoff · Medium.** The latest walk switches to Fiona and the elapsed minutes increase. A time-only session triggers a general warning about missing distances. Show the count of time-only walks separately from partial GPS results. Name the latest walker in the accessible summary too.
15. **Log a weight · Good.** The pet, units and method are explicit. The sharing copy fades next to Save, so it can be missed. Keep the sticky action and move the sharing cue next to the recipient.
16. **Rotate the weight form · Good.** At 667 × 375 the focused field and Save remain visible together. The remaining fields require scrolling. Reuse this pinned footer in the exercise form. Check actual keyboard clearance on device.
17. **Rotate History · High.** At 667 × 375 the five tab labels overlap in a narrow column beside Settings. This happened at the standard type size. Give the tabs the full row or a horizontally scrollable strip. Never squeeze five labels into this column.
18. **Expand the graph · Medium.** The estimate and photo date agree. The title truncates, but all three photo controls measured 47 × 44 CSS pixels. Keep the photo controls and shorten the heading to the pet name when space is tight.
19. **Return to wider History · High.** Even at 844 × 390 the five labels touch. The photo date and estimated weight still agree. Check both landscape sizes when giving tabs their own space. Preserve the photo and graph pairing.
20. **Browse photos · Good.** The date and reading count sit beside each image. Add photos and the camera remain reachable. The sample uses the same portrait repeatedly. Retain explicit dates. Give the two icon-only view controls clear selected states and check them with VoiceOver.
21. **Check the week · Good.** The count separates sessions from active days. A text cue explains the bars and notes a time-only entry. Keep the explanation. Use the same wording on the dashboard.
22. **Browse the month · Medium.** At 390 px each day measures 44 × 44. Relative bars are clear for large differences, but the explanation is below the fixed controls. Move a brief metric cue above the grid. Keep each day’s spoken date and total.
23. **Compare the day · Good.** All three sessions have their own line for time and participant. The daily total counts them as a single active day. Use this legible layout in Health. Make a session open its corresponding journal entry.
24. **Edit goals · Good.** The sheet says who shares the targets and explains how to disable them. The unchanged Save action is disabled. Keep explicit units and sharing language. Check decimal entry and keyboard clearance on device.
25. **Recheck Save · Fixed.** The timeline follow-up keeps the full Save exercise button visible at y=601–659 on the compact screen. Optional distance no longer takes focus on open. Keep testing the sticky footer with the keyboard and bottom safe area on real devices.
26. **Recheck the journal · Fixed.** Each walk now has separate rows for duration and distance, time and participant, and photos. Edit controls have session-specific accessible descriptions. Verify the descriptions in VoiceOver. An in-app save confirmation is still worth adding.
27. **Landscape with install prompt · Medium.** The banner takes a full row and pushes Present and the photo controls behind the fixed footer at 844 × 390. Reduce the landscape banner to one compact link in the header. Retain the dismissal option.
28. **Simulate the cutout · High.** With 47 px simulated side insets and 21 px at the bottom, the tab strip shrinks to 285 px and text collides. The graph and portrait remain paired. Reserve side insets for the actions too. Give navigation a full-width row. These insets are test values, not device measurements.
29. **Open the timeline with insets · High.** The filter fades into the action bar. None of the 31 activities is visible on entry at 844 × 390 with simulated insets. Combine the title, filter and refresh into one compact toolbar and collapse the profile details in short layouts.
30. **Open the compact timeline · High.** The ordinary 667 × 375 layout shows a count of 31 and no visible activities. The five profile tabs are readable here because they have their own row. Reuse this tab spacing in History. Reclaim vertical space for at least the latest walk.
31. **Scroll to the first walk · Medium.** After scrolling 300 px the two most recent records are legible. The filter and refresh action have disappeared. Keep a compact filter handy without pinning the whole header. Show at least one record before scrolling.
32. **Choose exercise sideways · Good.** All choices, the GPS warning and the Start button fit on the 667 × 375 screen. Keep the short instructions. Recheck with large text and the bottom inset.
33. **Time a walk sideways · Good.** The large timer and Stop button remain legible and reachable. Keep the timer uncluttered. Screen-lock behavior needs a device test.
34. **Review sideways · Medium.** Save is pinned, but the title and date consume the available space. Participant and totals are below the fold. Put the elapsed time and participant in a compact summary before the editable fields.
35. **Inspect duration sideways · Medium.** Scrolling exposes minutes, seconds and mileage while retaining Save. The help text starts to disappear beneath the footer. Keep the focused field and its hint together. Test with the on-screen keyboard.
36. **Open Photos sideways · High.** The first view shows filters and Add photos. No photo is visible at 667 × 375 even though the count shows seven. Combine secondary filters into a single menu and reserve space for one photo row.
37. **Start a presentation · Good.** The playback controls fit. Before the first image the app explains when photos begin. Keep the explanatory date and bottom playback controls. Check the dense upper toolbar with larger text.
38. **Open Activity sideways · High.** At 667 × 375 the first screen is almost entirely navigation. No period or totals are visible. Compress the landscape header and make the current period and totals visible first.
39. **Inspect the calendar sideways · Medium.** The grid works after scrolling but the month, totals and last row cannot be read together. Try a split layout with the active period and totals beside the calendar.
40. **Sign in as a person · High.** With an empty person and a populated pet, the previous default opened Vincent. The pet shortcut began at y=389, below a 375 px screen. Start on Scooby. Preserve the signed-in identity for logging.
41. **Compare portrait landing · High.** The generic “No weigh-ins yet” could be read as an empty family history. Only the secondary copy distinguishes Vincent’s readings. Name the selected profile in the empty heading.
42. **Check the wider shortcut · High.** The shortcut also starts off-screen at 844 × 390, at y=407. Move it up and keep it above the fixed action bar.
43. **Recheck the default · Fixed.** The 667 × 375 layout opens on Scooby. All five labels fit, and the photo controls remain visible even with the installation prompt. Keep the shared pet as the landing page. Recheck real Safari toolbars.
44. **Recheck the small shortcut · Fixed.** The heading names Vincent and the full shortcut starts at y=204. It is above Log weight with no scrolling. Keep the profile name visible whenever a list is empty.
45. **Recheck the wider shortcut · Fixed.** At 844 × 390 the same shortcut starts at y=204 with the install banner visible. Retain this layout for other people and long names.
46. **Open Scooby sideways · Fixed.** The new header keeps the five tabs distinct and the photo controls visible in landscape. The graph and picture have matching dates. Keep the selected tab visible at larger text sizes.
47. **Recheck the wide timeline · Fixed.** The first walk, participant, start time and recorder are visible before scrolling at 844 × 390 without the install banner. Keep the compact header. Verify with a hardware cutout.
48. **Recheck the short timeline · Fixed.** Even at 667 × 375 the first complete walk fits under the filter. Recheck the available height in Safari with the toolbar expanded.
49. **Recheck landscape Photos · Medium.** More filters fit. Only the top of the first photo is visible around the bottom controls. Reduce the initial filter stack. Avoid placing the upload bar over the first preview.
50. **Recheck landscape Activity · Medium.** The active week and date range now fit, but the totals still require scrolling. Put a condensed time and distance summary beside the date range.
51. **Open Scooby in portrait · Fixed.** The pet profile loads with its actual weight, dashboard and last walk first. The synthetic history contains 13 weigh-ins. Keep the latest measured value visible when a photo is not selected.
52. **Open a person in portrait · Fixed.** The empty state explicitly refers to Vincent. The shortcut opens Scooby’s separate history. Preserve the personal profile as a separate choice.
53. **Check paired logging · Good.** Scooby remains the pet and Vincent (me) is selected. The labels show which readings will be saved and who receives the note. Keep the account identity independent of the default profile. Unit tests also cover Jackie and Fiona.
