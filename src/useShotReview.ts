import { useEffect, useState } from 'react';
import type { GuidanceConfig } from './domain/guidance';
import { reviewTextFor, type ReviewText } from './domain/phrases';
import type { Recipe } from './domain/recipe';
import type { Photo } from './domain/session';
import { reviewShot, withTilt, wholeFrame } from './domain/shot-review';
import type { Observation } from './domain/observation';
import { getPoseDetector, readPhoto } from './services/pose';

/**
 * 찍은 사진을 읽어 레퍼런스와 무엇이 달랐는지 돌려준다. 비교 화면을 열었을 때만 읽는다(촬영 중에는 실시간 안내에 방해가 된다).
 * 읽는 중이면 'reading', 읽을 수 없으면 null(그때는 사진 두 장만 보여 준다).
 */
export function useShotReview(shot: Photo | null, recipe: Recipe | null, config: GuidanceConfig): ReviewText | 'reading' | null {
  const uri = shot?.uri ?? null;
  const [read, setRead] = useState<{ uri: string; observation: Observation | null } | null>(null);
  useEffect(() => {
    if (!uri || read?.uri === uri || !getPoseDetector()) return;
    let alive = true;
    readPhoto(uri).then(
      (observation) => { if (alive) setRead({ uri, observation: wholeFrame(observation) }); },
      (cause: unknown) => { console.warn('could not read the shot', cause); if (alive) setRead({ uri, observation: null }); },
    );
    return () => { alive = false; };
  }, [uri, read?.uri]);

  if (!uri || !recipe || !getPoseDetector()) return null;
  if (read?.uri !== uri) return 'reading';
  return read.observation ? reviewTextFor(reviewShot(recipe, withTilt(read.observation, shot?.tilt), config), 2, recipe.source === 'curated') : null;
}
