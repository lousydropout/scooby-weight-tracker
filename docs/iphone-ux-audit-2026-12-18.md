# Scooby on iPhone · December 18, 2026

The family can distinguish who walked the dog from who logged the walk. On smaller screens the last walk can disappear behind the footer. Landscape navigation is the clearest remaining layout problem.

## Scope

The walkthrough used the deployed PWA at `71e9e48` in mobile WebKit with an iPhone browser profile, artificial records, a simulated sign-in and intercepted API calls. It covers 390 × 844 and 375 × 667 portrait, 844 × 390 and 667 × 375 landscape, dark and light themes, and a 130% text-size stress test. The last two steps show the follow-up build. Screenshots stay in the private local walkthrough.

This review covers finding the last walk, logging and checking a second walk, reading activity totals, weighing, photos and installation guidance. The synthetic profile uses the project’s own portrait for its gallery. Physical GPS, screen lock, native camera and photo sheets, Home Screen installation, the system keyboard, device safe areas, Dynamic Type and VoiceOver require device checks. This is a usability review with accessibility observations.

## Priority findings

### Landscape navigation · High

Steps 17 and 19. At 667 px the labels overlap. Even at 844 px there is hardly any space between them. The header gives most of the row to the profile.

Let the tabs use the full available width in a second row, or scroll with enough padding to separate the labels. Keep the active tab visible.

Rotate at both widths. Read and tap all five labels, then increase text size.

### Last walk visibility · High

Steps 3 and 4. On the short screen, the time and person disappear behind the footer. This hides the answer to “Who walked Scooby last?”

Move this line into the activity card, ahead of the weekly totals. Keep a link to the full timeline.

Load History at 375 × 667 with completed goals and again with partial distances. Check the time and name before scrolling.

### Save confirmation · High

Steps 12 and 14. The exercise sheet closes onto Health. The first row starts below the fold, so the family has to scroll or return to History to verify the save.

Show a brief confirmation with time and participant, plus a View timeline action. Announce it through a status region.

Start from an exercise filter, log a walk with another person and verify the confirmation appears once. Return to the same filter.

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
