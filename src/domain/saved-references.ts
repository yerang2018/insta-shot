import type { NormalizedBox } from './pose-comparison.ts';
import { MAX_REFERENCES, type Photo } from './session.ts';

/**
 * 고른 레퍼런스를 폰에 적어 두는 형식. 앱이 꺼졌다 켜져도 다시 고르지 않게 한다.
 * 앱을 새로 깔면 앱 폴더의 주소가 바뀐다. 그래서 전체 주소가 아니라 파일 이름만 적는다.
 */
export const SAVED_REFERENCES_VERSION = 1;

type SavedFile = { file: string; width: number; height: number };
type SavedPhoto = SavedFile & {
  id: string; focalLength35mm: number | null; original: SavedFile | null; crop: NormalizedBox | null; manual: boolean;
};
export type SavedReferences = { version: typeof SAVED_REFERENCES_VERSION; activeId: string | null; photos: SavedPhoto[] };

/** 주소의 마지막 이름. 사진 고르기 창과 자르기 도구가 사진마다 다른 이름을 붙여 주므로 그대로 쓴다. */
export function fileNameOf(uri: string): string {
  const name = uri.split(/[?#]/)[0]!.split('/').pop() ?? '';
  try { return decodeURIComponent(name); } catch { return name; }
}

/** 저장할 내용과, 복사해 둬야 하는 파일의 주소들. */
export function packReferences(photos: readonly Photo[], activeId: string | null): { saved: SavedReferences; files: string[] } {
  const files = new Set<string>();
  const pack = ({ uri, width, height }: { uri: string; width: number; height: number }): SavedFile => {
    files.add(uri);
    return { file: fileNameOf(uri), width, height };
  };
  return {
    saved: {
      version: SAVED_REFERENCES_VERSION,
      activeId,
      photos: photos.map((photo) => ({
        ...pack(photo), id: photo.id, focalLength35mm: photo.focalLength35mm ?? null,
        original: photo.original ? pack(photo.original) : null, crop: photo.crop ?? null, manual: photo.manual === true,
      })),
    },
    files: [...files],
  };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value != null;
const isSize = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/**
 * 적어 둔 내용을 다시 사진 목록으로 바꾼다. locate는 파일 이름을 지금 주소로 바꿔 주고, 파일이 없으면 null을 준다.
 * 내용이 깨졌거나 파일이 없는 사진은 조용히 뺀다. 앱이 열리지 않는 것보다 다시 고르는 편이 낫다.
 */
export function unpackReferences(value: unknown, locate: (file: string) => string | null): { photos: Photo[]; activeId: string | null } {
  if (!isObject(value) || value.version !== SAVED_REFERENCES_VERSION || !Array.isArray(value.photos)) return { photos: [], activeId: null };
  const place = (item: unknown) => {
    if (!isObject(item) || typeof item.file !== 'string' || !item.file || item.file.includes('/') || !isSize(item.width) || !isSize(item.height)) return null;
    const uri = locate(item.file);
    return uri == null ? null : { uri, width: item.width, height: item.height };
  };
  const photos: Photo[] = [];
  for (const item of value.photos.slice(0, MAX_REFERENCES) as unknown[]) {
    const file = place(item);
    if (!file || !isObject(item) || typeof item.id !== 'string' || !item.id || file.width === 0 || file.height === 0) continue;
    const photo: Photo = { id: item.id, ...file, focalLength35mm: typeof item.focalLength35mm === 'number' ? item.focalLength35mm : null };
    const original = place(item.original);
    const crop = item.crop;
    if (original && isObject(crop) && [crop.x, crop.y, crop.width, crop.height].every((number) => typeof number === 'number' && number >= 0 && number <= 1)) {
      photo.original = original;
      photo.crop = { x: crop.x as number, y: crop.y as number, width: crop.width as number, height: crop.height as number };
    }
    if (item.manual === true) photo.manual = true;
    photos.push(photo);
  }
  const activeId = typeof value.activeId === 'string' && photos.some((photo) => photo.id === value.activeId) ? value.activeId : null;
  return { photos, activeId };
}
