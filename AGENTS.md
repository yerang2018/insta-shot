# Project instructions

DESIGN.md is the Korean product blueprint agreed with 예랑님 on 2026-12-19. It is the source of truth for direction, scope, build order and working rules. If any other text conflicts with it, DESIGN.md wins. If the direction changes, update DESIGN.md before the code. HANDOFF.md is the dated log of what was done, why, and what was really tested.

## Working with 예랑님
- Address the user as 예랑님, in polite and simple Korean. 예랑님 does not code: give short steps, one at a time.
- Ask before large changes. Interview 예랑님 when a request is unclear.

## Product rules
- One reference photo, measured on the device, compared by rules, one short instruction at a time. No server AI while shooting. The old Gemini code stays switched off (`CLOUD_ANALYSIS_ENABLED = false`).
- The shutter is always pressed by a person. No automatic capture.
- Never present static guides or sample output as AI.

## Working rules
- The project is solo. Work on `yerang/work`. Merge into `main` only after 예랑님 has checked the result. No force-push.
- Run `npm run typecheck` and `npm test` after code changes. Use SDK-compatible Expo packages.
- Camera, save and gesture behaviour needs a real iPhone. Say what was actually tested and record it in HANDOFF.md.
- Commit in small steps, say what changed and why, and push when finished.
- Never commit photos, answer sheets or secrets. Keep model API keys on the backend. Local addresses and personal notes belong in the ignored `local-notes/`.
