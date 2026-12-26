/**
 * 인스타그램 프로필처럼 사진이 바둑판으로 놓인 화면 캡처에서 사진 칸을 찾는다(DESIGN.md 12-3의 11번).
 * 브라우저(page.html)와 시험이 같은 파일을 쓴다. 픽셀만 보고, 글자나 계정 이름은 읽지 않는다.
 *
 * 방법: 칸 사이의 가는 줄은 화면 바탕색(흰색이나 검은색) 한 가지로 끝까지 이어진다. 그런 가로줄로 화면을 띠로 나누고,
 * 띠의 가로세로 비가 "같은 칸 여러 개"와 맞고 칸 사이마다 바탕색 세로줄이 실제로 있으면 그 칸들을 사진으로 본다.
 */
export type Pixels = { data: ArrayLike<number>; width: number; height: number };
export type Box = { x: number; y: number; width: number; height: number };

/** 칸의 가로 ÷ 세로. 지금 프로필은 3:4이고, 4:5와 정사각형은 다른 화면(저장됨, 예전 앱)에서 쓴다. */
const TILE_ASPECTS = [0.75, 0.8, 1];
const MIN_COLUMNS = 3, MAX_COLUMNS = 6;
/** 이보다 좁은 칸은 얼굴 각도를 재기에 너무 작다(픽셀). */
export const MIN_TILE_WIDTH = 150;
/** 바탕색과 이만큼까지 달라도 같은 색으로 본다(JPEG 얼룩). */
const TOLERANCE = 16;
/** 한 줄에서 바탕색이어야 하는 비율. 오른쪽 끝의 스크롤 막대 같은 것을 봐준다. */
const FLAT_SHARE = 0.985;
/** 칸 사이 줄의 가장 넓은 폭(칸 너비에 대한 비율). */
const MAX_GAP = 0.05;
/** 찾은 칸의 가로세로 비가 정해진 비와 이만큼까지 달라도 된다. 화면 밖으로 잘린 줄은 이보다 많이 다르다. */
const MAX_ASPECT_ERROR = 0.02;
/** 빈 세로 칸이 이보다 넓으면 옆 메뉴와 본문처럼 서로 다른 덩어리로 본다(픽셀). */
const WIDE_GAP = 20;

type Region = { left: number; top: number; right: number; bottom: number };

function sameColor(image: Pixels, x: number, y: number, background: number): boolean {
  const at = (y * image.width + x) * 4;
  return Math.abs(image.data[at]! - background) <= TOLERANCE && Math.abs(image.data[at + 1]! - background) <= TOLERANCE && Math.abs(image.data[at + 2]! - background) <= TOLERANCE;
}

function flatRow(image: Pixels, y: number, left: number, right: number, background: number): boolean {
  const allowed = Math.ceil((right - left) * (1 - FLAT_SHARE));
  let wrong = 0;
  for (let x = left; x < right; x++) if (!sameColor(image, x, y, background) && ++wrong > allowed) return false;
  return true;
}

function flatColumn(image: Pixels, x: number, top: number, bottom: number, background: number): boolean {
  const allowed = Math.ceil((bottom - top) * (1 - FLAT_SHARE));
  let wrong = 0;
  for (let y = top; y < bottom; y++) if (!sameColor(image, x, y, background) && ++wrong > allowed) return false;
  return true;
}

/** 바탕색이 아닌 부분들의 [시작, 끝). */
function filledRuns(length: number, from: number, flat: (at: number) => boolean): [number, number][] {
  const runs: [number, number][] = [];
  let start = -1;
  for (let at = from; at < length; at++) {
    if (flat(at)) { if (start >= 0) runs.push([start, at]); start = -1; } else if (start < 0) start = at;
  }
  if (start >= 0) runs.push([start, length]);
  return runs;
}

