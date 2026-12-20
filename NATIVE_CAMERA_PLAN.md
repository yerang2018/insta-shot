# On-device camera analysis — in progress

## Product direction

- Target user: someone taking photos of his girlfriend who is not confident about framing or posing.
- Value: make it easier to follow simple on-screen guidance and get a photo she likes, without needing photography skills.
- Keep capture user-triggered. Automatic shutter is not part of the product.
- Keep the existing Expo project; do not scaffold a replacement app.

## Verified progress

- Added VisionCamera 5.2.4, its Worklets integration, and Nitro dependencies.
- User confirmed VisionCamera frame delivery on a physical iPhone. The actual frame dimensions and pixel format were not recorded.
- Added an iOS-only Nitro frame plugin that uses Apple's on-device Vision framework to find 13 body joints. It processes no more than 10 frames per second, returns confidence with each joint, and does not upload or save frames.
- Added a development-only pose test screen with a yellow human rectangle and green joint dots. A second Vision request detects upper-body rectangles so the screen can distinguish “person seen, pose missing” from “no person”; the main capture flow still uses Expo Camera.
- Added a standalone TypeScript pose comparator. It normalizes joints inside each detected body box, calculates a confidence-weighted similarity score, and selects one framing/pose action; low-confidence or missing inputs do not produce coaching. Synthetic-coordinate tests cover the comparator without requiring a person or camera.
- When a pose is detected, the iOS plugin derives body bounds from visible joints for comparison; when pose detection fails, it still returns the upper-body detection box for diagnostics.
- `npx expo prebuild --platform ios --no-install` succeeded.
- `npx expo run:ios --device 'iPhone 13' --no-bundler` built and opened the app in the iPhone 13 simulator. This verifies native linking and compilation, not live pose inference.
- The diagnostic build has been installed on the connected physical iPhone 13. An earlier upper-body-only check did not show pose landmarks; it did not distinguish person-box detection. The updated diagnostic has not yet been checked on a person.
- Android pose detection is not implemented.
- `npm run typecheck` passed; `npm test` passed (25 tests); `npx expo run:ios --device 'iPhone 13' --no-bundler` built and launched on the iPhone 13 simulator, with one Expo module visibility warning. No person was available for a live inference check.

## Implementation sequence

1. When a person is available, open **포즈 감지 테스트** on the installed iPhone. Check whether the yellow person box appears for an upper-body view; then check green joint alignment and confidence. Record latency; this cannot be verified in the simulator.
2. Check Android native compatibility and implement its pose backend. The current Apple Vision module intentionally supports iOS only; do not assume Android results will match.
3. Analyze each selected reference locally once and store only required pose coordinates and confidence. Preserve selection of 1–10 references.
4. Connect the tested pose comparator to locally analyzed references and live pose data, then draw a translucent silhouette plus a few stable movement hints. The comparator itself is implemented but not connected to references or the camera UI. Do not show directional advice when confidence is low.
5. Add observable camera-level and brightness guidance. A phone's tilt sensors do not reveal its absolute height; a single image does not reliably reveal absolute subject distance.
6. Keep manual capture, review, and album save. Test these alongside the new live preview to avoid regressions.
7. Measure latency, heat, battery use, and incorrect guidance on real phones. Report measured results, not targets, as performance claims.
8. Add reference-free style presets only as clearly labeled fixed guides. Any learned style model requires appropriately licensed training data; do not describe presets as AI.

## Sources consulted

- https://visioncamera.margelo.com/docs/frame-output
- https://visioncamera.margelo.com/docs/native-frame-processor-plugins
- https://visioncamera.margelo.com/docs
- https://docs.expo.dev/versions/latest/sdk/camera/
- https://developer.apple.com/documentation/vision/vndetecthumanbodyposerequest

## Data boundary

Keep real-time frames and pose inference on device. Do not upload identifiable people in tests without explicit consent. Existing Gemini features remain separate and may send user-selected photos/frames only after the app's consent flow; uploading to a model is not on-device processing. Do not enable paid services without explicit authorization.
