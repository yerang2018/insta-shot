"""답을 아는 시험지를 만든다.  python make_sheet.py <사진 폴더> <만들 폴더>

사진마다 레퍼런스 1장과 다시 자른 사진 14장을 만들고, 각 사진 옆에 Observation json을 쓴다.
만든 폴더는 `npm run grade -- <만들 폴더>`로 채점할 수 있다."""
import glob
import json
import os
import shutil
import sys

import cv2

from eye import detect
from framing import camera_frame, padded, reference_image, reference_window

# (파일 이름, 창 배율, 가로 밀림, 세로 밀림). 이름이 곧 정답이다.
VARIANTS = [
    ('비슷-1', 1.00, 0.015, -0.010), ('비슷-2', 1.04, -0.020, 0.015), ('비슷-3', 0.97, 0.000, 0.020), ('비슷-4', 1.00, 0.0, 0.0),
    ('다름-멀다-1', 1.25, 0, 0), ('다름-멀다-2', 1.50, 0, 0),
    ('다름-가깝다-1', 0.80, 0, 0), ('다름-가깝다-2', 0.67, 0, 0),
    ('다름-왼쪽-1', 1.0, 0.12, 0), ('다름-왼쪽-2', 1.0, 0.20, 0),
    ('다름-오른쪽-1', 1.0, -0.12, 0), ('다름-오른쪽-2', 1.0, -0.20, 0),
    ('다름-위-1', 1.0, 0, 0.12), ('다름-아래-1', 1.0, 0, -0.12),
]


def main(photos, out):
    shutil.rmtree(out, ignore_errors=True)
    made = 0
    for path in sorted(glob.glob(os.path.join(photos, '*.jpg'))):
        img = cv2.imread(path)
        if img is None:
            continue
        observation, count = detect(img)
        window = reference_window(img, observation) if count == 1 else None
        if window is None:
            continue   # 사람이 없거나 여러 명이거나 몸통이 안 보이는 사진은 쓰지 않는다.
        big = padded(img)
        reference = reference_image(big, window)
        reference_observation, _ = detect(reference)
        if reference_observation['person'] is None:
            continue
        name = os.path.splitext(os.path.basename(path))[0]
        folder = os.path.join(out, name)
        os.makedirs(folder, exist_ok=True)
        cv2.imwrite(os.path.join(folder, '레퍼런스.jpg'), reference)
        json.dump(reference_observation, open(os.path.join(folder, '레퍼런스.json'), 'w'), ensure_ascii=False)
        for label, scale, dx, dy in VARIANTS:
            frame = camera_frame(big, window, scale, dx, dy)
            live, _ = detect(frame)
            cv2.imwrite(os.path.join(folder, label + '.jpg'), frame)
            json.dump(live, open(os.path.join(folder, label + '.json'), 'w'), ensure_ascii=False)
        made += 1
        print(name, 'ok', flush=True)
    print('cases', made)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
