import type { CompositionTable } from './compositions.ts';

/**
 * 추천 구도 표. 손으로 고치지 않는다. scripts/learn-compositions.ts가 예랑님이 고른 인플루언서 사진 34장을 잰 값에서 만들었다.
 * 여러 장의 가운데 값만 있고, 사진이나 계정 이름은 없다.
 */
export const COMPOSITION_TABLE: CompositionTable = {
  "photos": 34,
  "framings": {
    "full": {
      "count": 11,
      "torso": [
        0.156,
        0.2,
        0.234
      ],
      "noseY": [
        0.334,
        0.363,
        0.4
      ],
      "above": 0.315,
      "below": 3.049,
      "halfWidth": 0.705,
      "joints": {
        "shoulder": [
          0.275,
          0.393
        ],
        "hip": [
          0.17,
          1.384
        ],
        "knee": [
          0.144,
          2.186
        ],
        "ankle": [
          0.1,
          2.905
        ]
      }
    },
    "cut": {
      "count": 10,
      "torso": [
        0.256,
        0.283,
        0.323
      ],
      "noseY": [
        0.395,
        0.409,
        0.417
      ],
      "above": 0.364,
      "below": null,
      "halfWidth": 0.611,
      "joints": {
        "shoulder": [
          0.296,
          0.387
        ],
        "hip": [
          0.176,
          1.385
        ]
      }
    },
    "sitting": {
      "count": 12,
      "torso": [
        0.195,
        0.24,
        0.293
      ],
      "noseY": [
        0.345,
        0.407,
        0.432
      ],
      "above": 0.383,
      "below": null,
      "halfWidth": 0.888,
      "joints": {
        "shoulder": [
          0.288,
          0.369
        ],
        "hip": [
          0.178,
          1.401
        ]
      }
    }
  },
  "sideShift": [
    0.14,
    0.155,
    0.191
  ],
  "centerX": 0.506
};