/** 띠 하나가 같은 칸 여러 개로 되어 있으면 그 칸들을 돌려준다. */
function tilesInBand(image: Pixels, band: Region, background: number): Box[] {
  const width = band.right - band.left, height = band.bottom - band.top;
  for (const aspect of TILE_ASPECTS) {
    for (let columns = MIN_COLUMNS; columns <= MAX_COLUMNS; columns++) {
      const tile = height * aspect, gap = (width - tile * columns) / (columns - 1);
      // 높이가 1~2픽셀 어긋날 수 있어 줄 폭을 조금 봐준다. 실제 줄은 바로 아래에서 찾는다.
      if (tile < MIN_TILE_WIDTH || gap < -2 || gap > tile * MAX_GAP + 2) continue;
      const cuts: [number, number][] = [];
      for (let k = 1; k < columns; k++) {
        const middle = Math.round(band.left + (width * k) / columns), reach = Math.ceil(tile * MAX_GAP) + 2;
        let from = -1, to = -1;
        // 가운데에서 가장 가까운 바탕색 세로줄을 찾는다.
        for (let step = 0; step <= reach && from < 0; step++) for (const x of [middle - step, middle + step]) if (from < 0 && flatColumn(image, x, band.top, band.bottom, background)) from = to = x;
        if (from < 0) break;
        while (from - 1 > middle - reach && flatColumn(image, from - 1, band.top, band.bottom, background)) from--;
        while (to + 1 < middle + reach && flatColumn(image, to + 1, band.top, band.bottom, background)) to++;
        cuts.push([from, to + 1]);
      }
      if (cuts.length !== columns - 1) continue;
      const edges = [band.left, ...cuts.flat(), band.right];
      const boxes = Array.from({ length: columns }, (_, k) => ({ x: edges[k * 2]!, y: band.top, width: edges[k * 2 + 1]! - edges[k * 2]!, height }));
      // 가장자리가 바탕색인 사진은 좁게 잡힐 수 있어서, 가운데 폭으로 비를 본다.
      const middleWidth = boxes.map((box) => box.width).sort((a, b) => a - b)[columns >> 1]!;
      if (Math.abs(middleWidth / height / aspect - 1) <= MAX_ASPECT_ERROR) return boxes;
    }
  }
  return [];
}

function search(image: Pixels, region: Region, background: number, depth: number): Box[] {
  if (region.right - region.left < MIN_TILE_WIDTH * MIN_COLUMNS || region.bottom - region.top < MIN_TILE_WIDTH) return [];
  const found: Box[] = [];
  for (const [top, bottom] of filledRuns(region.bottom, region.top, (y) => flatRow(image, y, region.left, region.right, background))) {
    if (bottom - top < MIN_TILE_WIDTH) continue;
    // 띠의 왼쪽과 오른쪽 빈 곳(컴퓨터 화면의 여백)을 덜어 낸다.
    let left = region.left, right = region.right;
    while (left < right && flatColumn(image, left, top, bottom, background)) left++;
    while (right > left && flatColumn(image, right - 1, top, bottom, background)) right--;
    const runs = filledRuns(right, left, (x) => flatColumn(image, x, top, bottom, background));
    // 띠 전체, 그다음 옆 메뉴처럼 폭이 다른 덩어리를 왼쪽이나 오른쪽에서 뺀 나머지를 차례로 대 본다.
    let tiles: Box[] = [];
    for (let drop = 0; drop < Math.min(runs.length, 8) && !tiles.length; drop++) for (let skip = 0; skip <= drop && !tiles.length; skip++) {
      const last = runs.length - 1 - (drop - skip);
      if (last >= skip) tiles = tilesInBand(image, { left: runs[skip]![0], top, right: runs[last]![1], bottom }, background);
    }
    if (tiles.length) { found.push(...tiles); continue; }
    if (depth <= 0) continue;
    // 옆 메뉴 때문에 바둑판 두 줄이 한 띠로 붙었으면, 넓은 빈 곳에서 나누어 덩어리마다 다시 찾는다.
    const chunks: [number, number][] = [];
    for (const run of runs) { const before = chunks[chunks.length - 1]; if (before && run[0] - before[1] < WIDE_GAP) before[1] = run[1]; else chunks.push([...run]); }
    if (chunks.length > 1) for (const [from, to] of chunks) found.push(...search(image, { left: from, top, right: to, bottom }, background, depth - 1));
  }
  return found;
}

/** 휴대폰 화면: 칸이 화면 너비를 꽉 채우는 3열이라 줄 간격을 미리 안다. */
const PHONE_COLUMNS = 3;
/** 줄여서 녹화된 화면에서는 가는 줄이 옆 사진과 섞여 흐려진다. 그래서 색을 더 봐주는 대신, 줄이 정해진 간격으로 놓였는지를 본다. */
const SOFT_TOLERANCE = 52, SOFT_SHARE = 0.9;
/** 칸 안이 바탕색 줄로 이만큼 차 있으면 사진이 아니라 글이 있는 화면이다. */
const MAX_BLANK = 0.6;
/** 게시물 하나짜리 캡처도 머리글의 빈 곳이 우연히 칸처럼 보일 수 있다. 그래서 같은 간격으로 두 줄 이상 이어질 때만 바둑판으로 본다. */
const MIN_PHONE_ROWS = 2;

