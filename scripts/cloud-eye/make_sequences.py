"""카메라를 12초 동안 움직인 것처럼 사진을 초당 10장으로 다시 자르고, 한 장씩 다시 읽는다.
python make_sequences.py <사진 폴더> <만들 폴더> <사진 이름> [<사진 이름> ...]

진짜 눈에서 나오는 떨림으로 안내 문장이 깜빡이는지 보기 위한 것이다."""
import json
import math
import os
import sys

import cv2
import numpy as np

from eye import detect
from framing import camera_frame, padded, reference_image, reference_window


def lerp(a, b, u):
    return a + (b - a) * u


def path(t):
    """0~4초 멀리 왼쪽에서 다가옴, 4~8초 정답 자리에서 멈춤, 8~10초 옆으로 벗어남, 10~12초 멈춤. 손떨림을 조금 더한다."""
    sway_x = 0.006 * math.sin(t * 2.1) + 0.003 * math.sin(t * 5.3)
    sway_y = 0.006 * math.cos(t * 1.7)
    if t < 4:
        u = t / 4
        scale, dx, dy = lerp(1.4, 1.0, u), lerp(0.15, 0, u), lerp(0.05, 0, u)
    elif t < 8:
        scale, dx, dy = 1.0, 0, 0
    elif t < 10:
        scale, dx, dy = 1.0, lerp(0, -0.10, (t - 8) / 2), 0
    else:
        scale, dx, dy = 1.0, -0.10, 0
    return scale, dx + sway_x, dy + sway_y


def main(photos, out, names):
    os.makedirs(out, exist_ok=True)
    for name in names:
        img = cv2.imread(os.path.join(photos, name + '.jpg'))
        observation, _ = detect(img)
        window = reference_window(img, observation)
        if window is None:
            print(name, 'skipped')
            continue
        big = padded(img)
        reference_observation, _ = detect(reference_image(big, window))
        noise = np.random.default_rng(7)
        frames = []
        for n in range(120):
            t = n / 10
            scale, dx, dy = path(t)
            frame = camera_frame(big, window, scale, dx, dy, noise)
            live, _ = detect(frame)
            frames.append({'t': round(t * 1000), 'truth': {'scale': 1 / scale, 'dx': -dx, 'dy': -dy}, 'observation': live})
        json.dump({'reference': reference_observation, 'frames': frames}, open(os.path.join(out, name + '.json'), 'w'), ensure_ascii=False)
        print(name, 'frames', len(frames), flush=True)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
