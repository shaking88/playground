import surfaces from "./data/house-surfaces.json";
import type { CatalogItem } from "./game-data";
import { loadSprite, spriteBoxOf } from "./furniture";
import { recolorMasked, tintByLuminance } from "./recolor";
import {
  CANVAS_H,
  CANVAS_W,
  FLOOR_H,
  FLOOR_TOP,
  sortedForDraw,
  toScreen,
  WALL_H,
} from "./room";
import type { Placement } from "./room";

/** 리그·스프라이트는 CORS 가 막혀 있어 같은 출처 프록시로 받는다. */
const PROXY = "/glass-city/asset";
const src = (path: string) => PROXY + (path.startsWith("/") ? path : "/" + path);

export const WALL_DEFAULTS = surfaces.wall.defaults as number[];
export const FLOOR_DEFAULTS = surfaces.floor.defaults as number[];

/** 방 자실의 색. null 이면 기본색. */
export interface RoomColors {
  wall: number[] | null;
  floor: number[] | null;
}

const imgCache = new Map<string, Promise<HTMLImageElement>>();

function loadImg(url: string): Promise<HTMLImageElement> {
  let p = imgCache.get(url);
  if (!p) {
    p = new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = url;
    });
    imgCache.set(url, p);
  }
  return p;
}

const surfaceCache = new Map<string, CanvasImageSource>();

/**
 * 벽지와 바닥을 색에 맞춰 준비한다.
 *
 * 바닥은 base + mask 쌍이라 마스크 리컬러로 간다. 벽지는 마스크가 없어 밝기
 * 리컬러로 간다 — 게임도 벽지는 tint 모드로 칠한다.
 */
export async function loadSurfaces(
  colors: RoomColors,
): Promise<{ wall: CanvasImageSource; floor: CanvasImageSource }> {
  const wallKey = `wall:${colors.wall?.join(".") ?? ""}`;
  const floorKey = `floor:${colors.floor?.join(".") ?? ""}`;

  let wall = surfaceCache.get(wallKey);
  if (!wall) {
    const base = await loadImg(src(surfaces.wall.image));
    wall = colors.wall ? tintByLuminance(base, colors.wall) : base;
    surfaceCache.set(wallKey, wall);
  }

  let floor = surfaceCache.get(floorKey);
  if (!floor) {
    const base = await loadImg(src(surfaces.floor.image));
    if (colors.floor && surfaces.floor.mask) {
      const mask = await loadImg(src(surfaces.floor.mask));
      // 바닥은 슬롯이 0~15 전부 한 덩어리다. 한 색을 모든 슬롯에 건다.
      const slotColor = new Map<number, number[]>();
      for (let i = 0; i < 16; i += 1) slotColor.set(i, colors.floor);
      floor = recolorMasked(base, mask, slotColor, FLOOR_DEFAULTS);
    } else {
      floor = base;
    }
    surfaceCache.set(floorKey, floor);
  }

  return { wall, floor };
}

/**
 * 방 한 장을 그린다.
 *
 * 벽지 → 바닥 → 가구(앞뒤 오름차순) → 선택 표시 순이다. 가구 스프라이트가 아직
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

  const { wall, floor } = await loadSurfaces(colors);

  // 벽지는 231px 폭이라 가로로 타일링해 512 를 채운다.
  const wallW = surfaces.wall.width ?? 231;
  for (let x = 0; x < CANVAS_W; x += wallW) {
    cx.drawImage(wall, 0, 0, wallW, WALL_H, x, 0, wallW, WALL_H);
  }

  // 바닥은 640px 로 캔버스보다 넓다. 가로 중앙 정렬해 한 번 그린다.
  const floorW = surfaces.floor.width ?? 640;
  cx.drawImage(floor, 0, 0, floorW, FLOOR_H, (CANVAS_W - floorW) / 2, FLOOR_TOP, floorW, FLOOR_H);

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
    const { sx, sy } = toScreen(p.x, p.y);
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
