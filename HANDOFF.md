# Development handoff

Read DESIGN.md (Korean blueprint, source of truth), then AGENTS.md, before changes. Continue this existing project; do not scaffold a replacement.

## 2026-12-19 native reader, capture screen and wiring (Claude, on the Mac with the iPhone 13)
This section overrides older statements below (separate cameras, missing extractor, missing UI).
- `modules/pose-detector/ios/PoseReader.swift` is the single "eye", shared by the app and the Mac tool. `detectPose(frame)` for live frames (max 10/s, balanced segmentation) and `readPhoto(path)` for stills (EXIF applied, accurate segmentation). Both return 45 numbers; `src/domain/observation-values.ts` turns them into an `Observation`. After editing the spec run `npm run codegen:pose`.
- `npm run read-photos [-- folder]` writes `Observation` JSON next to photos, for `npm run grade`.
- Flow in `src/FrameApp.tsx`: references -> `ReferenceCheck` -> `CaptureScreen` (VisionCamera, laid out like the stock iPhone camera) -> side-by-side review. `GuideLayer` draws the target box, sentence, level and highlighted limb. Guidance runs on the back camera only. Gemini code is kept but unreachable: `CLOUD_ANALYSIS_ENABLED = false`, and `LiveCoach.tsx` is no longer mounted.
- Later the same night, after an independent review and a synthetic photo evaluation:
  - `guidance.ts`: size = median length ratio of limb and torso-side segments seen in both pictures (at least 5), then torso, then uncut box height, then uncut box width, then any few segments including shoulder/hip width, else `unknown` (no distance call and never green). The session keeps a joint-based size for up to 1 s when joints fade. Position compares only shoulder/hip joints visible in both. Basis names changed (`ScaleBasis`).
  - Evaluation: 2 stock photos, 1,188 crops: right 817 -> 986, false green 41 -> 5, missed green 27 -> 13, wrong instruction 137 -> 18. Back views only, same pixels as the reference; not an accuracy figure. Heavy blur is still weak.
  - `PoseReader.swift`: the silhouette follows only mask pixels connected to the subject; live frames stick to the previous subject (overlap > 0.4) unless someone is twice as large.
  - Capture screen: shutter no longer locks after a camera flip (VisionCamera fires `onStarted` only when the session starts, so readiness uses `onConfigured` too); settings live in `FrameApp` and survive a retake; upside-down holding is supported; stale green is dropped after a 1.5 s frame gap.
  - None of the items in this block has run on the phone yet.
- A second independent review found 8 issues in those fixes (two were regressions in the size rules); all are fixed. The pod compiles with `-O` even in Debug because the per-pixel silhouette scan is too slow otherwise.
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
  - Shake simulation (`guidance-jitter.test.ts`, helpers `seededRandom` and `shaken` in `test-observations.ts`): 20-second runs at 10 fps with per-joint noise, box noise, slow hand sway, uneven frame timing and dropped detections. It exposed two weaknesses that are now fixed: vertical position was anchored on the nose alone (one noisy joint) and is now anchored on the torso centre with shoulder, nose and box fallbacks (`verticalBasis` in `Measurement`); and the hysteresis band was narrower than a 2 percent hand sway, so `releaseFactor` went from 0.7 to 0.5. These are still synthetic numbers, not measured device jitter.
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
