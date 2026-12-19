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
