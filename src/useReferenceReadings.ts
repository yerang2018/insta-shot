import { useEffect, useRef, useState } from 'react';
import type { Observation } from './domain/observation';
import { buildRecipe, type Recipe, type RecipeFailure } from './domain/recipe';
import type { Photo } from './domain/session';
import { getPoseDetector, readPhoto } from './services/pose';

export type ReferenceReading =
  | { status: 'reading' }
  | { status: 'ready'; observation: Observation; recipe: Recipe }
  | { status: 'unusable'; observation: Observation; reason: RecipeFailure }
  | { status: 'failed' }
  /** 아이폰이 아니라서 사진을 읽을 수 없다. */
  | { status: 'unsupported' };

/** 고른 레퍼런스를 한 장씩 읽어 레시피로 바꿔 둔다. 같은 사진은 한 번만 읽는다. */
export function useReferenceReadings(references: Photo[]): Record<string, ReferenceReading> {
  const [readings, setReadings] = useState<Record<string, ReferenceReading>>({});
  const started = useRef(new Set<string>());
  const queue = useRef(Promise.resolve());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    for (const { uri, focalLength35mm } of references) {
      if (started.current.has(uri)) continue;
      started.current.add(uri);
      const finish = (reading: ReferenceReading) => {
        if (mounted.current) setReadings((old) => ({ ...old, [uri]: reading }));
      };
      if (!getPoseDetector()) { finish({ status: 'unsupported' }); continue; }
      finish({ status: 'reading' });
      queue.current = queue.current.then(async () => {
        try {
          const observation = await readPhoto(uri);
          const result = buildRecipe(observation, { focalLength35mm });
          finish(result.ok
            ? { status: 'ready', observation, recipe: result.recipe }
            : { status: 'unusable', observation, reason: result.reason });
        } catch {
          finish({ status: 'failed' });
        }
      });
    }
  }, [references]);

  return readings;
}