/** 휴대폰 화면 캡처와 화면 기록에서 온전한 칸을 찾는다. 위아래가 머리글이나 화면 끝에 가린 줄은 뺀다. */
function phoneTiles(image: Pixels, background: number): Box[] {
  const { width, height, data } = image;
  const soft = (x: number, y: number) => { const at = (y * width + x) * 4; return Math.abs((data[at]! * 3 + data[at + 1]! * 6 + data[at + 2]!) / 10 - background) <= SOFT_TOLERANCE; };
  const blank: boolean[] = [];
  for (let y = 0; y < height; y++) { let same = 0; for (let x = 0; x < width; x += 2) if (soft(x, y)) same++; blank.push(same >= Math.ceil(width / 2) * SOFT_SHARE); }
  const near = (from: number, to: number) => { for (let y = from; y <= to; y++) if (blank[y]) return true; return false; };
  const between = (x: number, top: number, bottom: number) => { let same = 0; for (let y = top; y < bottom; y++) if (soft(x, y)) same++; return same >= (bottom - top) * SOFT_SHARE; };
  const across = width / PHONE_COLUMNS;
  let best: { rows: number[]; period: number }[] = [];
  for (const aspect of TILE_ASPECTS) for (const extra of [0, 1, 2]) {
    const period = across / aspect + extra * 0.5;
    if (across < MIN_TILE_WIDTH) continue;
    for (let phase = 1; phase < period; phase++) {
      const rows: number[] = [];
      for (let k = 0; phase + (k + 1) * period < height; k++) {
        const top = Math.round(phase + k * period), bottom = Math.round(phase + (k + 1) * period);
        // 칸 위와 아래에는 바탕색 줄이 있고, 칸이 시작하고 끝나는 곳은 사진이어야 한다. 머리글이 덮은 칸은 여기서 걸린다.
        if (!near(top - 1, top + 1) || !near(bottom - 1, bottom + 1) || near(top + 4, top + 7) || near(bottom - 7, bottom - 4)) continue;
        let empty = 0; for (let y = top; y < bottom; y++) if (blank[y]) empty++;
        if (empty > period * MAX_BLANK) continue;
        const gaps = Array.from({ length: PHONE_COLUMNS - 1 }, (_, c) => Math.round(across * (c + 1)));
        if (gaps.every((middle) => [0, -1, 1, -2, 2, -3, 3].some((step) => between(middle + step, top + 3, bottom - 3)))) rows.push(top);
      }
      const most = best[0]?.rows.length ?? MIN_PHONE_ROWS;
      if (rows.length > most) best = [];
      if (rows.length >= most) best.push({ rows, period });
    }
  }
  // 한두 픽셀 위아래로 옮겨도 똑같이 맞으므로 그 가운데를 고른다. 가는 줄과 섞인 가장자리는 두 픽셀씩 덜어 낸다.
  const pick = best.filter((one) => one.period === best[0]!.period);
  const { rows, period } = pick[pick.length >> 1] ?? { rows: [], period: 0 };
  return rows.flatMap((top) => Array.from({ length: PHONE_COLUMNS }, (_, c) => {
    const left = Math.round(across * c) + (c ? 2 : 0), right = Math.round(across * (c + 1)) - (c < PHONE_COLUMNS - 1 ? 2 : 0);
    return { x: left, y: top + 2, width: right - left, height: Math.round(period) - 4 };
  }));
}

/**
 * 사진 칸을 위에서 아래, 왼쪽에서 오른쪽 순서로 돌려준다. 바둑판이 아니면 빈 목록.
 * 위아래가 화면 밖으로 잘리거나 머리글에 가린 줄은 뺀다. 휴대폰 화면으로 먼저 보고, 아니면 컴퓨터 화면으로 본다.
 */
export function findTiles(image: Pixels): Box[] {
  const most = (tries: Box[][]) => tries.sort((a, b) => b.length - a.length)[0]!;
  if (image.height > image.width) { const phone = most([255, 0].map((background) => phoneTiles(image, background))); if (phone.length) return phone; }
  const whole = { left: 0, top: 0, right: image.width, bottom: image.height };
  const best = most([255, 0, 18].map((background) => search(image, whole, background, 2)));
  // 한 화면의 칸은 높이가 모두 같다. 가장 흔한 높이와 다른 줄은 잘렸거나 다른 것이다.
  const common = best.map((box) => box.height).sort((a, b) => a - b)[best.length >> 1] ?? 0;
  const tiles = best.filter((box) => Math.abs(box.height - common) <= 3);
  return image.height > image.width && new Set(tiles.map((box) => box.y)).size < MIN_PHONE_ROWS ? [] : tiles;
}

/** 겹쳐서 캡처한 같은 사진을 알아보는 데 쓰는 작은 흑백 그림의 한 변. */
export const THUMB_SIDE = 16;

/** 작은 흑백 그림 둘이 같은 사진인지. 같은 사진을 다시 캡처하면 거의 똑같고, 다른 사진은 평균 10 넘게 다르다. */
export function samePhoto(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length || !a.length) return false;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i]! - b[i]!);
  return sum / a.length < 4;
}
