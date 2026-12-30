import surfaces from "./data/house-surfaces.json";
import { loadImg, src } from "./asset";
import type { CatalogItem } from "./game-data";
import { loadSprite, spriteBoxOf } from "./furniture";
import { recolorMasked } from "./recolor";
import { CANVAS_H, CANVAS_W, sortedForDraw, toScreen } from "./room";
import type { Placement } from "./room";

/** 빌라 배경 한 조각. house-surfaces.json 의 parts 한 줄. */
export type SurfacePart = (typeof surfaces.parts)[number];

/** 1칸 빌라 배경 조각들. 이미 그리는 순서(layer 내림차순)로 들어 있다. */
export const SURFACE_PARTS = surfaces.parts as SurfacePart[];

const partBy = (id: string) => SURFACE_PARTS.find((p) => p.id === id)!;
export const WALL_DEFAULTS = partBy("villa-wall").defaults;
export const FLOOR_DEFAULTS = partBy("villa-floor").defaults;

/** 방 재질의 색. null 이면 기본색. */
export interface RoomColors {
  wall: number[] | null;
  floor: number[] | null;
}

const surfaceCache = new Map<string, CanvasImageSource>();

/**
 * 이 조각에 칠할 색.
 *
 * 벽·옆벽은 벽 스프레이를, 바닥은 바닥 스프레이를 받는다. 스프레이를 안 골랐거나
 * 애초에 칠할 수 없는 조각(EXIT 표지)은 게임이 이 방에 기본으로 칠해 둔 색을
 * 쓴다. 빌라 배경은 전부 `paintMode: "native"` 라서 칠하지 않은 날것 그대로
 * 그리면 안 된다 — EXIT 표지가 새까맣게 나온다.
 */
function colorFor(part: SurfacePart, colors: RoomColors): number[] | null {
  if (part.surface === "wall") return colors.wall ?? part.colorMap;
  if (part.surface === "floor") return colors.floor ?? part.colorMap;
  return part.colorMap;
}

/**
 * 배경 조각 한 장을 색에 맞춰 준비한다.
 *
 * 게임과 같은 방식이다 — 마스크의 R 채널이 가리키는 팔레트 칸만 colorMap 의
 * 같은 칸 색으로 바꾼다. 조각마다 쓰는 칸(slots)이 다르다: 벽·옆벽은 16칸을
 * 다 쓰고 바닥은 0~13 만 쓴다. 안 쓰는 칸까지 칠하면 원본에 없는 색이 섞인다.
 */
async function loadPart(part: SurfacePart, colors: RoomColors): Promise<CanvasImageSource> {
  const colorMap = colorFor(part, colors);
  const key = `${part.id}:${colorMap?.join(".") ?? ""}`;
  const hit = surfaceCache.get(key);
  if (hit) return hit;

  const base = await loadImg(src(part.image));
  let out: CanvasImageSource = base;
  if (colorMap && part.mask) {
    const mask = await loadImg(src(part.mask));
    const slotColor = new Map<number, number[]>();
    for (const s of part.slots) slotColor.set(s, colorMap);
    out = recolorMasked(base, mask, slotColor, part.defaults);
  }
  surfaceCache.set(key, out);
  return out;
}

/** 빌라 배경 조각 전부를 색에 맞춰 준비한다. 그리는 순서 그대로 돌려준다. */
export async function loadSurfaces(
  colors: RoomColors,
): Promise<{ part: SurfacePart; img: CanvasImageSource }[]> {
  return Promise.all(
    SURFACE_PARTS.map(async (part) => ({ part, img: await loadPart(part, colors) })),
  );
}

/**
 * 방 한 장을 그린다.
 *
 * 배경 조각 → 가구(앞뒤 오름차순) → 선택 표시 순이다. 가구 스프라이트가 아직
 * 안 받아졌으면 그 가구는 건너뛴다. 받아지면 다음 프레임에 나온다.
 */
export async function drawRoom(
  cx: CanvasRenderingContext2D,
  opts: {
    placements: Placement[];
    items: Map<string, CatalogItem>;
    colors: RoomColors;
    selectedId: string | null;
  },
): Promise<void> {
  const { placements, items, colors, selectedId } = opts;
  cx.imageSmoothingEnabled = false;
  cx.clearRect(0, 0, CANVAS_W, CANVAS_H);

  // 배경은 뒤 벽 → 바닥 → 왼쪽 옆벽 → 오른쪽 옆벽 → EXIT 표지 순이다.
  // 조각마다 제자리(rect)가 정해져 있고, 캔버스 밖으로 나가는 부분은 잘린다 —
  // 뒤 벽은 위로, 바닥은 아래로, 옆벽은 양쪽으로 넘친다. 늘여 그리거나 타일처럼
  // 반복하지 않는다. 게임도 조각을 제자리에 한 번씩만 놓는다.
  for (const { part, img } of await loadSurfaces(colors)) {
    cx.drawImage(img, part.rect[0], part.rect[1]);
  }

  // 가구를 받아둔다. 아직 없는 건 받아오고 이번 프레임에서는 건너뛴다.
  for (const p of placements) {
    const item = items.get(p.itemKey);
    if (!item) continue;
    if (!spriteBoxOf(item, p.colorMap, p.facing)) {
      void loadSprite(item, p.colorMap, p.facing).catch(() => {
        /* 못 받는 가구는 그냥 안 그린다 */
      });
    }
  }

  for (const p of sortedForDraw(placements)) {
    const item = items.get(p.itemKey);
    if (!item) continue;
    const box = spriteBoxOf(item, p.colorMap, p.facing);
    if (!box) continue;
    const sprite = await loadSprite(item, p.colorMap, p.facing);
    const { sx, sy } = toScreen(p.x, p.y, p.z);
    const left = sx - box.anchorX;
    const top = sy - box.anchorY;
    cx.drawImage(sprite.canvas, left, top);

    if (p.id === selectedId) {
      cx.save();
      cx.strokeStyle = "#2f6fed";
      cx.lineWidth = 1;
      cx.setLineDash([3, 2]);
      cx.strokeRect(left + 0.5, top + 0.5, box.w - 1, box.h - 1);
      cx.restore();
    }
  }
}
