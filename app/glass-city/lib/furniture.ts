import furnitureFile from "./data/furniture.json";
import heldItems from "./data/held-items.json";
import { ALL_ITEMS, normalizeKind, partCoords } from "./game-data";
import type { CatalogItem } from "./game-data";
// 가구 리그에는 마스크가 없어 밝기 리컬러만 쓴다. recolorMasked 는 방 바닥용이고
// room-render.ts 가 쓴다 — 여기서 import 하면 안 쓰는 import 가 되어 lint 가 막는다.
import { tintByLuminance } from "./recolor";
import type { SpriteBox } from "./room";

/** 가구·소품 리그 한 항목. */
export interface FurnitureEntry {
  classNumber: number;
  style: number;
  name: string;
  metadata: string;
  portrait: string;
}

const RIGS = furnitureFile.items as Record<string, FurnitureEntry>;
const HELD = (heldItems.items ?? {}) as Record<
  string,
  { classNumber: number; metadata: string }
>;

/**
 * 카탈로그 키가 숫자 좌표 없이 글자 SKU 그대로인 아이템의 classNumber:style.
 *
 * "얼음 상자"는 카탈로그에 상품으로 안 실려 있고 vendors.json 의 번들 SKU
 * (`container-ice-chest`) 로만 들어온다. 그래서 CatalogItem.key 가 그 SKU
 * 문자열 그대로라 partCoords(`/^(\d+):(\d+):/`)로는 좌표를 못 뽑는다 —
 * partCoords 자체나 furniture.json 추출의 문제가 아니다.
 *
 * 이름으로 레지스트리를 찾는 대안도 생각했지만 레지스트리에 이름이 겹치는
 * 경우가 있어(지금도 "왕관"·"오라클 책"이 각각 두 style) 엉뚱한 리그로
 * 잘못 연결될 위험이 있다. 그 자체 키로 좌표를 못 찾는 아이템은 드물어서,
 * 생길 때마다 여기 한 줄씩 보태는 게 안전하다 — partCoords 가 null 을 줄
 * 때만 쓰고, 보통의 숫자 키 미스(추출 누락 등)는 그대로 null 로 떨어지게
 * 둬서 테스트가 잡게 한다.
 */
const LITERAL_SKU_COORDS: Record<string, { classNumber: number; style: number }> = {
  "container-ice-chest": { classNumber: 901, style: 431 },
};

/** 리그·스프라이트는 CORS 가 막혀 있어 같은 출처 프록시로 받는다. */
const PROXY = "/glass-city/asset";
const src = (path: string) => PROXY + (path.startsWith("/") ? path : "/" + path);

/**
 * 방 바닥에 놓을 수 있는 종류.
 *
 * 게임은 바닥에 놓인 물건을 `groundItems` 로 들고, 그중 `paintable` 인 것만
 * 집용 스프레이로 칠할 수 있다. 어떤 게 paintable 인지는 서버가 정해서 카탈로그
 * 만으로는 모른다. 그래서 종류로만 가린다.
 */
const PLACEABLE_KINDS = new Set(["furniture", "container", "object", "paper", "dice"]);

export function isPlaceable(item: CatalogItem): boolean {
  return PLACEABLE_KINDS.has(item.kind) || PLACEABLE_KINDS.has(normalizeKind(item.kind));
}

/** 방에 놓을 수 있는 카탈로그 아이템. */
export const PLACEABLE_ITEMS: CatalogItem[] = ALL_ITEMS.filter(isPlaceable);

/**
 * 아이템의 리그를 찾는다.
 *
 * 두 곳을 본다. 대부분은 가구·소품 레지스트리에 `classNumber:style` 로 있고,
 * 풍선(class 902)만 거기 없이 held-items 를 거쳐 /data/balloon-rig.json 에 있다.
 * 레지스트리만 보면 풍선이 빠진다.
 *
 * "얼음 상자"처럼 카탈로그 키가 글자 SKU 그대로라 partCoords 가 좌표를 못 뽑는
 * 아이템도 드물게 있다. partCoords 가 null 을 줄 때만 LITERAL_SKU_COORDS 를
 * 봐서, 보통 아이템의 숫자 키가 레지스트리에 없는 경우(추출 누락 등)는 여전히
 * null 로 떨어져 테스트가 잡는다.
 */
export function rigFor(item: CatalogItem): { metadata: string; portrait?: string } | null {
  if (!isPlaceable(item)) return null;
  const c = partCoords(item) ?? LITERAL_SKU_COORDS[item.key];
  if (!c) return null;
  const direct = RIGS[`${c.classNumber}:${c.style}`];
  if (direct) return direct;
  const held = HELD[String(c.style)];
  if (held) return { metadata: held.metadata };
  return null;
}

