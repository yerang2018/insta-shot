import { useEffect, useRef, useState } from 'react';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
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

/**
 * 고른 레퍼런스를 한 장씩 읽어 레시피로 바꿔 둔다. 같은 사진은 한 번만 읽는다.
 * 화면 캡처처럼 위아래에 검은 띠나 흰 띠가 있으면, 눈은 띠를 빼고 읽는다. 그때는 사진도 띠를 잘라 낸 것으로 바꿔서(onTrimmed)
 * 촬영 화면의 목표 틀, 겹쳐보기, 비교 화면이 모두 같은 사진을 보게 한다.
 */
export function useReferenceReadings(references: Photo[], onTrimmed?: (id: string, photo: Photo) => void): Record<string, ReferenceReading> {
  const trimmed = useRef(onTrimmed);
  trimmed.current = onTrimmed;
  const [readings, setReadings] = useState<Record<string, ReferenceReading>>({});
  const started = useRef(new Set<string>());
  const queue = useRef(Promise.resolve());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    for (const { id, uri, focalLength35mm, manual } of references) {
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
          const content = observation.content;
          if (content && !manual && trimmed.current) {
            // 띠를 잘라 낸 사진을 만들어 바꾼다. 바뀐 사진은 띠가 없으니 다시 읽어도 같은 값이 나온다.
            // 사진 고르기 창이 알려 준 크기 대신 파일의 실제 크기로 자른다(0이거나 회전 전 크기일 수 있다).
            const whole = await ImageManipulator.manipulate(uri).renderAsync();
            const crop = { originX: Math.round(content.x * whole.width), originY: Math.round(content.y * whole.height), width: Math.round(content.width * whole.width), height: Math.round(content.height * whole.height) };
            const rendered = await ImageManipulator.manipulate(uri).crop(crop).renderAsync();
            const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.95 });
            trimmed.current(id, { id, uri: saved.uri, width: saved.width, height: saved.height, focalLength35mm, original: { uri, width: whole.width, height: whole.height }, crop: content });
          }
          delete observation.content;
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
