# Insta Shot

레퍼런스 사진 한 장을 숫자로 바꿔 두고, 폰이 직접 재서, 찍는 사람에게 한 번에 한 가지씩 알려 주는 아이폰 카메라 앱입니다. (Expo SDK 58, VisionCamera, Apple Vision)

- **방향, 규칙, 만드는 순서**: [DESIGN.md](DESIGN.md) — 작업 전에 먼저 읽습니다.
- **언제 무엇을 왜 바꿨고 무엇을 확인했는지**: [HANDOFF.md](HANDOFF.md)
- **AI 작업 규칙**: [AGENTS.md](AGENTS.md)

쓰는 사람은 포토스팟이나 카페에서 서로 사진을 찍어 주는 20대입니다. 촬영 중에는 서버 AI를 쓰지 않고, 사진은 폰 밖으로 나가지 않습니다.

## 실행하고 검사하기

```sh
npm ci
npm run typecheck
npm test
```

- 카메라와 사람 인식은 Expo Go에서 돌아가지 않습니다. 맥북에서 빌드해 아이폰에 설치해야 합니다. 한글이 들어간 폴더 경로에서는 CocoaPods가 실패하므로 영문 경로에 복사해 빌드합니다. 자세한 내용은 HANDOFF.md에 있습니다.
- 시험 사진 읽기 `npm run read-photos`, 채점 `npm run grade` (사용법은 DESIGN.md 11번).
- 폰 없이 하는 시험: [scripts/cloud-eye](scripts/cloud-eye/README.md), 맥북 화면을 비추는 시험: [scripts/screen-test](scripts/screen-test/README.md)
- 예전 Gemini 서버 코드는 꺼 둔 채로 남아 있습니다: [server/README.md](server/README.md)
