"""사진 한 장에서 4:5 레퍼런스 창을 잡고, 그 창을 정해진 만큼 옮기거나 키워서 "답을 아는" 카메라 화면을 만든다."""
import cv2
import numpy as np

REF_ASPECT = 0.8      # 4:5 레퍼런스
FRAME_ASPECT = 0.75   # 3:4 카메라 화면
PAD = 1500


def reference_window(img, observation):
    """(몸통 중심 x, y, 창 x, y, 너비, 높이). 사람이 한 명이고 어깨와 골반이 보여야 한다. 아니면 None."""
    h, w = img.shape[:2]
    lm = observation['landmarks']
    need = ['leftShoulder', 'rightShoulder', 'leftHip', 'rightHip']
    if observation['person'] is None or not all(k in lm and lm[k]['confidence'] > 0.5 for k in need):
        return None
    ax = sum(lm[k]['x'] for k in need) / 4 * w
    ay = sum(lm[k]['y'] for k in need) / 4 * h
    rw = min(w, h * REF_ASPECT)
    rh = rw / REF_ASPECT
    rx = min(max(ax - rw / 2, 0), w - rw)
    ry = min(max(ay - rh / 2, 0), h - rh)
    top = observation['person']['y'] * h
    if top < ry:   # 머리가 창 밖이면 창을 위로 올린다.
        ry = max(0, top - 0.03 * rh)
    return ax, ay, rx, ry, rw, rh


def padded(img):
    return cv2.copyMakeBorder(img, PAD, PAD, PAD, PAD, cv2.BORDER_REPLICATE)


def cut(big, x0, y0, w, h, out_w, out_h):
    x0, y0, w, h = int(round(x0)) + PAD, int(round(y0)) + PAD, int(round(w)), int(round(h))
    return cv2.resize(big[y0:y0 + h, x0:x0 + w], (out_w, out_h), interpolation=cv2.INTER_AREA)


def reference_image(big, window):
    _, _, rx, ry, rw, rh = window
    return cut(big, rx, ry, rw, rh, 800, 1000)


def camera_frame(big, window, scale, dx, dy, noise=None):
    """scale: 창이 몇 배 넓어졌나(1.25면 사람이 작게 = 멀다). dx, dy: 사람이 화면에서 밀린 정도(창 크기 대비).
    noise: numpy 난수기를 주면 센서 잡음을 더한다."""
    ax, ay, rx, ry, rw, rh = window
    gw, gh = rw * scale, rh * scale
    gx = ax - (ax - rx) * scale + dx * gw
    gy = ay - (ay - ry) * scale + dy * gh
    fh = gw / FRAME_ASPECT   # 4:5 안내 틀을 품는 3:4 화면: 너비는 같고 위아래로 더 길다.
    fy = gy - (fh - gh) / 2
    frame = cut(big, gx, fy, gw, fh, 480, 640)
    if noise is not None:
        frame = np.clip(frame.astype(np.float32) + noise.normal(0, 4, frame.shape), 0, 255).astype(np.uint8)
    ok, encoded = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
    return cv2.imdecode(encoded, cv2.IMREAD_COLOR)
