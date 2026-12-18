"""클라우드에서 대신 쓰는 "눈". 아이폰의 Apple Vision 대신 MediaPipe Pose로 사람 틀과 관절을 읽어
앱의 Observation 형식(src/domain/observation.ts)으로 돌려준다. 아이폰의 눈과 같은 눈이 아니다."""
import os

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

JOINTS = {'nose': 0, 'leftShoulder': 11, 'rightShoulder': 12, 'leftElbow': 13, 'rightElbow': 14, 'leftWrist': 15,
          'rightWrist': 16, 'leftHip': 23, 'rightHip': 24, 'leftKnee': 25, 'rightKnee': 26, 'leftAnkle': 27, 'rightAnkle': 28}

MODEL = os.environ.get('POSE_MODEL', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pose_landmarker_heavy.task'))

_landmarker = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(
    base_options=mp_python.BaseOptions(model_asset_path=MODEL),
    running_mode=vision.RunningMode.IMAGE, num_poses=3, output_segmentation_masks=True,
    min_pose_detection_confidence=0.5, min_pose_presence_confidence=0.5))


def detect(img_bgr):
    """(Observation, 찾은 사람 수)를 돌려준다. 여러 명이면 가장 크게 나온 사람을 고른다."""
    h, w = img_bgr.shape[:2]
    image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)))
    result = _landmarker.detect(image)
    count = len(result.pose_landmarks or [])
    if count == 0:
        return {'frameAspect': w / h, 'person': None, 'landmarks': {}}, 0
    index = max(range(count), key=lambda i: max(p.y for p in result.pose_landmarks[i]) - min(p.y for p in result.pose_landmarks[i]))
    lm = result.pose_landmarks[index]
    landmarks = {}
    for name, i in JOINTS.items():
        p = lm[i]
        # Apple Vision은 사진 밖 관절을 주지 않는다. 여기서도 똑같이 버린다.
        if 0 <= p.x <= 1 and 0 <= p.y <= 1:
            landmarks[name] = {'x': float(p.x), 'y': float(p.y), 'confidence': float(p.visibility)}
    person = None
    masks = result.segmentation_masks or []
    if index < len(masks):
        mask = np.squeeze(masks[index].numpy_view())
        ys, xs = np.where(mask > 0.5)
        if len(xs) > 50:
            mh, mw = mask.shape[:2]
            person = {'x': float(xs.min() / mw), 'y': float(ys.min() / mh),
                      'width': float((xs.max() - xs.min() + 1) / mw), 'height': float((ys.max() - ys.min() + 1) / mh)}
    if person is None:
        xs = [p.x for p in lm]
        ys = [p.y for p in lm]
        x0, x1, y0, y1 = max(0, min(xs)), min(1, max(xs)), max(0, min(ys)), min(1, max(ys))
        person = {'x': x0, 'y': y0, 'width': x1 - x0, 'height': y1 - y0}
    return {'frameAspect': w / h, 'person': person, 'landmarks': landmarks}, count
