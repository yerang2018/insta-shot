# Development handoff

Read DESIGN.md (Korean blueprint, source of truth), then AGENTS.md, before changes. Continue this existing project; do not scaffold a replacement.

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

## Target user and value
- Primary audience: boyfriends taking photos of their girlfriends, especially people who find framing and posing difficult.
- Value: make it easier to take a flattering, social-media-ready photo by following simple on-screen framing and movement guidance, without needing photography skills.
- Keep guidance clear and encouraging; do not promise an identical result or a perfect shot every time.
- Capture remains user-triggered; automatic shutter is not part of the product.

## Current product
- Expo SDK 58 camera app; 1–10 references, local translucent reference overlay, capture/review/save, optional Gemini analysis and Live instructions.
- Default: overlay visible, AI off. Overlay supports selection, opacity, pan/pinch, placement lock and temporary hide. It is display-only; captures come from CameraView and album save uses the capture URI.
- Keep provider API keys in server/.env.local; setup:analysis creates independent local pairing/config files. Do not share .env files, photos, or local session notes.
- Optional Live: phone -> local Node WebSocket gateway -> Gemini. About one snapshot per 1.2 s (gateway max 1 fps), refs once, one instruction at a time, 60-second sessions, six starts/hour/process. No microphone or audio playback; generated audio transcript becomes text. No automatic reconnect.
- Cloud guidance still takes seconds. Native live coaching is not implemented. Free API testing must respect the consent shown in the app; no billing changes authorized.

## Recent fixes and evidence
- Added VisionCamera 5.2.4 plus its Worklets/Nitro dependencies. User confirmed frame delivery on a physical iPhone; dimensions and pixel format were not recorded.
- Added an iOS-only Nitro plugin using Apple's Vision framework to return 13 body joints with confidence values, capped at 10 analyzed frames per second. It now also detects an upper-body rectangle to distinguish a visible person from a missing pose. Processing stays on device; no camera frames are saved or uploaded.
- Added a development-only **포즈 감지 테스트** screen with a yellow person box, green joint dots, and confidence. Normal camera capture remains on Expo Camera; this prototype does not compare poses with references or coach composition.
- Added a standalone TypeScript pose comparator using normalized joint positions and person bounds. It reports pose similarity and one next action (framing direction, adjust pose, or hold), and withholds results when too few joints have confidence. Synthetic-coordinate tests cover placement/size, movement direction, pose mismatch, and missing/low-confidence data; it is not connected to reference-photo analysis or the camera UI yet.
- For frames with a detected pose, the iOS plugin now derives body bounds from visible joints; the upper-body rectangle remains the fallback when no pose is found.
- `npx expo prebuild --platform ios --no-install` succeeded. The iPhone 13 simulator build succeeded, and the diagnostic build is installed on the physical iPhone 13. An earlier upper-body test did not show pose landmarks, and the first screen could not distinguish person detection from pose detection; the updated diagnostic still needs a physical test.
- Android inference is not implemented.
- Latest verification: `npm run typecheck` passed; `npm test` passed (25 tests); `npx expo run:ios --device 'iPhone 13' --no-bundler` built and launched on the iPhone 13 simulator, with one Expo module visibility warning. No person was available, so live pose detection was not tested.
- React sibling keys for overlay and Live are now distinct.
- Explicit camera recovery button and Live control zIndex; scrollable consent dialog.
- Gateway accepts same-target HTTP Origin for native LAN sockets; still requires pairing and rejects unrelated browser Origins. Sanitized end codes and numeric close codes only; no raw provider reasons/media/keys in logs.
- User confirmed Live works after connection fixes; then reported distracting flicker.
- Latest flicker changes: animateShutter=false, flash=off, shutter button no longer pulses opacity per sample; only completed AI instructions displayed, with reserved text height. Physical improvement remains unconfirmed. Still-photo sampling can cause device-specific preview interruptions.
- These checks do not prove physical pose detection, phone gestures, saved-photo exclusion, touch handling or visual smoothness.

## Collaboration
- main is the agreed shared version. Use separate work branches and Pull Requests; never assume edits are automatically shared.
- Local runtime addresses/process IDs differ per computer and are not shared configuration. Each person runs their own Expo and backend with their own local credentials.
- Historical local-only development notes are preserved under ignored local-notes/ on the original computer.
