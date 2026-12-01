/**
 * 스프레이 colorMap 으로 스프라이트를 다시 칠한다.
 *
 * 게임은 두 방식을 쓴다. 팔레트 슬롯(마스크)이 있는 스프라이트는 슬롯만
 * 골라 칠하고(recolorMasked), 없는 것은 픽셀 밝기로 색을 골라 명암을
 * 보존한다(tintByLuminance). 번들의 판정과 같다:
 *
 *     paintMode === 'tint' || !slots.length ? 'tint' : 'native'
 *
 * 아바타와 빌라 가구가 같이 쓴다.
 */

/**
 * 마스크로 정해진 슬롯만 스프레이 colorMap 으로 다시 칠한 아틀라스를 만든다.
 * slotColor: 슬롯 → 그 슬롯에 쓸 colorMap(16칸). 들어있는 슬롯만 칠한다.
 */
export function recolorMasked(
  atlas: HTMLImageElement,
  mask: HTMLImageElement,
  slotColor: Map<number, number[]>,
  defaults: number[],
): HTMLCanvasElement {
  const w = atlas.width;
  const h = atlas.height;
  const cCanvas = document.createElement("canvas");
  cCanvas.width = w;
  cCanvas.height = h;
  const cx = cCanvas.getContext("2d")!;
  cx.imageSmoothingEnabled = false;
  cx.drawImage(atlas, 0, 0);
  const img = cx.getImageData(0, 0, w, h);
  const cels = img.data;

  const mCanvas = document.createElement("canvas");
  mCanvas.width = w;
  mCanvas.height = h;
  const mx = mCanvas.getContext("2d")!;
  mx.imageSmoothingEnabled = false;
  mx.drawImage(mask, 0, 0);
  const maskData = mx.getImageData(0, 0, w, h).data;

  const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  for (let o = 0; o < cels.length; o += 4) {
    const s = maskData[o] - 1; // 마스크 R채널 - 1 = 슬롯
    if (!cels[o + 3] || s < 0 || s > 15) continue;
    const cm = slotColor.get(s);
    if (!cm) continue;
    const c = cm[s];
    const l = defaults[s];
    if (c == null || c === l) continue;
    // 명암(밝기 비율)을 보존한 채 목표 색으로 치환한다.
    const ratio = lum(cels[o], cels[o + 1], cels[o + 2]) / Math.max(1, lum(l >>> 16, (l >>> 8) & 255, l & 255));
    cels[o] = Math.min(255, Math.round(((c >>> 16) & 255) * ratio));
    cels[o + 1] = Math.min(255, Math.round(((c >>> 8) & 255) * ratio));
    cels[o + 2] = Math.min(255, Math.round((c & 255) * ratio));
  }
  cx.putImageData(img, 0, 0);
  return cCanvas;
}

/** 몸용 스프레이는 colorMap 중 이 다섯 슬롯이 그라데이션이다(번들 parts[0].upper). */
const BODY_SPRAY_SLOTS = [10, 11, 12, 13, 14];

/**
 * 집용 스프레이(벽지·바닥·가구)가 쓰는 슬롯 전체.
 * 번들의 parts[2] = { floor: [0..15], door: [0..15] } 와 같이, 집용은 16칸을
 * 전부 그라데이션으로 쓴다. 몸용처럼 10~14 만 뽑으면 색의 실제 색조가 들어있는
 * 0~9 번 슬롯을 버리게 되어 서로 다른 색이 같은 색으로 보이는 문제가 생긴다.
 */
export const HOUSE_SPRAY_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

/**
 * 스프레이 colorMap 에서 밝기순(어두움→밝음) 색 그라데이션을 뽑는다.
 * slots 를 생략하면 몸용 기본값(10~14)을 그대로 쓴다 — 아바타 손 아이템 경로는 바뀌지 않는다.
 */
export function sprayGradient(colorMap: number[], slots: number[] = BODY_SPRAY_SLOTS): number[] {
  const lum = (c: number) => 0.2126 * ((c >>> 16) & 255) + 0.7152 * ((c >>> 8) & 255) + 0.0722 * (c & 255);
  const pick = slots.map((i) => colorMap[i]).filter((c): c is number => c != null);
  const base = pick.length ? pick : colorMap.filter((c): c is number => c != null);
  return [...base].sort((a, b) => lum(a) - lum(b));
}

/** 밝기 t(0~1)에 해당하는 그라데이션 색을 선형보간으로 고른다. */
export function sampleGradient(grad: number[], t: number): number {
  const n = grad.length;
  if (n === 0) return 0;
  if (n === 1) return grad[0];
  const x = Math.max(0, Math.min(1, t)) * (n - 1);
  const i = Math.floor(x);
  if (i >= n - 1) return grad[n - 1];
  const f = x - i;
  const a = grad[i];
  const b = grad[i + 1];
  const mix = (sh: number) => Math.round(((a >>> sh) & 255) * (1 - f) + ((b >>> sh) & 255) * f);
  return (mix(16) << 16) | (mix(8) << 8) | mix(0);
}

/**
 * 마스크·팔레트가 없는 스프라이트(손 아이템)를 밝기 기준으로 다시 칠한다.
 *
 * 게임의 "native" 스프레이처럼, 각 픽셀의 밝기로 스프레이 그라데이션에서 색을 고르고
 * 원래 명암을 보존한다. 검정에 가까운 저채도 픽셀(외곽선·회색 디테일)은 건드리지 않는다.
 */
export function tintByLuminance(
  atlas: HTMLImageElement,
  spray: number[],
  slots?: number[],
): HTMLCanvasElement {
  const grad = sprayGradient(spray, slots);
  const w = atlas.width;
  const h = atlas.height;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const cx = cv.getContext("2d")!;
  cx.imageSmoothingEnabled = false;
  cx.drawImage(atlas, 0, 0);
  const img = cx.getImageData(0, 0, w, h);
  const d = img.data;
  const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  for (let o = 0; o < d.length; o += 4) {
    if (!d[o + 3]) continue;
    const r = d[o];
    const g = d[o + 1];
    const b = d[o + 2];
    const L = lum(r, g, b);
    // 외곽선·회색 디테일(어둡고 채도 낮음)은 그대로 둔다.
    if (L < 40 && Math.max(r, g, b) - Math.min(r, g, b) < 26) continue;
    const target = sampleGradient(grad, L / 255);
    const tl = lum((target >>> 16) & 255, (target >>> 8) & 255, target & 255);
    const ratio = L / Math.max(1, tl); // 픽셀 원래 밝기 보존
    d[o] = Math.min(255, Math.round(((target >>> 16) & 255) * ratio));
    d[o + 1] = Math.min(255, Math.round(((target >>> 8) & 255) * ratio));
    d[o + 2] = Math.min(255, Math.round((target & 255) * ratio));
  }
  cx.putImageData(img, 0, 0);
  return cv;
}
