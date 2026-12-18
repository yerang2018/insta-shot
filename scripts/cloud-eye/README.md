# 폰 없이 실제 사진으로 시험하기 (대신 쓰는 눈)

아이폰이나 맥북이 없는 곳(클라우드)에서도 "실제 사람 사진"으로 안내 규칙을 시험하려고 만든 도구다.

## 무엇을 하나

1. 공개 사진을 받는다. (`photos.txt`의 Unsplash 사진)
2. 사진마다 4:5 레퍼런스 1장을 잘라 낸다.
3. 같은 사진을 **정해진 만큼** 다시 잘라 카메라 화면 14장을 만든다. 멀리 2장, 가까이 2장, 왼쪽 2장, 오른쪽 2장, 위 1장, 아래 1장, 거의 같게 4장. 얼마나 옮겼는지 우리가 알고 있으니 정답도 안다.
4. 사진마다 "눈"으로 사람 틀과 관절을 읽어 숫자(json)로 쓴다.
5. `npm run grade`로 채점한다. 파일 이름이 정답이다. (`다름-멀다-1.jpg`이면 앱이 "한 걸음 앞으로"를 내야 한다)

## 꼭 알아야 할 한계

- 여기서 쓰는 눈은 **MediaPipe Pose**다. 아이폰의 Apple Vision이 아니다. 두 눈은 관절을 조금 다르게 찍는다. 여기서 통과한 것은 "규칙이 실제 사람 숫자에서도 말이 된다"는 뜻이지, 아이폰 정확도가 아니다. 아이폰 정확도는 맥북의 `npm run read-photos`와 예랑님의 정답 시험지로 잰다.
- 같은 사진을 다시 자른 것이라 포즈는 그대로다. 포즈 안내는 이 시험지로 채점하지 않는다.
- 정답은 "얼마나 옮겼나"로 정한 것이다. 예랑님 눈으로 본 비슷함과 다를 수 있다.

## 2026-12-19 결과 (사진 22장, 308가지)

| 레퍼런스 종류 | 장수 | 합격·탈락 맞힘 | 안내 문장까지 맞힘 |
| --- | --- | --- | --- |
| 전신 | 98 | 100% | 100% |
| 허리 위 | 154 | 99.4% | 96.8% |
| 무릎 위 | 56 | 98.2% | 89.3% |
| 전체 | 308 | 99.4% (306) | 96.4% (297) |

틀린 곳은 옆모습 사진, 아래에서 올려 찍은 사진, 얼굴이 화면을 거의 채운 사진에 몰려 있다. 이런 사진은 어깨나 골반이 화면 밖으로 나가서 크기를 잴 단서가 줄어든다.

관절을 전부 지우고 사람 틀만 남긴 경우(뒷모습, 긴 코트 흉내): 합격·탈락 96.4%, 안내 91.9%. 같은 사진을 다시 자른 것이라 팔 모양이 같다는 점을 감안해야 한다.

실시간 사람 틀이 머리를 놓쳐 20% 짧게 나온 경우: 관절이 있으면 결과가 거의 그대로다(99.4%, 96.1%).

움직임 시험(사진 3장, 12초씩 초당 10장): 문장이 0.5초 안에 다시 바뀐 적 없음, 멈춘 자리에서 초록불이 꺼진 적 없음.

이 숫자들은 `src/domain/fixtures/`에 들어 있고 `src/domain/real-photo.test.ts`가 `npm test` 때마다 다시 채점한다. 규칙을 고쳤는데 이 시험이 떨어지면 실제 사진에서 나빠졌다는 뜻이다.

## 다시 만드는 법

리눅스 기준. 파이썬 3.10 이상.

```bash
cd scripts/cloud-eye
python3 -m venv venv
venv/bin/pip install -r requirements.txt
sudo apt-get install -y libegl1 libgles2 libgl1        # 화면 없는 서버에서 필요
curl -L -o pose_landmarker_heavy.task \
  https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task

venv/bin/python fetch_photos.py work/photos               # 공개 사진 받기
venv/bin/python make_sheet.py work/photos work/sheet      # 시험지 만들기 (사진마다 15장)
venv/bin/python make_sequences.py work/photos work/moves u31 u17   # 움직임 시험 만들기
cd ../.. && npm run grade -- scripts/cloud-eye/work/sheet           # 채점

# 숫자만 뽑아 자동 시험에 넣기
scripts/cloud-eye/venv/bin/python scripts/cloud-eye/export_fixtures.py \
  scripts/cloud-eye/work/sheet scripts/cloud-eye/work/moves src/domain/fixtures
```

`work/`, `venv/`, 모델 파일은 저장소에 올라가지 않는다(.gitignore). 사진도 올리지 않는다.

## 사진 출처

- `photos.txt`: Unsplash 사진 30장의 번호. 그중 사람이 한 명이고 몸통이 보이는 사진만 시험지에 쓰였다.
- 처음 만들 때는 위키미디어 공용에서 검색으로 받은 사진 3장(p01, p02, p05)도 썼다. 주소를 남기지 못해서 다시 받을 수는 없고, 읽은 숫자만 fixtures에 남아 있다.
- 저장소에 있는 것은 관절 좌표와 사람 틀 숫자뿐이다. 예랑님의 정답 시험지(`시험지/`)와는 별개이고, 그쪽은 숫자도 올리지 않는다.
