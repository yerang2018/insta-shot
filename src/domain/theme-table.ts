import type { Theme } from './themes.ts';

/**
 * 테마 표. 손으로 고치지 않는다. scripts/learn-themes.ts가 예랑님이 테마별로 고른 사진 23장을 잰 값에서 만들었다.
 * 대표 구도마다 여러 장의 가운데 값과, 제안 포즈로 쓸 한 장의 관절 자리(코 기준 비율)만 있다. 사진이나 계정 이름은 없다.
 */
export const THEMES: Theme[] = [
  {
    "id": "street",
    "photos": 9,
    "cards": [
      {
        "id": "street-1",
        "framing": "full",
        "side": "center",
        "count": 5,
        "torso": [
          0.176,
          0.2,
          0.225
        ],
        "noseY": [
          0.331,
          0.377,
          0.417
        ],
        "centerX": 0.506,
        "above": 0.288,
        "below": 3.198,
        "halfWidth": 0.626,
        "maxPitchDown": 11,
        "figure": {
          "nose": [
            0.05,
            0
          ],
          "leftShoulder": [
            0.28,
            0.42
          ],
          "rightShoulder": [
            -0.27,
            0.4
          ],
          "leftElbow": [
            0.73,
            0.44
          ],
          "rightElbow": [
            -0.36,
            0.93
          ],
          "leftWrist": [
            0.59,
            -0.01
          ],
          "rightWrist": [
            -0.43,
            1.44
          ],
          "leftHip": [
            0.16,
            1.4
          ],
          "rightHip": [
            -0.18,
            1.41
          ],
          "leftKnee": [
            0.15,
            2.2
          ],
          "rightKnee": [
            -0.14,
            2.29
          ],
          "leftAnkle": [
            0.01,
            3.01
          ],
          "rightAnkle": [
            -0.13,
            3.01
          ]
        },
        "light": -0.217
      },
      {
        "id": "street-2",
        "framing": "cut",
        "side": "right",
        "count": 1,
        "torso": [
          0.16,
          0.182,
          0.204
        ],
        "noseY": [
          0.467,
          0.507,
          0.547
        ],
        "centerX": 0.611,
        "above": 0.319,
        "below": null,
        "halfWidth": 0.682,
        "maxPitchDown": 11,
        "figure": {
          "nose": [
            0.08,
            0
          ],
          "leftShoulder": [
            0.34,
            0.4
          ],
          "rightShoulder": [
            -0.31,
            0.39
          ],
          "leftElbow": [
            0.47,
            0.89
          ],
          "rightElbow": [
            -0.46,
            1
          ],
          "leftWrist": [
            0.62,
            0.78
          ],
          "rightWrist": [
            -0.17,
            0.19
          ],
          "leftHip": [
            0.17,
            1.41
          ],
          "rightHip": [
            -0.2,
            1.36
          ],
          "leftKnee": [
            0.13,
            2.24
          ],
          "rightKnee": [
            -0.16,
            2.22
          ]
        },
        "light": -0.105
      },
      {
        "id": "street-3",
        "framing": "cut",
        "side": "left",
        "count": 1,
        "torso": [
          0.29,
          0.329,
          0.369
        ],
        "noseY": [
          0.347,
          0.387,
          0.427
        ],
        "centerX": 0.361,
        "above": 0.286,
        "below": null,
        "halfWidth": 0.449,
        "maxPitchDown": 11,
        "figure": {
          "nose": [
            0.16,
            0
          ],
          "leftShoulder": [
            0.32,
            0.43
          ],
          "rightShoulder": [
            -0.33,
            0.47
          ],
          "leftElbow": [
            0.34,
            1.05
          ],
          "rightElbow": [
            -0.39,
            1.03
          ],
          "leftWrist": [
            0.18,
            1.51
          ],
          "rightWrist": [
            -0.2,
            1.47
          ],
          "leftHip": [
            0.19,
            1.42
          ],
          "rightHip": [
            -0.18,
            1.45
          ]
        },
        "light": -0.262
      },
      {
        "id": "street-4",
        "framing": "cut",
        "side": "center",
        "count": 1,
        "torso": [
          0.319,
          0.363,
          0.406
        ],
        "noseY": [
          0.364,
          0.404,
          0.444
        ],
        "centerX": 0.458,
        "above": 0.331,
        "below": null,
        "halfWidth": 0.563,
        "maxPitchDown": 11,
        "figure": {
          "nose": [
            -0.05,
            0
          ],
          "leftShoulder": [
            0.29,
            0.27
          ],
          "rightShoulder": [
            -0.29,
            0.39
          ],
          "leftElbow": [
            0.63,
            0.6
          ],
          "rightElbow": [
            -0.32,
            0.96
          ],
          "leftWrist": [
            0.5,
            0.21
          ]
        },
        "light": 0.15
      },
      {
        "id": "street-5",
        "framing": "sitting",
        "side": "left",
        "count": 1,
        "torso": [
          0.272,
          0.309,
          0.346
        ],
        "noseY": [
          0.417,
          0.457,
          0.497
        ],
        "centerX": 0.265,
        "above": 0.399,
        "below": null,
        "halfWidth": 1.093,
        "maxPitchDown": 20,
        "figure": {
          "nose": [
            0.29,
            0
          ],
          "leftShoulder": [
            0.3,
            0.25
          ],
          "rightShoulder": [
            -0.3,
            0.34
          ],
          "leftElbow": [
            0.41,
            0.76
          ],
          "rightElbow": [
            -0.28,
            1
          ],
          "rightWrist": [
            0.51,
            1.25
          ],
          "leftKnee": [
            0.63,
            0.7
          ],
          "rightKnee": [
            0.59,
            0.73
          ]
        },
        "light": -0.212
      }
    ]
  },
  {
    "id": "stairs",
    "photos": 14,
    "cards": [
      {
        "id": "stairs-1",
        "framing": "cut",
        "side": "center",
        "count": 6,
        "torso": [
          0.249,
          0.283,
          0.317
        ],
        "noseY": [
          0.369,
          0.409,
          0.448
        ],
        "centerX": 0.505,
        "above": 0.392,
        "below": null,
        "halfWidth": 0.608,
        "maxPitchDown": 11,
        "figure": {
          "nose": [
            -0.05,
            0
          ],
          "leftShoulder": [
            0.32,
            0.32
          ],
          "rightShoulder": [
            -0.27,
            0.29
          ],
          "leftElbow": [
            0.35,
            1
          ],
          "rightElbow": [
            -0.35,
            0.72
          ],
          "rightWrist": [
            -0.38,
            0.95
          ],
          "leftHip": [
            0.13,
            1.32
          ],
          "rightHip": [
            -0.18,
            1.27
          ]
        },
        "light": -0.115
      },
      {
        "id": "stairs-2",
        "framing": "full",
        "side": "center",
        "count": 4,
        "torso": [
          0.154,
          0.178,
          0.213
        ],
        "noseY": [
          0.327,
          0.367,
          0.409
        ],
        "centerX": 0.488,
        "above": 0.353,
        "below": 2.991,
        "halfWidth": 0.758,
        "maxPitchDown": 11,
        "figure": {
          "nose": [
            -0.01,
            0
          ],
          "leftShoulder": [
            0.3,
            0.41
          ],
          "rightShoulder": [
            -0.29,
            0.37
          ],
          "leftElbow": [
            0.4,
            0.95
          ],
          "rightElbow": [
            -0.46,
            0.82
          ],
          "leftWrist": [
            0.53,
            1.17
          ],
          "rightWrist": [
            -0.53,
            1.13
          ],
          "leftHip": [
            0.16,
            1.41
          ],
          "rightHip": [
            -0.17,
            1.36
          ],
          "leftKnee": [
            0.01,
            2.25
          ],
          "rightKnee": [
            -0.26,
            2.18
          ],
          "leftAnkle": [
            -0.26,
            3.03
          ],
          "rightAnkle": [
            -0.15,
            2.77
          ]
        },
        "light": 0.006
      },
      {
        "id": "stairs-3",
        "framing": "full",
        "side": "left",
        "count": 1,
        "torso": [
          0.137,
          0.156,
          0.174
        ],
        "noseY": [
          0.323,
          0.363,
          0.403
        ],
        "centerX": 0.36,
        "above": 0.321,
        "below": 2.986,
        "halfWidth": 0.526,
        "maxPitchDown": 11,
        "figure": {
          "nose": [
            0.11,
            0
          ],
          "leftShoulder": [
            0.29,
            0.39
          ],
          "rightShoulder": [
            -0.26,
            0.33
          ],
          "leftElbow": [
            0.3,
            0.75
          ],
          "rightElbow": [
            -0.43,
            0.88
          ],
          "leftWrist": [
            0.17,
            0.46
          ],
          "rightWrist": [
            -0.52,
            1.29
          ],
          "leftHip": [
            0.14,
            1.34
          ],
          "rightHip": [
            -0.18,
            1.36
          ],
          "leftKnee": [
            0.12,
            2.04
          ],
          "rightKnee": [
            -0.18,
            2.02
          ],
          "leftAnkle": [
            0.1,
            2.7
          ],
          "rightAnkle": [
            -0.1,
            2.73
          ]
        },
        "light": -0.169
      },
      {
        "id": "stairs-4",
        "framing": "full",
        "side": "right",
        "count": 1,
        "torso": [
          0.224,
          0.254,
          0.285
        ],
        "noseY": [
          0.244,
          0.284,
          0.324
        ],
        "centerX": 0.694,
        "above": 0.299,
        "below": 2.817,
        "halfWidth": 0.438,
        "maxPitchDown": 11,
        "figure": {
          "nose": [
            0.2,
            0
          ],
          "leftShoulder": [
            0.04,
            0.28
          ],
          "rightShoulder": [
            -0.13,
            0.38
          ],
          "rightElbow": [
            -0.22,
            0.92
          ],
          "leftWrist": [
            0.33,
            0.74
          ],
          "rightWrist": [
            0.18,
            0.95
          ],
          "leftHip": [
            0.1,
            1.31
          ],
          "rightHip": [
            -0.01,
            1.34
          ],
          "leftKnee": [
            0.13,
            2.05
          ],
          "rightKnee": [
            0.13,
            2.1
          ],
          "leftAnkle": [
            -0.37,
            2.57
          ]
        },
        "light": -0.215
      },
      {
        "id": "stairs-5",
        "framing": "sitting",
        "side": "right",
        "count": 1,
        "torso": [
          0.261,
          0.296,
          0.332
        ],
        "noseY": [
          0.308,
          0.348,
          0.388
        ],
        "centerX": 0.684,
        "above": 0.611,
        "below": null,
        "halfWidth": 1.123,
        "maxPitchDown": 20,
        "figure": {
          "nose": [
            -0.14,
            0
          ],
          "leftShoulder": [
            0.22,
            0.35
          ],
          "rightShoulder": [
            0.13,
            0.19
          ],
          "leftElbow": [
            -0.01,
            1
          ],
          "rightElbow": [
            -0.14,
            0.65
          ],
          "leftWrist": [
            -0.48,
            1
          ],
          "rightWrist": [
            -0.44,
            0.79
          ],
          "leftHip": [
            -0.17,
            1.28
          ],
          "leftKnee": [
            -1.27,
            1.24
          ],
          "rightKnee": [
            -1.28,
            1.2
          ],
          "rightAnkle": [
            -1.66,
            2.09
          ]
        },
        "light": -0.051
      }
    ]
  }
];
