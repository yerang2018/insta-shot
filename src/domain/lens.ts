/** 배율 버튼 하나. label은 화면 글자(".5", "1"), zoom은 카메라에 넘기는 값. */
export type LensPreset = { label: string; zoom: number };

/**
 * 그 폰에 실제로 있는 렌즈만 배율 버튼으로 만든다. 렌즈가 하나면 빈 목록.
 * 초광각이 있는 폰은 카메라 값 1이 화면의 0.5배라서, 첫 번째 렌즈 교체 값이 화면의 1배다.
 */
export function lensPresets(hasUltraWide: boolean, minZoom: number, switchFactors: readonly number[]): LensPreset[] {
  if (switchFactors.length === 0) return [];
  const oneX = hasUltraWide ? switchFactors[0]! : minZoom;
  const zooms = [minZoom, ...switchFactors];
  return zooms.map((zoom) => {
    const shown = Math.round(zoom / oneX * 10) / 10;
    return { label: String(shown).replace(/^0\./, '.'), zoom };
  });
}

/** 레퍼런스를 찍은 렌즈. 화면에 보이는 배율로 적는다. */
export type ReferenceLens = 0.5 | 1 | 2;

/** 아이폰 기본(1배) 렌즈의 초점거리(35mm 필름 기준, mm). */
const MAIN_LENS_MM = 26;

/**
 * 사진 파일에 적힌 초점거리(35mm 필름 기준)로 어느 배율에서 찍었는지 고른다.
 * 2배보다 더 당겨 찍은 사진도 2로 본다. 폰에서 그보다 확대하면 화질이 많이 나빠지기 때문이다.
 * 정보가 없거나 이상하면 null. 이때는 렌즈에 대해 아무 말도 하지 않는다.
 */
export function referenceLens(focalLength35mm: number | null | undefined): ReferenceLens | null {
  if (typeof focalLength35mm !== 'number' || !Number.isFinite(focalLength35mm) || focalLength35mm < 8 || focalLength35mm > 1000) return null;
  const shown = focalLength35mm / MAIN_LENS_MM;
  return shown < 0.75 ? 0.5 : shown < 1.5 ? 1 : 2;
}

/** 사진 정보(EXIF)에서 초점거리만 꺼낸다. 찍은 장소 같은 나머지 정보는 쓰지도 저장하지도 않는다. */
export function focalLengthFrom(exif: Record<string, unknown> | null | undefined): number | null {
  const value = Number(exif?.FocalLenIn35mmFilm ?? exif?.FocalLengthIn35mmFilm);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** 지금 화면 배율(1배 기준)이 레퍼런스 렌즈와 같은 무리인지. */
export function lensMatches(lens: ReferenceLens, shownZoom: number): boolean {
  return lens === 0.5 ? shownZoom < 0.75 : lens === 1 ? shownZoom >= 0.75 && shownZoom < 1.5 : shownZoom >= 1.5;
}

/** 두 손가락으로 확대할 때 화면에 보이는 배율의 최대. 기본 카메라의 디지털 확대와 비슷하게 잡았다. */
export const MAX_SHOWN_ZOOM = 5;

/** 두 손가락 사이가 ratio배로 벌어졌을 때의 새 카메라 배율. 폰이 되는 범위 안으로 자른다. */
export function nextPinchZoom(startZoom: number, ratio: number, minZoom: number, maxZoom: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0) return startZoom;
  return Math.min(maxZoom, Math.max(minZoom, startZoom * ratio));
}

/** 지금 배율이 어느 렌즈 버튼에 속하는지. 그 버튼의 배율 이상인 것 중 가장 큰 버튼이다. 없으면 -1. */
export function activeLensIndex(lenses: readonly LensPreset[], zoom: number): number {
  let index = -1;
  lenses.forEach((lens, at) => { if (zoom >= lens.zoom - 0.005) index = at; });
  return index;
}

/** 켜진 렌즈 버튼에 쓰는 글자. 딱 그 렌즈 배율이면 원래 글자, 확대 중이면 "1.4"처럼 지금 배율. */
export function shownZoomLabel(lens: LensPreset, zoom: number, oneX: number): string {
  if (Math.abs(zoom - lens.zoom) < 0.005 || oneX <= 0) return lens.label;
  return String(Math.round(zoom / oneX * 10) / 10).replace(/^0\./, '.');
}

/**
 * 배율 버튼을 누른 채 옆으로 끌 때의 새 카메라 배율. 기본 카메라처럼 왼쪽으로 끌면 확대된다.
 * 화면 너비의 4분의 1을 끌면 배율이 두 배(또는 절반)가 된다.
 */
export function nextDragZoom(startZoom: number, dx: number, screenWidth: number, minZoom: number, maxZoom: number): number {
  if (!(screenWidth > 0) || !Number.isFinite(dx)) return startZoom;
  return Math.min(maxZoom, Math.max(minZoom, startZoom * 2 ** (-dx / (screenWidth * 0.25))));
}
