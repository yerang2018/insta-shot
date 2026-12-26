# Development handoff

Dated log, newest first: what was done, why, and what was really tested. Older entries can differ from today; DESIGN.md is the source of truth. Continue this existing project; do not scaffold a replacement.

## 2026-12-27 00:45: a page for sorting selfies into good and not good, with reasons (Claude, cloud)

예랑님 asked (00:34) to have the browser agent collect a few hundred influencer selfies from Instagram, so they can sort them into good and not good and the app can learn the line; at 00:37 they added that each choice should carry its reasons. Automated collection was declined (Instagram's terms; their own account is at risk), and so were Unsplash and Pexels (their terms forbid use in AI datasets). Instead 예랑님 captures profile grid screens by hand, and not-good examples come from the Selfies album.

What was added (`scripts/sort-selfies/`, `npm run sort-selfies`; the app itself is unchanged)
- `grid.ts` finds the photo tiles in a grid capture (phone or desktop, white or dark). On phone screens it looks for rows at the known spacing (three columns across the full width), because the thin lines blur in a scaled recording. Rows cut off by the screen edge or covered by the header are left out. A 16×16 grey thumbnail drops the same photo captured twice.
- Screen recordings: 예랑님 may record the screen while scrolling a grid by hand instead of taking many captures. The page steps through the video every 0.2 s and cuts tiles only from moments when the screen stands still.
- `server.ts` serves only on 127.0.0.1, keeps everything in `local-notes/selfie-sort` (ignored by git), reads faces with the app's own PoseReader on the Mac, and hides photos with no face or a very small face (the last screen says how many). Landscape photos are shown, but only their angles are compared. Choices are saved after every photo.
- `page.html`: arrow keys for good, not good, "not a selfie" and undo; then number keys for the reasons (`reasons.ts`), which may be left empty. Keys are matched by position, so a Korean keyboard layout works.
- `compare.ts` (`npm run compare-selfies`) prints, for each measured value and each reason, the medians of the two sides, how often the value separates a good photo from a not-good one (overall and only among photos of the same person), and how likely that split is by chance. It needs 8 photos on each side and leaves out photos rejected only for expression or "other". It changes no table; the line is set by hand from the result.
- DESIGN.md 12-3 item 11.

Checked
- Cloud: typecheck, 13 new tests, and browser runs with drawn stand-ins: three grid captures with overlap plus one photo gave the expected 25 photos (reasons, note, undo and reload worked), and a 7.4 s recording at 886×1918 with 0.9 s stops gave all 48 photos.
- Mac: the 43 standard selfies shrunk to 390×520 and read again: a face in all 43; median difference pitch 0.8, roll 0.9, yaw 0.9 degrees (90th percentile 1.9, 2.1, 3.3). At 295×393, the tile size of an 886 px wide recording: a face in all 43, median pitch 0.9, roll 1.1, yaw 2.5 (90th percentile 3.5, 4.2, 6.2), so captures are better than recordings when head turn matters.
- Mac, the page with the 43 standard selfies (Node 22.23.4): 40 shown. One feed-post capture was wrongly cut into three tiles; fixed by asking for two rows at the grid spacing on portrait screens. One strong profile (turned about 61 degrees) gets no face from the reader and stays hidden.
- Not checked: a real Instagram capture or recording (the tile finder was written from the known 3:4 layout, not from a real screen), HEIC originals, and the page on the Mac.

## 2026-12-26 23:52: the front camera is fixed to mirror mode, and no shot may miss the album (Claude, Mac and cloud)

예랑님 tried f788ac3 on the phone and wrote at 23:42: the ring fills on the opposite side (turning the head right must fill the right side), selfies are saved flipped although they should be saved as the mirror preview shows them, and every photo taken must go to the gallery automatically.

What changed
- One cause for the first two. With VisionCamera `mirrorMode` 'auto' the front-camera frames arrive un-mirrored, yet `Frame.isMirrored` is always false (`HybridCameraFrameOutput.getMediaSampleMetadata`: in auto it just follows the connection). The app trusted the flag, so on the front camera every left/right value (face place, yaw, roll) was the reverse of the screen, in the ring and in the selfie guidance alike. The photo output in auto is un-mirrored too. The earlier note "always false because the buffer is already mirrored" was wrong.
- Fix (b0bad98, on the Mac): `<Camera mirrorMode={facing === 'front' ? 'on' : 'off'}>`. With 'on' and `enablePhysicalBufferRotation` the frame connection is mirrored physically, `isMirrored` stays false and nothing else needs a flip; the photo is saved mirrored like the preview. The back camera is 'off', the same as before. The sign rules and the ring code are unchanged.
- Saving: the app already saved every shot right after the shutter (since 12/25). New: a shot that could not be saved waits in a list (`src/domain/save-queue.ts`) and is saved again, in the order taken, with the next shot or when the app comes back to the front with the add-photos permission granted. A photo is dropped after three failed tries (the button on the side-by-side screen can still save it). Saves run one at a time, so a quick second save of the same photo cannot put it in the album twice. The "permission is off" line now says "여기를 눌러 사진 추가를 허용해 주세요" and opens Settings when pressed.
- DESIGN.md: section 4 item 4 and 12-3 item 10.

Checked
- Cloud: typecheck, 326 tests (4 new for the waiting list), and the browser stand-in run of the face setup through to OK (the stand-in cannot save to an album or mirror a real camera).
- Mac: typecheck and 322 tests on b0bad98, Release build 23:45:57 to 23:46:58.
- Install (added 2026-12-27 00:28): the Mac built 35d73bb (this entry's code: b0bad98 plus the waiting list) from 23:53:58 to 23:55:18, typecheck clean and 326 tests there. The phone stayed unavailable until 예랑님 wrote "설치해" at 00:27. At 00:27:41 devicectl listed the iPhone 13 as "available (paired)", and the install printed "App installed:" with bundleID com.kangducheol.insta-shot, finished 00:27:49. The app was not launched, the camera was not opened and no photo was taken. Rollback builds kept on the Mac: f788ac3 (the build that was on the phone), 543bd2e, 759717f.
- Not checked: anything in the running app on the phone. The first two install tries (23:47) failed because the iPhone 13 showed as unavailable (locked). On a real face: whether the ring now fills on the turned side, whether the selfie guidance left/right is right, whether the saved selfie looks like the preview in Photos, and whether any shot was really missing from the album (asked 예랑님; no failure has been seen by us). No photo was taken (night).

## 2026-12-26 17:58: the face setup works like the Face ID setup (Claude, cloud)

예랑님 tried 759717f on the phone for a moment ("일단 나쁘진 않아") and wrote at 17:32: the setup wording is unfriendly ("얼굴을 한쪽으로" does not say which way); measure the face the way the iPhone Face ID setup does (front camera on, slowly turn the face so front, sides, up and down are measured; a screen recording of the Face ID setup and a Short on how Face ID works were attached); and nearly every standard selfie is retouched, which has to be taken into account. DESIGN.md 12-3 item 9 was written before the code.

What changed
- `selfie-setup.ts` is rewritten. Two steps: centre the face in a round window (about one second; that head pose becomes "front"), then turn the head slowly. The ring around the window has 12 sectors. A sector fills while the head points that way at least 14 degrees sideways or 10 degrees up/down from the front pose (350 ms fills it; the two neighbours fill at half speed, so a plain up, down, left, right also completes the ring). One lap, no photo. After 3 idle seconds the empty side is named ("고개를 왼쪽으로 조금 더"); after 20 seconds "여기까지만" is offered, and "나중에" still postpones.
- The profile is version 3 and old profiles are dropped: the look index is fitted against the face pitch that Vision reads directly (look ≈ base + perPitch × pitch + perTurn × turn), not against the phone height. It is trusted only with 30 samples, a 14 degree pitch span, a slope of at least 0.03 per degree (the look index contains the pitch itself, which alone gives 0.02) and a fit of 0.25.
- Retouched standards: the look index (jaw and chin ratios) no longer decides OK. OK and the score use phone height, face size, place, face pitch, roll, yaw and light. The look index only picks the personal face pitch, and that pitch is clamped to the spot's standard pitch range (centre plus or minus 3 degrees, cut at the range ends). Without a trusted profile the spot's standard pitch range is used as before.
- Phone height is the usual range per kind again (`SelfieHeights` is gone; `SelfiePitches` and `pitchOf` replace it). `lookStart`/`lookStop` are removed from the config.
- `FaceCircle.tsx`: dark cover with a round window, 60 ticks that grow and turn green, the sentence and "사진은 안 찍어요" under the window; the hinted side shows yellow ticks. The grid and the lens buttons are hidden during the setup. The intro text and the settings sheet text were updated.
- `check-selfies.ts` scores with the standard pitch range (no look check).

Checked
- Cloud: `npx tsc --noEmit` exit 0, `npm test` 321 pass.
- Self-check: 33 of 34 standard selfies OK against the table as built, 27 of 34 leave-one-out (was 26; 5 of the 7 misses score 94).
- Browser stand-in camera (the stub can now turn its head): far face, off-centre face and turned head are told what to do; one lap fills the ring to 100% and ends with the full green ring; the profile is saved as version 3 and fitted; guidance then uses the personal pitch range ("얼굴 각도 17도(기준 17~20)(내 얼굴)") and reaches OK; lifting the chin gives "턱을 살짝 당겨요"; redo and "나중에" work; a head turned only sideways gets "고개를 왼쪽으로 조금 더" and then "고개를 위로 조금 더", "여기까지만" after 20 seconds, an untrusted profile and guidance by the standard range.

Installed: 18:02, yerang/work 543bd2e on the iPhone 13 over the existing app. The Mac's build log and files were read back to confirm it: the build started at 18:01:47 and was incremental (nothing native changed since the 05:18 build, so only the JS bundle and signing ran again), the install finished at 18:02:21, and the installed bundle contains the new setup sentence. Typecheck clean and 321 tests pass on the Mac. The app was not opened, the camera was not used and no photo was taken. Rollback builds 759717f, e710a24, bb5b258 and f7ae416 are kept on the Mac.

Safety net (PR 29, commit 267c90f; logged at 18:08; it is not in the 18:02 build): nobody has seen the live face pitch on the phone, and the 18:02 build stays on the first step saying "얼굴이 화면에 들어오게 해요" if the pitch is never readable. With the safety net the front pose is taken from the frames whose pitch was read; if none was, the setup measures sideways only, a turn to one side fills that half of the ring including the top and bottom sectors, and the result is an untrusted profile (guidance by the standard pitch range). Cloud check: `npx tsc --noEmit` exit 0, `npm test` 322 pass.

Installed: 18:10, yerang/work f788ac3 (the 18:02 build plus the safety net) on the iPhone 13 over the 18:02 build. Confirmed from the Mac's log and files (logged here at 18:10): the build started at 18:09:43 and succeeded at 18:10:03 (incremental again), the install finished at 18:10:12, and the installed bundle differs from the 543bd2e bundle. Typecheck clean and 322 tests pass on the Mac. The app was not opened, the camera was not used and no photo was taken. Rollback builds 543bd2e, 759717f, e710a24, bb5b258 and f7ae416 are kept on the Mac.

Not checked (needs the iPhone and a real face)
- Which side of the ring fills when the head turns. From the code the nose toward the screen's right gives a positive yaw and a lifted chin gives a negative pitch; the photos support the pitch sign. Nobody has seen it on the device.
- How many frames one lap collects, whether Vision keeps reading pitch through 10 to 13 degrees up and down, and how well the look index read on a turned head fits the line.
- Everything in the earlier lists (jitter of the live angles, the OK line, the field-of-view and eye-line constants).

## 2026-12-26 05:16: closer to the standard selfies, second pass (Claude, cloud)

Same instruction as the entry below (예랑님 04:33: keep improving until 07:00, standard selfies first). DESIGN.md 12-3 item 8 was updated before each change.

What changed
- Table: a spot with one or two standard selfies still covers them (range ends stretched, centre kept). In spots that lack standard selfies the angle and ratio ranges cover every photo of the spot (min to max), because angles are now guided until they match and a few other selfies are weak evidence; size and place keep the middle half.
- Table: a spot with no standard selfie is dropped when its kind has a spot backed by 3 or more. Far eye-level selfies exist only among the other photos (5), so that hold is now led to the close eye-level spot ("폰을 조금 가까이"). The table counts only photos in kept spots: 71 photos, 41 standard, 7 spots.
- With a face profile the up-down face angle is checked too: more than 7 degrees outside the spot's pitch range asks for the chin (never the phone), unless that would push the look value further out of its range. The personal fit is not verified on a real face; the pitch is measured directly, so a wrong fit can't show OK at an angle unlike the standard selfies.
- `selfieScore` no longer rounds a value just past its speaking line up to 95: 95 or more always means nothing is past its line.
- Numbers line (long press on the spot label): each value is shown next to the spot's standard range, and the line wraps across the screen. One daytime screen recording should show which live value sits outside.
- `check-selfies.ts` scores the face pitch as well.

Checked
- Cloud: `npx tsc --noEmit` clean, `npm test` 323 pass.
- Self-check with the exact OK line: 33 of 34 standard selfies are OK against the table as built (one sits a hair past the roll line and scores 94). Leave-one-out: 26 of 34, and 5 of the 8 misses score 94. In the largest spot 17 of 20 are OK and 3 score 94. The "29 of 34" in the entry below included photos that rounding lifted to 95.
- Browser stand-in camera: setup five steps to OK with the new rules; a far eye-level face is guided closer and reaches OK in the standard spot; the numbers line shows the ranges.

Installed: 05:18, yerang/work 759717f on the iPhone 13 over the existing app (Mac: typecheck clean, 323 tests, Release device build, installed on the first try). The app was not opened, the camera was not used and no photo was taken. Rollback builds e710a24, bb5b258 and f7ae416 are kept on the Mac. This is the build 예랑님 will try first.

Mirror check (Mac, the 43 standard selfies, original read against mirrored read, signs normalised): pitch differs by more than 7 degrees in 3, roll by more than 10 in 4, yaw by more than 12 in 2. The live front frame is a mirror image, so about one face in ten may read an angle past a speaking line that the photo read would not. Watch for this on the phone before tightening anything further.

Work stopped at 05:19 (both the cloud and the Mac session were cut off) and resumed at 08:04, so the summary 예랑님 asked for before 07:00 was sent late. No code changed after 759717f.

Not checked: anything on the iPhone or a real face (same list as the entry below).

## 2026-12-26 05:02: the standard selfies come first (Claude, cloud for the rules, table and screens; Mac for measuring and the intake tool)

Why: before going to sleep (04:33) 예랑님 said the standard selfies are the ones they judged prettiest, so learning their eye, nose and mouth proportions and angles as accurately as possible, and making users come out as close to those photos as possible, is the top priority. They sent 14 more standard selfies at 04:27 (43 in all) and asked for a list at 07:00 of what they still need to give and confirm. DESIGN.md 12-3 item 8 has the design.

What changed
- Measuring (Mac): `scripts/intake-selfies/` reads a folder of selfies into reading lines. Each standard selfie was read four times (as is, mirrored, and at the two sizes the app sees) and the mean is used. Spread over the four reads: roll and yaw 2 to 4 degrees, face pitch 1.5 degrees (about 4 per face when mirrored), the four ratios 0.002 to 0.02.
- `learn-selfies.ts` and `selfie-table.ts`: where a spot has 3 or more standard selfies, every range of that spot (size, place, roll, yaw, chin ratio, look, face pitch) comes from those photos only and covers their middle 80%. Other photos only fill spots that lack standard selfies (middle half, as before). Photos whose size and place can't be trusted (face fills or is cut by the frame, landscape) still give angles and ratios. The table has 76 photos, 41 of them standard (2 mirror selfies left out), in 8 spots; the largest spot (slightly above eye level, close) rests on 23 standard selfies.
- `selfie-look.ts`: Apple Vision's face pitch (positive when the camera sees the face from above) is the fifth part of the look value. Over 57 usable selfies it correlates 0.73 to 0.81 with the four ratios. A pitch of exactly 0 means "not measured" (the Swift reader maps a missing pitch to 0). `PROFILE_VERSION = 2`: profiles made with the four-part look are dropped and the setup runs again.
- `selfie.ts`: without a face profile the live face pitch is compared with the spot's pitch range (phone up or down when there is room, otherwise chin), and the chin ratio is used only when pitch is missing. Speaking lines are tighter: roll 10 (was 18), yaw 12 (was 22), look 0.45 (was 0.6), pitch 7. Spot choice weighs angles like the rest and keeps the spot being guided while the hold still looks like its photos.
- Score: set by the single worst value. 100 at the centre of the spot's photos, 95 where guidance starts, 90 at twice that. Light counts half.
- Give-up rule: the old timer added up every angle and light sentence and never reset, so after 8 seconds of such guidance the session stopped checking angles for good; in the browser a head turned 45 degrees then showed "OK 100%". Now only the light sentence is given up (after 8 continuous seconds). Face angles are guided until they are inside the range.
- `scripts/check-selfies.ts`: leave-one-out check. Each standard selfie is removed, the table is rebuilt, and the photo is scored as if it were the live frame (phone height ignored, since a photo doesn't have it).
- Screens: the spot label says "기준 셀카 23장" when the spot rests on standard selfies, the sheet says "기준 셀카 41장을 포함해 잘 찍은 셀카 76장", and the numbers line shows the face pitch with its range.
- Kinds: two standard selfies labelled eye-level whose face pitch is under +3 degrees were moved to "from below" (they look like the from-below photos). Kinds are still set by looking at the photo.

Checked
- Cloud: `npx tsc --noEmit` clean, `npm test` 322 pass, intake tests 4 pass (run directly; they are not in `npm test`).
- Leave-one-out on the readings: 29 of the 34 standard selfies that have a trusted size and place score 95 or more (median 97, lowest 88). In the largest spot all 20 scored do. The five misses are all in spots with 1 to 4 standard selfies (from below, from above, turned profile). Of the other good selfies 11 of 35 score OK, which is expected now that the ranges follow the standard selfies.
- Browser stand-in camera (drawn face, made-up numbers): setup five steps, profile version 2 saved, guidance to OK, chin step, numbers line, sheet text, redo, "나중에", "여기까지만"; and without a profile: face seen from below or too far above, head tilted 25 degrees, head turned 45 degrees (each guided back to OK), far, phone tilted 40 degrees, from below, from above (each picked its own spot).
- Mac: the live front-camera path gives the same pitch sign and value as the photo reader within about 1 degree (code path and a Mac harness on a sample buffer, not on the phone).

Installed: 05:04, yerang/work e710a24 on the iPhone 13 over the existing app (Mac: typecheck clean, 322 tests, intake tests 4, Release device build, installed on the first try). The app was not opened, the camera was not used and no photo was taken. Rollback builds bb5b258 and f7ae416 are kept on the Mac. The Mac's own leave-one-out with different inputs (standard photos only, kinds guessed from the angles) gave 31 of 36, and 30 of 36 on the mirrored reads, which is what the live front camera sees.

Not checked (needs the iPhone and a real face)
- Everything live: whether pitch, roll and yaw read the same on a moving face, how much they shake, whether holding the phone above the face really reads +10 to +20 degrees, and whether the tighter lines feel like nagging. If roll reads near 90 on the phone, the buffer orientation is the first suspect. With the give-up rule gone, a biased live angle would show as one sentence that never goes away: fix the value, not the rule.
- The OK line at 95, the setup step sizes, the field of view and eye-line constants, mirroring. Kinds and usual phone heights are still estimates.

## 2026-12-26 04:25: face setup, a look standard and a 95% OK score for selfies (Claude, cloud for the rules and screens; Mac for the live face ratios and measuring the new photos)

Why: 예랑님 tried the first selfie version on the phone (03:44) and said it was not much help ("하란 대로 해도 이상하고, 틀리지 않는데 뻔하다"). They proposed a clear standard learned from good selfies with an OK sign at 95% or more, and decided (03:55) that users first show their face (left, right, up, down) and then get guidance. DESIGN.md 12-3 item 7 has the design.

What changed
- `selfie-look.ts`: one "look" value from the four ratios that phone height changes (chin length, jaw width, nose length, eye-to-mouth length). It says how the face was photographed, not how the face is.
- `PoseReader.swift`, `observation.ts`, `observation-values.ts` (Mac, branch mac/face-look): the values row is 69 long, with `[hasLook, jaw, noseL, eyeMouth]` at the end. Shorter rows still parse.
- `selfie-setup.ts`: five live steps (front, phone up, phone down, head one way, the other way). No photo is taken. It fits look = base + perLift x phone height + perTurn x head turn, and from that a phone height for each spot for this face, kept within 4 degrees below and 8 above the usual range of that kind of selfie. A weak fit (little movement, wrong slope, scattered values) falls back to the usual heights.
- `selfie.ts`: spots take a personal height, the chin step uses the look value when a profile exists (only "chin down" or "chin up", never "move the phone more"), and `selfieScore` gives 0 to 100 where one axis at its first speaking line is 95. The session caps the shown score at 94 until the green light and lifts it to 95 or more with it.
- `selfie-profile-store.ts`: nine numbers in the app's document folder. No photo, no face points, nothing leaves the phone.
- `CaptureScreen.tsx`: the setup starts by itself on the front camera when there is no profile ("나중에" postpones it for this visit, "여기까지만" appears after 20 seconds on one step), a score badge next to the spot label ("87%", green "OK 96%"), "얼굴 다시 알리기" in the settings sheet, and a long press on the spot label shows the numbers line in release builds too (for tuning from a screen recording).
- Standard photos: 예랑님 sent 18 selected selfies at 04:13 and said the earlier 11 captures are also "기준이 될 셀카". 29 in all, 24 usable (2 mirror selfies, 1 landscape, 2 where the face fills the frame were left out). The look and chin ranges of a spot come from the standard photos when it has 3 or more of them; size, place and tilt ranges use every usable photo. The table now has 59 photos (was 43).

Checked
- Cloud: `npx tsc --noEmit` clean, `npm test` 317 pass. Browser stand-in camera with a drawn face and a made-up person (look follows phone height): the five steps, the one-line result, guidance to the personal height, score and OK, the chin step, redo, "나중에", "여기까지만" after 20 seconds, and the profile surviving a reload.
- Mac: mac/face-look typecheck clean and 299 tests, simulator Release build, and read-photos on 21 photos matching the earlier analysis within about 0.01. The 18 new photos were measured on the Mac at 04:16; all 18 have look values.

Installed: 04:26, yerang/work bb5b258 on the iPhone 13 over the existing app (Mac: typecheck clean, 317 tests, Release device build, install succeeded on the first try). The app was not opened, the camera was not used and no photo was taken. Rollback build f7ae416 is kept on the Mac.

Not checked (needs the iPhone and a real face)
- Anything live: whether the look value really rises with phone height the way it does across photos, how much it shakes, whether 18/15/20 degrees are comfortable step sizes, the speaking lines (lookStart 0.6) and the OK line at 95, the camera field of view and eye-line constants behind "phone height", and left/right mirroring.
- The usual phone heights per kind are still estimates from post descriptions. The "from above" photos mostly look up at the camera, so their look target is close to the eye-level one.

## 2026-12-26 03:37: selfie up/down sentences say what to do (Claude, cloud)

예랑님 asked (03:34) what "얼굴을 화면 위쪽으로 조금" means; it names where the face should appear, not what to do. The two vertical place sentences now name the action: face-up "폰 윗부분을 내 쪽으로 살짝", face-down "폰 윗부분을 뒤로 살짝 젖혀요". Tilting keeps the phone height, so it does not fight the raise/lower-phone sentences. Left/right stay as they were (the preview is a mirror, so moving sideways is direct). 예랑님 was shown the full list of live sentences and may ask for more changes.

Checked: typecheck and tests on the cloud. Not checked: on the iPhone (the installed build is still f7ae416 with the old sentences), and that tilting the top of the phone toward the face really moves the face up on the front preview.

## 2026-12-26 03:15: selfie guidance on the front camera (Claude, cloud for the rules and screens, Mac for the face reading and the measurements)

예랑님 asked (02:30) for live selfie feedback on the front camera, learned from good selfies. They then said (02:36) that users must not pick a selfie type: the app judges it from how the phone is held and leads to a better position if the learned photos say so. For "the angle that suits your face" they chose plan B first (02:45): compare the visible face proportions with the good selfies, no setup step; plan A (try several angles and pick) only if B disappoints. Decisions are in DESIGN.md 12-3.

What was built:
- Mac (`mac/selfie`, merged here): PoseReader reads the main face (box, roll, yaw, pitch, quality), whether the frame arrives mirrored, face and frame brightness, and the visible face shape from landmarks (`lower` = mouth to chin over eyes to mouth, `side`, `wide`). The values row is 65 long; 47, 49, 59 and 61 still parse.
- `scripts/learn-selfies.ts` → `src/domain/selfie-table.ts`: 43 usable selfies out of 72 measured faces (four posts and 11 captures from 예랑님). Each photo gets a kind by where the phone was held (from the captions and by looking; it cannot be measured from a photo): slightly above eye level, from above, from below, phone tilted and close, turned profile. Each kind is split into far and close at a face height of a quarter of the frame. 8 spots. Mirror selfies, shots of a screen, collages, rotated lying shots and fully hidden faces are left out. Readings stay in `local-notes/selfie-readings.json` (ignored).
- `src/domain/selfie.ts`: reads face size, place, tilt, turn, brightness, chin ratio and how many degrees the phone is above the eyes (tilt sensor plus where the eyes are in the frame). If the user already holds the phone like the photos of a spot, that spot is used; otherwise the nearest one, with more photos pulling harder (so a phone held a little below the eyes is led up to "slightly above eye level"). One instruction at a time: phone height, distance, face place, chin ratio, tilt, turn, brightness. The last four are soft and are dropped after 8 s without change.
- Screens: the front camera now reads frames (it did not before), shows the sentence, a target face frame and a small label of the spot ("눈높이보다 살짝 위 · 셀카 19장 기준"). The start page has one "셀카 카메라 열기" button. The old notice "앞 카메라에서는 아직 안내가 없어요" is gone.

Checked:
- `npx tsc --noEmit` clean, `npm test` 297 pass (29 new selfie tests, 1 session test).
- Simulation of nine ways of holding the phone: each ends in green; a phone held 12° below the eyes is led up, a phone held 25° below with a turned face is treated as a from-below selfie.
- Browser rehearsal with a stand-in camera and a drawn oval for the face (no real photo): start page button, first pick after 0.5 s, "폰을 조금 더 올려요" to green, the chin-ratio sentence, far, from above, from below, tilted phone, no face, dark face, the six-dot panel note, guide off and on, switching to the back camera and back, shutter and review. Sentences fit on one line; the label sits above the lens buttons.

Not checked (nothing ran on an iPhone, no real face):
- Whether the front camera delivers frames to the reader on the iPhone 13 at all, and whether the camera still starts with the frame output attached on the front side.
- Whether front frames really arrive mirrored like the preview. 03:23 fix: the first version flipped front frames when the `mirrored` flag was false, but that flag is VisionCamera's `isMirrored` ("still needs flipping"), which is always false with physical buffer rotation because the buffer is already mirrored. So every front frame was flipped a second time and left/right would have been opposite to the preview. Now the screen flips only when the flag is true. To confirm on the phone: raise the right hand and see that the target frame follows the face on the same side.
- The front field of view (0.78 for the half long side is an estimate), the eye line (40% from the top of the face box) and therefore the phone-height number.
- How much `lower` moves on a live face with talking, smiling or props. On photos it moved 0.015 (max 0.07) under mirroring.
- The phone-height ranges per kind are read from captions, not measured.
- Times in this entry were first written about an hour and a half ahead of the real clock (04:10, 04:40, 04:50, 04:55). They are corrected here from the commit times (KST).
- 03:20 (Mac): 00c3fe5 checked (typecheck clean, 297 tests pass, simulator Release builds, the start page shows the selfie block intact), built for the device and installed on the iPhone 13; it opened. No photo taken. 9fc7e92 is kept in `~/Developer/insta-shot-prebuilt-9fc7e92` for rollback. Mirroring: `mirrored` is VisionCamera's relative `Frame.isMirrored` ("still needs flipping to match the output"), always false with `enablePhysicalBufferRotation` and mirror mode 'auto'; CaptureScreen flips when it is false, which likely flips front frames twice (see the Mac note).
- 03:28 (Mac): f7ae416 (the mirroring fix) built for the device and installed on the iPhone 13 over 00c3fe5; not opened because the phone was locked. No photo taken. Kept: `~/Developer/insta-shot-prebuilt-f7ae416`; 9fc7e92 stays the rollback build.

## 2026-12-26 01:30: theme mode (Claude, cloud for the screens, Mac for the table and rules)

예랑님 asked for themes (카페, 학교, 길거리): they pick photos they like per theme, the app measures them and gives live feedback for the chosen theme. On 2026-12-26 they said to build it as recommended. Decisions are in DESIGN.md 12-2: street first, the app suggests one composition and the user changes it, pose is only a suggestion, no colour correction yet.

What was built:
- `scripts/learn-themes.ts` turns each curated photo into one card and groups cards with the same framing and side into up to 5 representative compositions per theme (`src/domain/theme-table.ts`). Themes today: street (9 photos: 2 street, 5 terrace or railing, 2 palace or park, because only 2 real street photos exist) and stairs (14). Cafe has only 4 portrait photos, so it is left out (5 is the minimum). Photos and per-photo readings stay in `local-notes/`.
- `src/domain/themes.ts`: ranks the cards by how little the photographer has to move, picks one after 0.5 s, holds it, and turns it into a recipe so the existing guidance rules apply unchanged. A fixed card keeps to that card. The size is refit once when the feet come into view, as in the recommendation mode (without it "발이 잘려요" and "카메라를 위로" alternated for long-legged subjects).
- Each card carries the joints of its middle photo as a suggested pose (relative to the nose, in torso lengths, 2 decimals). This is the one place where numbers from a single photo are committed; DESIGN.md 12-2 and 13 say so.
- Screens: theme tiles on the start page (a drawn figure instead of a photo), a card bar above the lens buttons with arrows and dots, a sideways swipe on the preview, a card sheet from the top-right button, a faint figure of the suggested pose inside the guide (toggle "제안 포즈" in the six-dot panel), and the review compares the shot with the card it followed.
- PoseReader now also reports person and background brightness (two optional values at the end of the row). Nothing uses them yet.

Checked:
- Typecheck and 262 tests.
- Simulated photographer (2D, 12 runs per photo, all 36 readable photos as the subject): automatic pick reaches green in 428 of 432 runs for street and 427 of 432 for stairs, median 6.5 s. With each card fixed and that theme's own photos as the subject: 95 to 100%. Greens that end off target (about 6%) are seated people read as standing and one photo with no joints, the same weak spots as the recommendation mode.
- Browser walk-through with a stand-in camera and tilt sensor: start page, both themes, automatic pick, arrows, swipe left and right, a tap does not change the card, card sheet, figure toggle, shutter, review. The old recommendation mode still reaches green.
- Simulator Release build with the screens (Mac, iPhone 17 simulator, no camera there): start page theme row, the card bar above the shutter, the card sheet and its sideways scroll, the six-dot panel with "제안 포즈", and the figures all draw without overlap or blotches. Two things seen there: the grid showed through the card bar (made darker afterwards, not looked at again), and the seated card's figure is mostly a torso with a short leg because that photo's lower legs were not read.

- 2026-12-26 02:04 KST: the 9fc7e92 Release build was installed on the iPhone 13 (copy in ~/Developer/insta-shot-prebuilt-9fc7e92; 3540159 kept for rollback). It was not opened: the phone was locked, so the launch was refused and the 30-second check did not run.

Not checked: nothing ran on the iPhone or with a real person. The swipe was tried with a mouse only; whether it fights with tap-to-focus or pinch on a touch screen is unknown. The figure is drawn with plain views and its look on iOS has not been seen.

## 2026-12-25 04:05: 3540159 installed on the iPhone 13 (Claude, on the Mac)

Release build with the JS bundled, installed over the previous app so references and settings stay. It launched and was still running 30 seconds later. Typecheck, 243 tests, and the reference sets (51 of 54) were rerun on the same commit. No photo was taken, and the guidance has not been seen on a real person yet. Builds are kept on the Mac: `~/Developer/insta-shot-prebuilt-3540159` (current) and `~/Developer/insta-shot-backup-54308a8` (the version before tonight, for going back).

## 2026-12-25 03:59: phone angle with winter coats (Claude, in the cloud)

Simulated a tall photographer (phone starting at 1.5 to 1.75 m) and someone in a long coat whose hips, knees and elbows are read faintly. In the reference mode the posture was then unknown, the loose sitting limit applied, and the green light still came on at up to 22 degrees. A tall, narrow outline now counts as standing, and a truly unknown posture uses the middle of the two limits. Coat runs in the reference mode, 300 runs: angle at green median 14.5 to 7.8, maximum 21.8 to 15.2, all reached green. Without a coat nothing got worse (300/300 standing, 296/300 sitting). 243 tests pass. Simulation only, not a real coat.

## 2026-12-25 03:57: learned from 예랑님's 33 disliked photos (Claude, in the cloud)

예랑님 sent a folder of photos they dislike and asked for guidance that keeps new photos from coming out like those. The photos and their readings are not committed. iPhone originals store the gravity sensor values, so the angle of each disliked photo is exact; location data was not read.

What the photos showed:
- The camera looks down by 13 to 57 degrees in 20 of 33; the other 13 are at 9 degrees or less. The influencer photos carry no sensor data, so their angle was estimated from converging vertical building lines (median error about 3 degrees on the disliked photos that do have sensor data): standing ones all under 10, sitting ones under 20.
- 10 of 33 are tilted sideways by 3 degrees or more, so the existing 3-degree limit stays.
- All 7 ultra-wide (0.5x) ones are close-ups that also look down 24 degrees or more.
- Several have the person slightly lower than the influencer photos do, with empty space above.
- Not usable as a rule: face brightness overlaps between liked and disliked photos, including night ones. A phone or hand over the face and closed eyes are not detected.

What changed (DESIGN.md 6 and 12-1):
- New angle measurement (`pitchDownDegrees`) and the sentence "위에서 찍혀요, 폰을 낮춰요". It blocks the green light. Limits: reference mode 15 (standing) and 22 (sitting or unknown), recommendation mode 11 and 20. Silent when the reference itself looks shot from above.
- Recommendation mode: asks for 1x when the 0.5x lens is on; vertical tolerance 6% to 4.5%.
- Someone sitting, seen from a standing height, read as standing, so the app kept saying "앉아 주세요" to a person already sitting. It now uses the angle and the thigh-to-shin ratio, and gives up on that sentence after 10 seconds.
- The tilt at the shutter is kept with the shot, and the review can say "위에서 내려다보고 찍어 얼굴이 커 보여요" or "사진이 8도 기울었어요".

Checked: 242 tests, typecheck. With the Apple Vision readings, the recommendation mode says something is off in 32 of the 33 disliked photos (31 before); the one it still accepts has a phone in front of the face. The first complaint is only part of it: before this change nobody was ever told that the phone was too high, so fixing distance and position still ended in a green light from above, which is what the simulation below measures. A simulated photographer in 3D space (person 155 to 175 cm, phone starting at 1.3 to 1.7 m, 200 to 300 runs each): angle at the green light, standing, median 14 to 7 degrees and maximum 33 to 15 in the reference mode, 10 to 2 and 27 to 11 in the recommendation mode. Sitting subject in the reference mode: green reached in 62 of 200 before, 295 of 300 now. Reaching green takes longer because the phone has to come down: standing reference 6 to 11 s, sitting about 12 to 15 s. The earlier 2D simulation is unchanged (861/864 and 855/864). Both modes and the review were walked through on screen in a browser with a stand-in camera and tilt sensor.

Not checked: the angle rule has not run on a phone or with a real person.

## 2026-12-25 03:43: composition table from Apple Vision only (Claude, in the cloud)

The 8 sitting photos that had been read with MediaPipe were replaced with Apple Vision readings from the Mac; the table was regenerated (34 photos). Only the sitting framing and the side shift moved, by up to 0.02 of the photo height. Simulation after the change (24 runs per photo): reference 861/864 green, recommendation 851/864. Leaving each photo out of its own table, 18 of 34 influencer photos are already good and 1 of 22 ordinary portraits. A person on a chair facing the camera reads as standing (7060, 7062), so the automatic pick treats them as standing; choosing "앉은 모습" by hand works.

## 2026-12-25 03:40: winter coats in the recommendation mode (Claude, in the cloud)

Simulated people whose hips, knees and elbows are hidden by a long coat (outline 15% wider). The reference mode held up (215 of 216 green). The recommendation mode compared the coat's outline with the average outline in the table, so some greens were far too close. For table-made recipes guidance.ts now uses shoulder width or head-to-shoulder height, whichever is larger (turning narrows the shoulders, bowing the head shortens the neck), before falling back to the outline. Coat runs: green 206 to 213 of 216, wrong size at green 42 to 28. Normal clothes: wrong size 54 to 38 of 864. Recipes from a reference photo are measured exactly as before. Also simulated: back view, one side hidden, outline only, and holding the phone sideways (99% green in both modes). 230 tests pass; the new test fails without the change. Simulation only, no real coat.

## 2026-12-25 03:35: recommended compositions without a reference (Claude, in the cloud)

예랑님 asked for guidance when no reference is attached, judged by the influencer photos they gave, not by Claude's taste. DESIGN.md 12-1 has the design.
- `scripts/learn-compositions.ts` turns readings of those photos into `src/domain/composition-table.ts` (34 photos: 11 full body, 10 cut above the knee, 12 sitting, 1 unclear). Only medians and middle-half ranges are committed. 26 of the photos were read with Apple Vision on the Mac; the 8 sitting ones sent at 03:25 were read with MediaPipe in the cloud and **should be replaced with Apple Vision readings** (`--write` regenerates the table).
- `src/domain/compositions.ts` picks the framing that needs the least movement and turns it into an ordinary recipe, so guidance.ts and guidance-session.ts are reused. Pose and posture checks are off in this mode.
- App: "레퍼런스 없이 추천 구도로 찍기" on the start page, a chooser sheet on the capture screen (how much of the body, which side), and the review screen compares the shot with the recommended composition. The screen states the basis ("인플루언서 사진 34장을 재서 정한 기준이에요") and does not call it AI.
- Guidance fixes that also change the reference mode: when tilting for headroom would cut the feet or head, it says move back instead of alternating between two sentences; shoulders and nose can measure size when the live person is cut off at the edge; the green light does not switch on while another instruction is about to replace it.

Checked: typecheck, 229 tests. Simulated photographer (reacts late, shaky hands, joint noise, someone with a different body), 12 runs for each of 36 photos: reference mode 430/432 reached green, median 7.6 s, slowest tenth 11.8 s; recommendation mode 427/432, median 5.2 s, slowest tenth 9.4 s. In 31 of the 427 the final size was still off by more than the tolerance in the true (noise-free) picture, mostly turned bodies and long legs. Leaving each influencer photo out of its own table, the app calls 21 of 34 already good; of 22 ordinary public portraits, 1 (those were read with MediaPipe, so the comparison is rough). Both modes were also walked through on screen in a browser with a stand-in camera: start page, sentences, green light, chooser, shot, review.

Not checked: none of this has run on a phone or with a real person. Upper-body framing has too few photos and is not in the table. The background is not read.

## 2026-12-25 03:24: stop talking sooner once a move is done (Claude, in the cloud)

Simulated a photographer who does only what the app says (reacts 0.5 s late, keeps moving until the sentence changes), using the Apple Vision numbers of 예랑님's 28 usable captures as references, a slightly different body and pose, hand shake and joint noise. 99% already reached the green light, but people walked past the right spot because a finished "앞으로" stayed on screen for 350 ms after smoothing, and then heard "뒤로". New `releaseDelayMs: 150` in guidance-session.ts: starting a new instruction still needs 350 ms, but a finished move is withdrawn after 150 ms. Median time to green 9.8 s to 7.8 s, slowest tenth 18.9 s to 11.7 s; in the new unit test forward/back reversals fell from 21 of 40 runs to 2. The existing flicker tests still pass (100 ms did not).

Measured joint noise on the 02:00 recordings (Mac tool) is 0.1 to 0.9% of torso length for clear joints; the simulation used about 3%, so it is harsher than those recordings. This is a simulation: real walking behaviour has not been checked on a phone.

## 2026-12-25 06:30: face fallback when no body is found (Claude, on the Mac)

PoseReader.read now falls back to the largest face (at least 8% of the picture width) when Vision finds no body box and no pose. It guesses a head-and-shoulders box from the face, and the person segmentation then widens it to the real silhouette. Before, close portraits and profile faces were refused as "no person": D-3 in the reference sets (a close portrait in a coat), and IMG_2715 (profile) and 2848 (crowded subway) in 예랑님's "별로인 사진". Those three now get a person box (guidance is then size and position only, since no joints). Nothing else changed: the 26 + 9 + 12 Instagram captures and the other 31 photos read exactly as before, the empty picture still reads as no person, and sets stay 51/54.

## 2026-12-25 06:10: night photo crop fix and heat throttling (Claude, on the Mac)

- PoseReader.filledArea no longer strips bands from camera-shaped pictures (3:4 or 4:3). A real night photo (IMG_3815 in 예랑님's "별로인 사진" folder) lost its top 21% because the black sky looked like a letterbox. Screenshots (narrower than 0.52) still go through the Instagram crop, and other shapes still get band stripping. Rechecked: 26 + 9 + 12 Instagram captures crop exactly as before; only 3815 changed among the 33 photos; sets still 51/54.
- HybridPoseDetector analyzes less often when the phone is hot: every 0.19 s at thermalState .serious, every 0.32 s at .critical (normally 0.095 s). Session timing is time-based (1.5 s gap limit), so 3 reads a second still works.

## 2026-12-25 05:45: 9 sitting captures; "서 주세요" turned off (Claude, on the Mac)

예랑님 sent 9 sitting captures (IMG_7059 to 7068, not committed). All crop correctly. Sitting reads as sitting on 7059, 7064 to 7067 (floor, stairs, ledge, side views); 7063 and 7068 unknown; 7060 and 7062 (on a chair, facing the camera) read as standing because the thighs point down in the picture. So the posture rule now only says "사진처럼 앉아 주세요" (reference sitting, person clearly standing) and never "사진처럼 서 주세요", which could hit someone already sitting. Tried and dropped: calling a pose full-body when the person box ends above the bottom edge (fixes 7034, 7035, 7043, 7045 crop kinds) broke the real-photo grading (feet-cut on a look-alike), so crop kind is unchanged.

## 2026-12-25 05:30: focus check gives up in the dark; saved references checked (Claude, on the Mac)

The focus check blocks the green light last. In a dark evening scene the blur value may never pass even after tapping to focus. guidance-session.ts now stops blocking once "초점이 흐려요" has lasted 5 s with everything else right, until the composition changes again. Darkened and noised test photos (8 photos, 3 darkness levels) all stayed under the blur line (0.13 to 0.36 against 0.52), so this is a safety net, not something the simulation triggered. 214 tests pass.

Checked the cloud's saved references on the simulator: picked 2, force-quit, reopened: both back; deleted 1, reopened: stays deleted and its file is removed; "모두 비우기" appears with 2 or more photos. A cold start on the simulator shows a white screen for about 20 s before the list appears (also before this change).

## 2026-12-25 05:10: 26 real Instagram captures (Claude, on the Mac)

예랑님 sent 26 more captures (IMG_7032 to 7057, not committed). Five did not crop: the black full-screen post viewer shows a photo shorter than 3:4 with long black bands, which the blank-run rule rejected. postPhoto now (a) looks for the first blank row within 3 rows outside each edge and skips the block if there is none on either side (a boundary inside the photo, such as a blown-out sky), (b) counts the blank run from there, and (c) accepts a long run only in dark mode when the run is pure black (max channel at most 4 on 99% of each row) and the first row inside the photo is at least 90% non-black (a straight photo edge). Result: 26/26 crop within 15 px of the true edges; the earlier 3 captures and the 12 mock screens are unchanged.

Reading the cropped photos showed the sitting rule called two standing people on stairs sitting (7045, 7046: faint knee points on a hand or a step). `postureOf` now says unknown when the two legs disagree, or when every sitting-side knee is below 0.2 confidence. Now: 7032, 7034 and the earlier squat 7030 read as sitting; the squat 7035 and leg-up 7050 read as unknown; no standing photo reads as sitting. Test sets 51/54, 213 tests pass.

## 2026-12-25 04:50: sitting references (Claude, on the Mac)

A sitting or squatting reference used to get odd limb-angle phrases, and with the pose switch off a standing person could turn the light green. `postureOf` (pose-limbs.ts) now compares how far the knees sit below the hips, divided by torso length: under 0.3 is sitting, over 0.45 standing (test photos: squat about 0, standing 0.5 to 1.1), otherwise unknown. When the reference and the live person differ, the guidance says "사진처럼 앉아 주세요" or "사진처럼 서 주세요" before anything else, even with pose guidance off, so no green light. Test sets still 51/54; replaying the standing recording against 예랑님's squatting capture with pose off gives 0% green (before: could pass). 212 tests pass. Not tried with a real sitting person.

## 2026-12-25 04:30: stick with the subject through passers-by (Claude, on the Mac)

The live subject used to jump to anyone who looked twice as large (a passer-by close to the camera). Now the reader keeps the previous subject while it is at least 15% of the largest person, and SubjectTracker (PoseReader.swift, shared by the app and the Mac tool) only hands over after a much larger person has stayed for 3 seconds. `npm run read-photos -- <folder> --sequence 10` reads a folder as a 10 fps sequence the same way. Mock sequences: a 0.6 s passer-by never took over (28/28 frames stayed on the subject); a large person staying 3 s still did not take over within 3 s. Single-photo readings unchanged (9 photos byte-identical). Simulator build passes; not tried with real crowds.

## 2026-12-25 03:04: field robustness (Claude, in the cloud)

예랑님 asked for an overnight pass to make the app usable outdoors. This part covers the app around the guidance; the reader and the guidance rules were not touched.
- The capture screen no longer lets the phone go to sleep (`expo-keep-awake`, already installed through `expo`, now a direct dependency).
- When another app or a call takes the camera, the last sentence, the green light and a running timer are cleared. If iOS stops the camera because the phone is hot, one line says so. `isActive` is unchanged: iOS pauses and resumes the session itself.
- References survive an app restart: the files are copied to the app's own `references` folder with a small list (`services/reference-store.ts`, `domain/saved-references.ts`). Only file names are stored, because the app folder's address changes on reinstall. Removed references are deleted from the folder. "모두 비우기" (asks first) empties the list. A missing or broken list means an empty start page.
- Switching to the front camera shows "앞 카메라에서는 아직 안내가 없어요." for 3 seconds.
- Tapping to focus shows a yellow square at that spot for about a second.
- The side-by-side screen reads the shot and says how it differed (`useShotReview.ts`, existing `shot-review.ts`). It reads only when that screen is open, follows the "포즈 안내" switch and skips front-camera shots. A shot with a plain black or white band (night sky, wall) is converted back to whole-photo coordinates first (`wholeFrame`).
- Checked: typecheck, 209 tests (5 new), and the start and side-by-side screens drawn in a browser with stand-in photos and text.
- Not checked: none of this has run on an iPhone or a simulator yet. Copying files, the real interruption events, the screen staying on, the focus square's position and the review of a real shot all need the device.

## 2026-12-25 04:00: plain start page (Claude, on the Mac)

예랑님 asked for a plain start page that goes straight to picking references. Removed the illustration, the hero text, the FRAME header and badge, and the 01/02/03 step bar (on every screen; the check and review screens keep their own titles and back button). Empty state: title, one line, a large "앨범에서 사진 선택" button, privacy line; the footer is hidden until a photo is picked. Checked on the simulator: empty, three photos, one photo, next to the check screen and back, delete back to empty. Typecheck and 204 tests pass. Camera, guidance and cropping untouched.

## 2026-12-25 03:40: real Instagram captures, manual crop (Claude, on the Mac)

- 예랑님 sent three real Instagram post captures (light mode, 3:4 photos; not committed). The Swift reader crops all three within 15 px of the photo edges (7029: 475–2019 vs 465–2025, 7030: 519–2070 vs 516–2076, 7031: 534–2078 vs 528–2088). Gaps are now joined only between blocks of 5%+ height, so dense text rows (song title, long caption) are not glued to the photo; a capture with a dense caption added under 7030 still crops right. The 10 made-up screens, the Photos-app capture and a plain photo give the same results as before.
- Read with Apple Vision after cropping: 7029 (hugging two plush toys) gives few joints and a chest-up recipe; pose does not block. 7030 (squatting) gives a full-body recipe; a standing full-body photo scores pose 44, so the pose check stops the green light while the pose switch is on (with it off, a standing person could pass). 7031 (side face, small people behind): the reader had taken a background person's skeleton as the main person's; fixed (`minPoseShare` 8%), now 0 joints and box-only guidance. Re-reading all 60 test-set photos gives identical results; test-page sets 51/54 as before.
- Manual crop (`CropEditor.tsx`, `domain/crop-box.ts`): corners and box drag, "원본으로" to undo; the original and the crop box are kept on the Photo (`original`, `crop`, `manual`). The editor and the auto trim now read the file's real pixel size; the picker reported 0 on the simulator, which left the editor blank.
- Checked on the iPhone 18 Pro simulator: open, drag two corners, crop, reopen (crop box restored), back to original. No freeze. Vision does not run on the simulator, so reading after the crop was not checked there. 204 tests and typecheck pass.

## 2026-12-25 03:00: Instagram post screenshots (Claude, on the Mac)

예랑님 will add Instagram screenshots as references. `PoseReader.postPhoto` finds the photo inside an Instagram post screen (rule in DESIGN.md) and the app crops to it like the band trim. The band trim now needs bands of at least 4% (a screenshot's blank 2% above the status bar was being trimmed).
- Checked on the Mac with 10 made-up Instagram-style screens (not real captures; public test photos pasted into a drawn feed layout, light and dark, 4:5, 3:4, 1:1, 1.91:1, with and without a stories row): all 7 normal posts cropped within 0.5% of the true edges. A photo whose top fifth is plain white and a post cut off by the tab bar were left uncropped, as intended. The Photos-app screenshot and a plain photo behave as before.
- Not checked: real Instagram captures (asked 예랑님 for two or three), a post half-hidden at the top of the screen (would be cropped wrongly), the phone.

## 2026-12-25 02:30: screenshot references, first live-person recording (Claude, on the Mac)

예랑님 filmed himself at home (screen recordings 2 and 3, reference "IMG_7024 2.PNG", a Photos-app screenshot with black bands). The green light came on while he stood clearly smaller and lower than in the reference.
- Cause: the black bands were read as part of the photo, so the target frame, size, position and crop were all off.
- Fix: `PoseReader.filledArea` trims plain black or white bands (each at least 2% of the side, one even colour) before Vision reads the photo, and returns the read area as four extra numbers. The app then crops the reference file to that area (expo-image-manipulator) and swaps it in (`replace`), so every screen shows the trimmed photo. Instagram screenshots with text and buttons are not trimmed; the caution sentence stays for those.
- Pose (second fix): in the reference his right elbow points at the camera and the thumb is at shoulder height; at the green light the thumb was at chest height but every limb angle was within 3–9° (the elbow was too faint to read in some frames, and such limbs are skipped, not counted as matching). Now, when the reference hand is above its elbow, the hand height from the shoulders (in shoulder widths) is compared too: 0.05 dead zone, then 200° per width (25° at about 0.18). Skipped when the body is turned (shoulder width < 1.2 × nose-to-shoulder height). Real-photo look-alikes stay under 0.13; his frames measured 0.18–0.25 and now say "오른손을 더 올려 주세요". New test in pose-limbs.test.ts; 200 tests pass; the test-page sets still 51–52/54 (PC-2 and PA-3 swap which arm is named when both differ).
- Position tolerance (6%): in the recording he stood about 5% lower than the reference (y +0.045–0.052) and 2–8% sideways. Not changed; left for 예랑님 to decide after a real test, since the size check now catches these frames.
- Checked on the Mac: his reference trims to y 0.09–0.91 (9:16). The recording's camera frames read against the trimmed reference now say "더 가까이" where the old app gave the green light (size 0.72–0.78). Typecheck and 199 tests pass. Installed on the iPhone; not checked there yet.

## 2026-12-25 01:00: getting ready for the first outdoor test (Claude, on the Mac)

예랑님 will photograph a person in Yeouido on 12/25. Changed tonight:
- After the shutter the app saves to the album at once and stays on the camera, like the stock camera. The bottom-left thumbnail opens the side-by-side screen; "계속 찍기" goes back. A failed save shows one line on the camera and can be retried on the side-by-side screen. The add-photo permission text is in the built Info.plist (checked).
- A "포즈 안내" tile in the six-dot sheet. On by default (예랑님's choice that the pose must match stays). Off: no pose sentences and the pose does not block the green light. Added by Claude for winter coats; 예랑님 still has to confirm it.
- Upper body (chest-up references): size is now measured from the nose-to-shoulder distances and shoulder width before the person box. The box shrank to a third when the person sat low in the frame, so "카메라를 아래로" came out as "훨씬 가까이 가요". When the person comes so close that Vision loses them, the app now says "훨씬 뒤로 가요" instead of "사람이 화면에 안 보여요".
- Checked on the Mac: typecheck, 197 tests, and the test-page sets read by Apple Vision: 52 of 54 as expected (a different arm in one pose picture counts as right). Still wrong: upper-body "far" says "가슴 위만 나오게 앞으로 가요" (arguably right), and the upper-body "near" picture alone finds no person at all (the new rule only helps when the person was seen close first).
- Not checked: none of this on the phone. No photo was taken (night, shutter sound). Saving, the thumbnail and the pose tile need a check in daylight.
- Rollback: the version installed before tonight was built from e93a74a.
- The build copy now lives in `~/Developer/insta-shot-build` (the old scratch copy was wiped by a restart). When copying, exclude only the top-level `/ios`, or the pose module's own `ios` folders are skipped too.

## 2026-12-20 night: can one photo tell the phone height? (experiment, nothing in the app)

- Tool: Apple Vision `VNDetectHumanBodyPose3DRequest`, camera position and direction relative to the body. Run on the Mac only.
- Its camera height value does not work: on a drawn body model with known camera heights (0.2 to 2.0 m) it stayed almost flat from the front.
- Its camera direction angle does follow the height from the front and at 35 degrees (28 drawings, 4 series, all in the right order, about -15 to +15 for 19 to -31 real degrees). From behind it is wrong or missing.
- Re-framing one real photo moves it 1 to 2.5 degrees for clear full-body shots (u10, u25, u31), but 12 to 24 for long coats (u16, u30). Moving the person up or down in the frame changes it a lot, so it can only be compared after size and position match.
- Leg to torso ratio also falls with height, from behind too, but only about 6 percent between waist and eye height, which is within how much people differ.
- Next: real photos of a person taken at known heights (knee, waist, eyes). Without them there is no proof it works on people. The live side can use the tilt sensor; only the reference needs guessing.

## 2026-12-20 night: framing guidance, part 1 (Claude, on the Mac)

- Plan for framing, in order: cut-off and lens (this change), phone height and tilt (experiment first), background, then distance and position accuracy. Pose stays required for the green light.
- `guidance.ts`: `cropGoal` names how far down the body the reference goes; `feet-cut` and `head-cut` block the green light; `switch-lens` comes before distance. `lens.ts` maps EXIF focal length to 0.5, 1 or 2. Only the focal length is read from EXIF.
- Checked on the Mac: 194 tests; 8 new crop pictures read by Apple Vision all gave the intended sentence; pose set unchanged. A long coat (u16) was first mistaken for a waist-up shot, fixed with a body proportion check.
- 2026-12-20 23:32, reported by 예랑님 on the iPhone: "전신" crop set 2 of 5 right (match and far). Reproduced on the Mac: the phone saw slightly past the edge of the test picture, so the person box ended at 0.98 and did not count as cut. Hip confidence hovering around 0.4 also dropped the wording. Fixed with a looser edge (0.95), a lower confidence for this check only, and shoulders as a fallback. The test page pictures now continue past the corner marks. After the fix, 34 imperfectly aimed versions of the cut pictures all give the right sentence on the Mac. Phone retest is open.
- Not checked: lens guidance with a real 0.5x photo, and whether Instagram downloads keep focal length (most are expected not to).

## 2026-12-20 22:00: pinch zoom did nothing on the phone (Claude, on the Mac)

- Reported by 예랑님 on the iPhone 13. Cause, from reading the code: VisionCamera's preview is a plain `UIView`, which takes one finger only, so the second finger never reached React Native.
- Fix in `CaptureScreen.tsx`: a transparent `Pressable` covers the live camera and receives the touches. Tap to focus now goes through `CameraRef.focusTo`, because the library's own tap gesture sits under that layer.
- With the reference overlay on, two fingers still resize the reference, not the zoom.
- Typecheck and 181 tests pass, but they do not cover touches. Pinch and tap to focus still need a check on the phone.

## 2026-12-20 late: standing-pose guidance rewritten (Claude, on the Mac)

- 예랑님 decided: standing poses first (sitting later), no green light when a limb is off by more than about 25 degrees, and sentences the photographer reads aloud to the subject.
- `pose-limbs.ts`: adjustments now include out/in and turn-front/turn-back; `LimbFocus.side` is the subject's own left or right. Checked on Apple Vision readings: labels are the subject's own side in 13 front views and in the readable single-person back views from Wikimedia.
- `guidance.ts`: `maxLimbDegrees` 25, release 20 (`poseIsOff`). `guidance-session.ts` smooths each limb angle. `phrases.ts`: new wording.
- Evidence on the Mac: same photo re-framed 120 times, worst wobble 11 degrees; 42 pairs of different poses, no vague sentence left. The stand-in eye (MediaPipe) was shakier on one side view, hence the 0.7 weight for side views.
- Known gaps: a sitting reference still passes while standing; turning only the face reads as tilting the head.
- 2026-12-20 21:58, reported by 예랑님 on the iPhone 13 (photos on the MacBook screen): pose set "걷는 전신" 5 of 5 right, including turning around; match, far and near 3 of 3. The other two pose sets and a live person are still open.

## 2026-12-20 21:30: first full test set on the iPhone 13, 9 of 9

- 예랑님 ran the "걷는 전신" set (photos on the MacBook screen, phone pointed at them) and reported every step right: match, far, near, left, right, up, down, pose, nobody. Reported by 예랑님; not measured by us. Which build was used was not recorded (the focus-check build was installed about 21:26).
- Still open: the other sets, a real moving person, the blurred case, and zoom by hand.

## 2026-12-20 night: focus check before the green light (Claude, on the Mac)

- 예랑님 found the app saying "지금 찍어요" on an out-of-focus picture. Nothing measured focus before. `PoseReader.swift` now returns a blur number for the person box (re-blur method, 0 sharp to 1 blurred, -1 when there is too little texture), so the value line is 46 numbers. `chooseInstruction` adds `refocus` as the last check; the shutter is never blocked.
- Line: `maxBlur` 0.52, release 0.48. Evidence on the Mac with photos shrunk to about live size: 61 sharp pictures all at or below 0.413; the same with Gaussian blur radius 3 and 5: 119 of 120 above 0.52. Three real phone shots: sharp 0.40, slightly soft 0.48 (passes), clearly blurred 0.72 (caught).
- **Not verified: blur values from live video frames.** If green never lights on a sharp scene, live frames are softer than stills and the line must go up; if it lights on soft scenes, lower it.
- Likely cause of the blur itself: the phone was too close to the MacBook screen. Not proven.
- Zoom from PRs 7 and 8 (pinch, drag on the lens buttons) reviewed on the Mac. Fixed: with the reference overlay on, the preview's pinch took the two-finger gesture away from the overlay's resize. High zoom may soften the live frame enough to trigger `refocus`; not checked. Front camera has no zoom yet.
- Known weak spot found with an upper-body stock photo (one photo only, graded on the Mac): moved closer gives "no person", shifted down gives "much closer". Not fixed.

## 2026-12-20 evening: first live green light, reference cautions (Claude, cloud session)

- **First confirmation on the iPhone 13**: with a clean one-person reference, 예랑님 saw the guidance sentence and the green light. The shot pulled from the phone graded size 3%, position 3-4%, pose 97 with the same rules. It was a photo on a monitor, not a live person; a moving person is still unverified.
- Earlier "no green light" was the references: a blog screenshot (model and hairdresser merged into one person), a video capture with the face covered (no joints), a face-only selfie (no joints).
- Added `src/domain/reference-caution.ts`: a readable reference still gets a caution when it looks like a screenshot (aspect below 0.52) or has fewer than 4 confident joints. Shown on the reference check screen and in the capture screen's reference sheet. Verified by tests only, not on a phone.
- Not covered: several people merged into one outline. `PoseReader.swift` does not report how many people it saw; adding a person count there would let the app warn. Needs the Mac.

## 2026-12-20 early morning: level line off by default, side shading removed (Claude, cloud session)

- 예랑님 asked after seeing the phone: no level line, and no translucent left/right bands. The level line is now off by default (still in the six-dot panel). `GuideLayer` no longer shades outside the reference-ratio frame; only the target corner marks remain.
- She also wants the top and bottom bands to be see-through like the stock camera. Not done: our feed is only the 4:3 photo area, so there is nothing to show behind the bands without zooming the preview and cropping the photo. Options to be brought to her.
- Verified: typecheck and tests. Not seen on a phone.

## 2026-12-19 evening: capture screen matched to the second stock-camera screenshot (Claude, cloud session, no phone or Mac)

- 예랑님 sent a new stock Camera screenshot and asked for the same design. `src/CaptureScreen.tsx` now follows it: shutter alone in its row, a pill at the top right above the preview (reference photo, flash, overlay toggle, six-dot settings), VIDEO/PHOTO mode pill, sizes and positions measured from the screenshot (see DESIGN.md).
- Verified: `npm run typecheck` and `npm test` pass. **Not verified: nothing was rendered.** The layout has not been seen on a phone or simulator; check on the iPhone 13 after the next install, in particular that the top pill does not collide with the Dynamic Island/notch area or the back arrow, and that the bottom row fits above the home indicator.
- VIDEO does nothing yet except show a "준비 중" notice.

## 2026-12-19 native reader, capture screen and wiring (Claude, on the Mac with the iPhone 13)
This section overrides older statements below (separate cameras, missing extractor, missing UI).
- `modules/pose-detector/ios/PoseReader.swift` is the single "eye", shared by the app and the Mac tool. `detectPose(frame)` for live frames (max 10/s, balanced segmentation) and `readPhoto(path)` for stills (EXIF applied, accurate segmentation). Both return 45 numbers; `src/domain/observation-values.ts` turns them into an `Observation`. After editing the spec run `npm run codegen:pose`.
- `npm run read-photos [-- folder]` writes `Observation` JSON next to photos, for `npm run grade`.
- Flow in `src/FrameApp.tsx`: references -> `ReferenceCheck` -> `CaptureScreen` (VisionCamera, laid out like the stock iPhone camera) -> side-by-side review. `GuideLayer` draws the target box, sentence, level and highlighted limb. Guidance runs on the back camera only. Gemini code is kept but unreachable: `CLOUD_ANALYSIS_ENABLED = false`, and `LiveCoach.tsx` is no longer mounted.
- Later the same night, after an independent review and a synthetic photo evaluation:
  - `guidance.ts`: size = median length ratio of body segments seen in both pictures (at least 5), then torso, then uncut box height, then uncut box width, then any few segments left, else `unknown` (no distance call and never green). The session keeps a joint-based size for up to 1 s when joints fade. Position compares only shoulder/hip joints visible in both. Basis names changed (`ScaleBasis`).
  - Evaluation: 2 stock photos, 1,188 crops: right 817 -> 989, false green 41 -> 3, missed green 27 -> 12, wrong instruction 137 -> 18. Back views only, same pixels as the reference; not an accuracy figure. Heavy blur is still weak.
  - `PoseReader.swift`: the silhouette follows only mask pixels connected to the subject; live frames stick to the previous subject (overlap > 0.4) unless someone is twice as large.
  - Capture screen: shutter no longer locks after a camera flip (VisionCamera fires `onStarted` only when the session starts, so readiness uses `onConfigured` too); settings live in `FrameApp` and survive a retake; upside-down holding is supported; stale green is dropped after a 1.5 s frame gap.
  - None of the items in this block has run on the phone yet.
- A second independent review found 8 issues in those fixes (two were regressions in the size rules); all are fixed. The pod compiles with `-O` even in Debug because the per-pixel silhouette scan is too slow otherwise.
- 2026-12-20: the capture screen layout was compared side by side with the owner's stock-camera screenshot in the iPhone 18 Pro Max simulator (no camera there, so lens buttons and flash were not shown). The owner's iPhone 13 screenshot (front camera) then confirmed the layout, the flip to the front camera, an enabled shutter, and the level line. Not yet seen: back camera lens buttons, flipping back, live guidance with a person.
- This checkout is inside an iCloud-synced folder. Large installs make iCloud saturate disk and CPU for a long time; run heavy checks in a copy outside Documents.
- Do not trigger test captures automatically: the shutter sound is audible.
- Four design adaptations in DESIGN.md section 4 are provisional until the user answers.
- Verified on the physical iPhone 13: install and launch; reference check on one photo (box and 12 joints visually correct, 0.5-0.8 s); capture screen renders with target box and "no person" sentence; 10 analyses/s with balanced segmentation; one capture, then the side-by-side screen.
- Verified on the Mac only: 12 sample photos read and inspected; one photo cropped 9 ways graded 8/8 with balanced or accurate segmentation, 5/8 sentences with fast. Directions only, not an accuracy figure.
- Also seen on the iPhone: settings sheet, reference sheet and first screen render; the camera opens about 0.6 s after leaving the check screen (debug build).
- Not verified: live guidance with a person in view, ready state and haptic, roll direction, limb highlight, flicker, heat and battery, landscape, timer, flash, front camera, album save in the new screen.
- Building: the Korean folder name breaks CocoaPods, so copy the repo to an ASCII path first. Keep nested `dist` folders in node_modules. On this Mac `pod install` needs `RUBYOPT=-rlogger`; unset it before xcodebuild.

## 2026-12-19 design reset and guidance core (Claude, cloud session, no phone or Mac)
- The user re-planned the app in an interview. Priority 1: reference-based live feedback computed on device. Priority 2: per-place popular composition ranking. Gemini is not used while shooting; the existing Gemini code stays in place, switched off. See DESIGN.md.
- New pure TypeScript modules in `src/domain` (no native code, no UI wiring yet):
  - `observation.ts`: the `Observation` format the native "eye" must return for both a reference photo and live frames, plus guide-frame projection so a 4:5 reference can be compared inside a 3:4 or 9:16 camera frame.
  - `recipe.ts`: turns a reference `Observation` into a numeric `Recipe` (aspect, person box, crop kind, torso length, anchors, landmarks, optional label/place). No image is stored.
  - `pose-limbs.ts`: pose score from limb directions (angles). Replaces the position-based score in `pose-comparison.ts` for guidance, because that score rated arms-raised versus arms-down at 92. `pose-comparison.ts` is kept for its types and existing tests.
  - `guidance.ts`: measures recipe versus live differences and picks one instruction in priority order (distance, horizontal, vertical, roll, pose). Thresholds live in `DEFAULT_GUIDANCE_CONFIG` and are provisional.
  - `guidance-session.ts`: stabiliser for live use (smoothing, switch delay, ready delay, lost-person grace, hysteresis). Timings in `DEFAULT_SESSION_TIMING`, also provisional.
  - `phrases.ts`: every on-screen sentence in one file for the user to edit. Tone not decided yet.
  - Added later the same night (cloud session): limb-specific pose guidance. `compareLimbs` now returns every compared limb with an `adjustment` (`raise`, `lower`, `lean-left`, `lean-right`, `match`) and a `screenSide` decided from where the limb appears in the live frame, not from the anatomical joint label. `phrases.ts` gained `POSE_PHRASES`, `posePhraseFor` and `phraseForGuidance`. `GuidanceOutput` gained `poseFocus` (the limb the sentence is about, for highlighting it in the overlay); the session keeps the same limb until it drops below 15 degrees and only names a new limb at 20 degrees or more, so the sentence does not alternate between limbs. `Measurement` gained `poseLimbs`.
  - Shake simulation (`guidance-jitter.test.ts`, helpers `seededRandom` and `shaken` in `test-observations.ts`): 20-second runs at 10 fps with per-joint noise, box noise, slow hand sway, uneven frame timing and dropped detections. It exposed two weaknesses that are now fixed: vertical position was anchored on the nose alone (one noisy joint), and is now measured from the shoulder and hip joints seen in both pictures (`verticalBasis` in `Measurement`); and the hysteresis band was narrower than a 2 percent hand sway, so `releaseFactor` went from 0.7 to 0.5. These are still synthetic numbers, not measured device jitter.
  - Real-photo checks (cloud session, stand-in eye): `src/domain/fixtures/real-sheet.json` and `real-sequences.json` hold numbers only, read with MediaPipe Pose from 22 public photos re-framed 14 known ways each (308 shots) and from three simulated 12-second camera moves. `src/domain/real-photo.test.ts` re-grades them on every `npm test`. Rebuild steps and photo sources: `scripts/cloud-eye/README.md`. No photos are committed. MediaPipe is not Apple Vision, so this shows the rules behave on real human numbers, not iPhone accuracy.
  - Two measuring designs met at the 07:00 merge. The cloud session had a four-cue median (box, torso, shoulders, head) with a nose-and-shoulders anchor; the Mac session had the body-segment median with a shared-torso-joint anchor, checked against Apple Vision on 1,188 crops. On the 308 fixtures they score the same within one shot (306/297 versus 305/296), so the Mac version was kept because it is the one tested with the real eye. `scaleCues` and `positionBasis` do not exist; the fields are `scaleBasis` and `verticalBasis`.
  - Kept from the cloud session, on top of the Mac rules: the outline-only path. The live outline is taken as the camera saw it (`ProjectedObservation.fullPerson`, `fullPersonHeight`, `fullPersonWidth`, `clippedVertically`, `clippedHorizontally`) instead of the outline clamped to the guide, and an outline clipped sideways still counts as "closer" when it is already wider than the reference. With all joints stripped from the fixtures: verdict 286 -> 297 of 308, instruction 263 -> 279, false green 20 -> 8. The fixtures keep the same arm pose, so width looks better here than it will with different poses. One expectation in `guidance.test.ts` changed basis (`box-cut` -> `box-width`, same instruction) and a second case was added for `box-cut`.
  - Screen test page: `scripts/screen-test/index.html` (usage in its README). Open it on the Mac, pick a photo that is also the reference on the phone, prop the phone so the yellow corners fill its view, then step through 10 known re-framings; each step shows the sentence the phone should display. It never takes a photo. Checked here by driving the page in headless Chromium, reading each step with the stand-in eye and running the rules: 10 of 10 on three photos; one old studio photo with a small subject lost the person when zoomed out. Not yet tried with a real phone pointed at a real screen. `scripts/screen-test-page.test.ts` fails if its sentences drift from `phrases.ts`.
  - After-shot review (not wired into any screen yet): `src/domain/shot-review.ts` has `reviewShot(recipe, observation)` (level `match`/`close`/`different`, every item past its tolerance sorted by severity, the first thing to fix) and `rankShots` (closest to the reference first). Sentences are in `phrases.ts` (`REVIEW_HEADLINES`, `REVIEW_POINTS`, `reviewTextFor`). To use it on the side-by-side screen, read the captured photo with `readPhoto(uri)` and pass the result in. On the real-photo fixtures the top-ranked shot of every case is a look-alike. Roll is not reviewed because a still photo carries no tilt reading.
  - Open question for the phone: Apple Vision joint confidences. Guidance ignores joints below `MIN_LANDMARK_CONFIDENCE` (0.4, `recipe.ts`). If Apple Vision reports clearly visible joints below that, the app silently drops to the outline-only path. Scaling fixture confidences by 0.45 changes nothing, by 0.35 drops everything to outline-only. Worth logging real confidences once a person is in view.
  - `answer-sheet.ts` + `scripts/answer-sheet-files.ts` + `scripts/grade-answer-sheet.ts` (`npm run grade`): grades the user's pass/fail-labelled photo folders against the rules. It reads `Observation` JSON placed next to each photo.
- Verified here: `npm run typecheck` passed; `npm test` passed (88 tests, 63 of them new). All new tests use synthetic coordinates. A Metro iOS bundle (`npx expo export --platform ios`) built with the new modules temporarily imported from `index.ts`, so their explicit `.ts` sibling imports resolve in the app bundle; the temporary import was removed.
- Not verified: nothing new has run on an iPhone, on a Mac, or against a real photo. No real `Observation` has been produced yet.
- Not built yet (needs the Mac): a Swift entry point that reads one still image and returns an `Observation` with a full-body person box; a macOS command-line extractor that writes that JSON next to answer-sheet photos; switching the capture screen to VisionCamera; the reference-check screen; the overlay UI (target box, one-line instruction, green state, haptics); roll from the motion sensor. The current Swift plugin returns a joint-derived box and a flat number array, so it needs a small adapter to the `Observation` shape.
- The answer-sheet folder (`시험지/`) is git-ignored because it holds photos of people.

## Before 2026-12-19 (summary)

- 2026-11-06: the existing Expo app was put on GitHub so two people could work on it (`yerang/work`, `jeongmin/work`). Default then: a translucent reference overlay on Expo Camera, with optional Gemini guidance, off at first.
- Gemini Live guidance worked but took several seconds per instruction, and still-photo sampling made the preview flicker. It also said "looks fine" for shots whose framing differed. That is why the app moved to on-device measuring (DESIGN.md section 3).
- VisionCamera and an Apple Vision plugin that returns 13 joints were added as a development-only test screen, with a position-based pose score. The score was replaced on 2026-12-19 because it passed arms-raised versus arms-down at 92.
- 2026-12-19: the project became solo.
- 2026-12-22: outdated documents were cleaned up at 예랑님's request (COLLABORATION.md, NATIVE_CAMERA_PLAN.md and the old sections of this file). The previous versions are on the branch `archive/before-md-cleanup-2026-12-22`.