interface Cel {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Part {
  frame: number;
  x: number;
  y: number;
  flags: number;
}
interface Pose {
  w: number;
  h: number;
  anchorX: number;
  anchorY: number;
  parts: Part[];
}
interface Rig {
  cels: Cel[];
  poses: Pose[];
  states: { name: string; poses: number[] }[];
  atlas?: string;
}

const FLIP_FLAG = 16; // flags 비트: 좌우 반전

const rigCache = new Map<string, Promise<Rig>>();
const imgCache = new Map<string, Promise<HTMLImageElement>>();
const spriteCache = new Map<string, { canvas: HTMLCanvasElement; box: SpriteBox }>();

function loadRig(path: string): Promise<Rig> {
  let p = rigCache.get(path);
  if (!p) {
    p = fetch(src(path)).then((r) => r.json());
    rigCache.set(path, p);
  }
  return p;
}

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

/** 캐시 키. 색과 방향이 다르면 다른 스프라이트다. */
function cacheKey(item: CatalogItem, colorMap: number[] | null, facing: number): string {
  return `${item.key}:${facing}:${colorMap?.join(".") ?? ""}`;
}

/** 방향에 맞는 포즈를 고른다. 방향별 포즈가 없으면 0번을 쓴다. */
function poseFor(rig: Rig, facing: number): Pose {
  const state = rig.states?.[0];
  const idx = state?.poses?.[facing] ?? state?.poses?.[0] ?? 0;
  return rig.poses[idx] ?? rig.poses[0];
}

/**
 * 가구 한 개를 캔버스 한 장으로 그려 캐시한다.
 *
 * 색이 있으면 아틀라스를 먼저 리컬러한다. 마스크가 있는 스프라이트는 슬롯만
 * 골라 칠하고, 없으면 밝기 기준으로 칠한다 — 게임의 판정과 같다.
 */
export async function loadSprite(
  item: CatalogItem,
  colorMap: number[] | null,
  facing: number,
): Promise<{ canvas: HTMLCanvasElement; box: SpriteBox }> {
  const key = cacheKey(item, colorMap, facing);
  const hit = spriteCache.get(key);
  if (hit) return hit;

  const entry = rigFor(item);
  if (!entry) throw new Error(`${item.name} 의 리그를 못 찾음`);

  const rig = await loadRig(entry.metadata);
  const atlasPath = rig.atlas ?? entry.portrait;
  if (!atlasPath) throw new Error(`${item.name} 의 아틀라스 경로가 없음`);
  const atlas = await loadImg(src(atlasPath));

  // 색이 있으면 아틀라스를 먼저 칠한다. 가구 리그에는 마스크가 없어 밝기 기준으로 간다.
  const painted: CanvasImageSource = colorMap ? tintByLuminance(atlas, colorMap) : atlas;

  const pose = poseFor(rig, facing);
  const canvas = document.createElement("canvas");
  canvas.width = pose.w;
  canvas.height = pose.h;
  const cx = canvas.getContext("2d")!;
  cx.imageSmoothingEnabled = false;

  for (const part of pose.parts) {
    const cel = rig.cels[part.frame];
    if (!cel) continue;
    const flip = (part.flags & FLIP_FLAG) !== 0;
    cx.save();
    if (flip) {
      cx.translate(part.x + cel.w, part.y);
      cx.scale(-1, 1);
      cx.drawImage(painted, cel.x, cel.y, cel.w, cel.h, 0, 0, cel.w, cel.h);
    } else {
      cx.drawImage(painted, cel.x, cel.y, cel.w, cel.h, part.x, part.y, cel.w, cel.h);
    }
    cx.restore();
  }

  const made = {
    canvas,
    box: { w: pose.w, h: pose.h, anchorX: Math.round(pose.anchorX), anchorY: pose.anchorY },
  };
  spriteCache.set(key, made);
  return made;
}

/** 이미 받아둔 스프라이트의 크기. 아직 없으면 null. */
export function spriteBoxOf(
  item: CatalogItem,
  colorMap: number[] | null,
  facing: number,
): SpriteBox | null {
  return spriteCache.get(cacheKey(item, colorMap, facing))?.box ?? null;
}

const alphaCache = new Map<string, Uint8ClampedArray>();

/**
 * 스프라이트 안의 한 점이 불투명한지. 히트테스트가 쓴다.
 *
 * 알파 채널만 한 번 꺼내 캐시한다. 매번 getImageData 를 부르면 드래그가 끊긴다.
 */
export function isOpaqueAt(
  item: CatalogItem,
  colorMap: number[] | null,
  facing: number,
  lx: number,
  ly: number,
): boolean {
  const key = cacheKey(item, colorMap, facing);
  const sprite = spriteCache.get(key);
  if (!sprite) return false;

  let alpha = alphaCache.get(key);
  if (!alpha) {
    const cx = sprite.canvas.getContext("2d")!;
    const data = cx.getImageData(0, 0, sprite.canvas.width, sprite.canvas.height).data;
    alpha = new Uint8ClampedArray(sprite.canvas.width * sprite.canvas.height);
    for (let i = 0; i < alpha.length; i += 1) alpha[i] = data[i * 4 + 3];
    alphaCache.set(key, alpha);
  }

  const i = Math.floor(ly) * sprite.canvas.width + Math.floor(lx);
  return (alpha[i] ?? 0) > 0;
}
