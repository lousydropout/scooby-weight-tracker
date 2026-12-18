# Scooby PWA usability audit · December 18, 2026

The most confusing moments involved a correct number beside the wrong photo or date. Pausing a photo changed the displayed weight. Saving a reading during playback jumped back to January. In both cases, the underlying records were intact.

This report preserves the original walkthrough and records the changes shipped in [8e7143d](https://github.com/lousydropout/scooby-weight-tracker/commit/8e7143dff74f1a66e064407d1d78b13b9307c9de). Step numbers correspond to the private visual walkthrough. This text version stands on its own.

## Findings and release checks

| Priority | Finding and steps | What changed in 8e7143d | How to check |
| --- | --- | --- | --- |
| High | The photo and headline disagreed during rotation (28–32) | The chart and headline follow the displayed photo. Latest appears separately. A selected reading without a matching picture gets an empty state in the carousel. | Pause on Nov 20. The estimate should remain ≈36.1 lb. Swipe, resume and expand the chart. Choose Jul 18 and look for Add photo. |
| High | Saving a weight reset playback (39–42) | Playback can locate a slide by its photo after a new reading changes the slide identifier. The confirmation appears inside the presentation. | Add 35.9 lb to a photo-only slide between readings. Check the photo, date, measured weight, Edit button and paused state. Repeat with two photos in both orders. |
| High | Dismissing an editor erased a draft (18, 27, 40) | Weight and photo editors ask before discarding changes. Save and Close stay accessible in short layouts. Drafts stay in memory. | Try Escape, Close and the backdrop. Keep editing should preserve the values. Discard should clear them. An untouched form should close immediately. |
| High | The starting profile silently chose the attachment recipient (5–8, 17) | An explicit choice controls where a paired note and photo go. The confirmation lists both weights. | Start from each profile, switch the recipient, then check both histories and galleries. Only the selected profile should receive the attachment. |
| Medium | Photo search stranded undated files (19–24) | Review accepts the original files. Mixed results let the user opt in to undated photos. The missing-date action opens the next calendar. | Try a mixed batch and an entirely undated batch. Verify selected files, dates and captions before upload. |
| Medium | Zoom moved the controls when photos left the range (32–34) | The photo area stays in place when the range becomes empty. | At 667 × 375 and 844 × 390, zoom through the last photo. Check the position of the zoom button before and after. |
| Medium | Keyboard focus skipped the plot (36) | The chart exposes a labeled slider with date and weight text. The arrow keys step through readings. Home and End reach the boundaries. | Focus the plot, move between readings and open Edit. Check focus after closing the chart. Verify speech separately with VoiceOver. |

### Open follow-ups

- **Date ranges** (16, 37). The chart and its photos now share an explicitly selected range. The list month and presentation start remain independent. Label the list filter more clearly and consider offering “Use chart dates” beside the one-year playback default.
- **Desktop layout** (43–45). Align the header and tabs across History and Photos. Try more compact groups for dates with only one photo.
- **Real-device testing.** Try one-handed entry with large text, the iOS keyboard and VoiceOver. Check camera capture, Home Screen installation, slow connections, interrupted uploads, rotated images and large photo libraries.

### Evidence and limits

The baseline was a local build of `f8c8658` with photo swiping added. The walkthrough used simulated sign-in, invented records and two copies of the project icon without capture dates. It covered light and dark themes across six viewport sizes in CSS pixels.

| Portrait | Landscape | Desktop |
| --- | --- | --- |
| 320 × 568, 390 × 844 | 667 × 375, 844 × 390 | 1280 × 800, 1366 × 900 |

The sampled form border contrast improved from 2.71 to 3.49 in light mode against `#f4f8fb` and from 2.86 to 3.80 in dark mode against `#172839`. These ratios describe the specified CSS color pairs only.

The release passed 167 local unit and component tests and 38 browser checks across Chromium and mobile WebKit. See [local verification](../README.md#local-verification) for the commands. The review was an expert walkthrough. It did not measure family members’ experience, certify accessibility or cover the native Expo app.

## Original walkthrough

These observations describe the baseline before the fixes. The recommendations record what the reviewer suggested at that time. The release table above identifies the changes that shipped. **Risk** marks a reproduced issue or a risk of lost context. **Watch** marks friction. **Good** and **Strong** identify patterns worth preserving.

### Sign-in and shared access

| Step | Assessment | Observation | Recommendation |
| --- | --- | --- | --- |
| 01. Sign in by email | Strong | A recognizable portrait, a labeled field and one clear next action lead the eye. “Private” explains access only in broad terms. | Keep this uncluttered. Explain family visibility before a person enters their first weight. |
| 02. Recover from a wrong code | Strong | An incorrect test code produced a visible alert. The email, change action and resend countdown stayed in place. | Preserve the recovery options. Check code autofill and screen-reader announcement on an iPhone. |
| 03. Start with an empty profile | Good | The signed-in person lands on their own history. A direct link to Scooby prevents a dead end. “Your history” could suggest that readings are personal only. | Add “Shared with all three members” beneath the first personal entry prompt. |

### Weigh-ins, recovery and profiles

| Step | Assessment | Observation | Recommendation |
| --- | --- | --- | --- |
| 04. Log a person’s weight | Good | The weight input gets focus, units are clear and the primary action stays visible. The access notice comes after the optional fields. | Move the one-time sharing explanation beside the person selector. Keep the large numeric field. |
| 05. Weigh together from Vincent | Risk | The form prominently names Scooby as the calculated result. Smaller text says the note and photo will go to Vincent. Compare step 17. | Let the user choose “Add note and photo to” directly above those fields. Show the selected name in both labels. |
| 06. Correct an impossible weight | Strong | Entering 130 lb together and 140 lb alone disabled Save and produced an inline alert. The values remained editable. | Keep both values, the text explanation and the focus ring. Confirm the error is announced only once with VoiceOver. |
| 07. Review the calculation | Good | 176.4 minus 140 produces 36.4 lb and the action clearly promises two saves. The generic note label leaves the destination easy to miss. | Show “Note for Vincent” and “Vincent’s gallery” when that is the chosen destination. |
| 08. Confirm both records | Watch | “Both weights saved” appeared but the screen shows only Vincent. A chart with a single dot adds little. After saving, focus rested on the page body. | Confirm both names and values, with a shortcut to the other record. Give the saved row focus and explain when a trend becomes available. |
| 09. Delete one of two records | Watch | Time, amount and restore instructions are specific. The confirmation leaves out the profile and the effect on the other person or pet. | Use “Delete Vincent’s weigh-in?” and explain which related records remain. |
| 10. Undo a deletion | Strong | A visible status sits just above Log weight. Undo restored the reading and its note in the test. | Keep immediate Undo and a longer-lived route in Settings. Test this path with a screen reader. |
| 11. Change appearance | Good | Three named radio options, family permissions and the restore count are easy to find here. I switched between light and dark. | Keep the named choices. Give deleted photos and deleted readings consistent recovery links. |
| 12. Add a second pet | Good | The name field is focused, the empty action is disabled and the copy explains who can manage the pet. | Clarify how to correct an accidental name. Keep this concise description of what is shared. |
| 13. Identify a long name | Watch | At 320 px wide, Professor Marshmallow becomes “Professo…” in the heading. Empty-state text still shows the full name. | Allow two short lines on narrow phones. Keep the full name available when several pets share a prefix. |
| 14. Enter a pet-only reading | Good | The 320 px sheet fits horizontally and the full name is back. Only 523 of 790 vertical pixels fit. Extra fields and sharing copy require scrolling. | Keep the sticky action and move the sharing reminder up. Group the optional fields behind a clear affordance. |

### History and paired drafts

| Step | Assessment | Observation | Recommendation |
| --- | --- | --- | --- |
| 15. Read the populated history | Good | The latest number, dates and log action scan well. The little expand symbol is subtle even though the whole plot opens the chart. | Make “Expand chart” visible, add short endpoint dates and show the change since the previous reading in neutral language. |
| 16. Filter the list by month | Watch | Choosing January leaves December 18 in the headline and a six-month plot. The filter applies to the rows only. | Name it “List month” and label the headline “Latest”. Offer one way to view the selected month on the chart. |
| 17. Weigh together from Scooby | Risk | The same Scooby and Vincent combination as step 05 now sends the note and photo to Scooby. The entry point changes the destination. | Use the current profile as the default with a visible recipient choice. Changing methods must preserve and revalidate that choice. |
| 18. Dismiss and reopen a draft | Risk | I typed “First visit after adoption”, pressed Escape and reopened. The note vanished and the method reset to Pet only. Focus went to the page body on dismissal. | Offer Keep editing or Discard only for changed drafts. Return focus to Log weight. Avoid persisting sensitive drafts on disk. |

### Photo search, upload and editing

| Step | Assessment | Observation | Recommendation |
| --- | --- | --- | --- |
| 19. Enter an empty gallery | Watch | The sharing explanation is useful. “All months” has no alternatives yet. Add, search and camera are separated across the screen. | Hide empty filters. Bring photo search and manual selection together under the same entry area. |
| 20. Find matching pictures | Strong | The two-day window, device-only search and review before upload are explicit. The folder option appeared in this browser. | Keep the consent language. Explain which import method works on the current device. |
| 21. Handle two undated files | Risk | Both sample images lacked readable dates. The only visible action was Search again. The guidance pointed to Add photos behind the sheet. | Offer “Choose dates for 2 photos” and pass the selected files into review locally. Do not upload until confirmation. |
| 22. Review a batch | Watch | I had to reselect both files. The disabled “Choose 2 missing dates” looks like a way to resolve the problem, while there are three other date controls. | Use a live “2 dates needed” status and an enabled shortcut to the next incomplete item. Retain Apply to all. |
| 23. Choose a date | Strong | Days with weigh-ins use color, a dot, a legend and a count in the accessible name. Sample day buttons measured 48 × 44 CSS pixels. | Preserve the redundant cues. Test calendar navigation and month changes with VoiceOver and a physical keyboard. |
| 24. Compare two dates | Watch | Nov 20 had no reading. Dec 3 was offered as the closest reading, 13 days later. The second photo was already dated Dec 3. | Name the action “Move to Dec 3” and offer “Keep Nov 20”. Visually de-emphasize distant suggestions. |
| 25. Verify a batch upload | Good | A status named the correct gallery. Date headings distinguish a recorded day from a photo-only day. Sparse dates use a lot of vertical space. | Keep the date and count. Consider a compact view for many single-photo dates and link the count to History. |
| 26. Inspect photo details | Good | The large preview, date, original metadata status and caption field are clear. Favorite, Replace and Delete compete beside one another. | Group editing actions together and keep deletion visually separate. Explain what happens to the old image on replacement. |
| 27. Leave a caption unsaved | Risk | Typing disabled Favorite and Delete. Save changes appeared partly below the fold. Closing and reopening discarded “November at the park” without warning. | Pin Save changes, protect the draft and restore focus to the thumbnail. A second attempt with explicit Save succeeded. |

### Landscape photos and the chart

| Step | Assessment | Observation | Recommendation |
| --- | --- | --- | --- |
| 28. Turn the phone sideways | Risk | History showed the latest measurement from Dec 18 next to a Dec 3 picture. The date badge was accurate but the relationship was unexplained. | Let the headline and marker follow the visible photo. Keep the latest reading in a separate labeled location. |
| 29. Let photos rotate | Risk | The photo advanced to Nov 20 while 36.4 lb from Dec 18 remained. Both dates were visible at once. The photo controls measured 59 × 44. | Use one selected date for auto rotation, manual navigation and full screen. Keep Log weight defaulting to today. |
| 30. Pause on the same image | Risk | With the Nov 20 picture unchanged, Pause replaced the December reading with ≈36.1 lb and added the hollow marker. Pausing changed the meaning of the screen. | Pause should stop movement only. Verify the number, date and marker remain identical before and after it. |
| 31. Expand an estimate | Strong | The date follows the picture. A hollow dot, ≈ and Estimated distinguish calculated values. The action creates a real record instead of editing an estimate. | Keep the explicit distinction. A short explanation could identify the two measurements used for the estimate. |
| 32. Select a day without a photo | Risk | Tapping the July 18 reading showed 33.7 lb and Edit alongside a Dec 3 photo. They are months apart, even though the photo has its own date badge. | Show “No photo on Jul 18” with Add photo. If a nearby picture is offered, label its date and distance explicitly. |
| 33. Zoom past the last photo | Watch | Zooming from 184 to 92 days removed the photo panel. Zoom in moved from the lower middle to the upper right in one tap. | Anchor the range controls. Keep a consistent side area for a photo or empty state, especially during repeated zooms. |
| 34. Use a short landscape phone | Good | The plot, two date fields, range presets and photo fit at 667 × 375. Photo controls measured 47 × 44. The gesture hint disappears. | Keep visible arrows. Add a short first-use hint for swiping the photo and pinching the chart. |
| 35. Rotate to narrow portrait | Watch | At 320 × 568 the heading truncates to “Scooby · Weig…”. There was no horizontal overflow. Zoom controls measured 40 × 44. | Drop the redundant word “Weight” when space is tight. Give priority to the profile and date. |
| 36. Navigate the chart by keyboard | Risk | Tab reached presets, the current reading, Edit and range controls. It skipped individual data points. The focus ring is clear. The list is an alternate route. | Add previous and next reading controls with arrow-key support and a concise date and weight announcement. |

### Presentation and historical entries

| Step | Assessment | Observation | Recommendation |
| --- | --- | --- | --- |
| 37. Start a presentation | Watch | The one-month chart opened a one-year presentation, the intended default. The first image came on slide 12, leaving a large blank photo area for 11 slides. | Keep the one-year default and add “Use chart dates”. Expand the graph until the first image or offer “Start at first photo”. |
| 38. Inspect the last slide | Strong | End reached slide 14 of 14. The Dec 3 photo is labeled “earlier” next to Dec 18. Replay and speed controls are visible. | Reuse this explicit treatment for carried photos elsewhere. Keep the slider’s meaningful date and weight text. |
| 39. Pause on a photo-only date | Good | On slide 12, Nov 20 is an estimate. The slider’s accessible text identifies date, estimate and value. The compact view hides the profile name. | Keep the profile visible near the weight. Clarify that Shuffle changes the order of photos within a day. |
| 40. Add a reading from playback | Risk | The correct day was filled and weight was blank. At 667 × 375 focus scrolled the title and Close out of view. Save was also below the viewport. The time defaulted to the current clock. | Keep a compact close and save bar visible. Make the time explicit when adding a historical reading. |
| 41. Save on slide twelve | Risk | After saving 35.9 lb, playback returned to Jan 17, slide 1 of 14. It displayed 30.4 lb. The save status was behind the presentation and focus was on the page body. | Keep the same day and photo selected. Show the saved reading in place, announce it and leave playback paused. |
| 42. Find the saved weight | Good | End followed by two left-arrow presses returned to slide 12. The 35.9 lb reading and original picture were there. The earlier jump was a navigation failure. | Use this screen as the expected post-save result. Test both orders and multiple photos on one day. |

### Desktop layouts

| Step | Assessment | Observation | Recommendation |
| --- | --- | --- | --- |
| 43. Scan desktop history | Watch | The summary has room, but the image gets more space than the plot. The repeated mismatch is visible. Green increases and red decreases can imply a value judgment. | Give the graph more width. Keep arrows and accessible increase or decrease labels, with neutral styling and a signed change. |
| 44. Switch to desktop photos | Watch | The gallery is about 500 px wide, compared with about 880 px for history at a similar desktop size. The tabs move and even two dates use most of the screen. | Use a consistent desktop header and width. Offer compact date groups while keeping the mobile layout. |
| 45. Inspect a matched reading | Strong | The full desktop view pairs Dec 3 and 36.2 lb correctly. The graph has room to breathe and clear controls. Its guidance assumes touch input. | Adapt hints to keyboard and pointer input. Preserve the clear date, cursor and photo relationship across all views. |
