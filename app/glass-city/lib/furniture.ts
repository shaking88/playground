import furnitureFile from "./data/furniture.json";
import heldItems from "./data/held-items.json";
import rigRegistryFile from "./data/rig-registry.json";
import paintRegistryFile from "./data/paint-registry.json";
import { loadImg, src } from "./asset";
import { ALL_ITEMS, ASSET_ORIGIN, partCoords } from "./game-data";
import type { CatalogItem } from "./game-data";
// 가구 리그에는 마스크가 없어 밝기 리컬러만 쓴다. recolorMasked 는 방 바닥용이고
// room-render.ts 가 쓴다 — 여기서 import 하면 안 쓰는 import 가 되어 lint 가 막는다.
import { HOUSE_SPRAY_SLOTS, recolorMasked, tintByLuminance } from "./recolor";
import type { SpriteBox } from "./room";

/** 가구·소품 리그 한 항목. */
export interface FurnitureEntry {
  classNumber: number;
  style: number;
  name: string;
  metadata: string;
  portrait: string;
}

/** rig-registry.json 한 항목. 아바타가 쓰는 머리·장식·몸 리그와 같은 꼴이다(avatar.ts 참고). */
interface RegistryEntry {
  metadata: string;
  atlas: string;
  defaults: number[];
}

const RIGS = furnitureFile.items as Record<string, FurnitureEntry>;
const HELD = (heldItems.items ?? {}) as Record<
  string,
  { classNumber: number; metadata: string }
>;
const REGISTRY = rigRegistryFile.rigs as Record<string, RegistryEntry>;
/** 레지스트리 키의 종류 접두사. 머리·장식·몸 어디서 왔는지 모르니 셋 다 시도한다. */
const REGISTRY_PREFIXES = ["head", "item", "body"] as const;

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

/**
 * 방 바닥에 놓을 수 있는지.
 *
 * 게임에서는 머리든 장식이든 스프레이든 카탈로그의 무엇이든 방바닥에 내려놓을 수
 * 있다(바닥에 놓인 물건을 서버는 종류 가리지 않고 `groundItems` 로 들고, 그중
 * `paintable` 인 것만 집용 스프레이로 칠한다 — 어떤 게 paintable 인지는 서버가
 * 정해서 카탈로그만으로는 모르니 애초에 종류로 거를 수 없다). 그래서 더는 종류로
 * 가리지 않고 카탈로그 아이템이면 전부 놓을 수 있다고 본다.
 */
export function isPlaceable(item: CatalogItem): boolean {
  return item.key !== "";
}

/** 방에 놓을 수 있는 카탈로그 아이템 — 전체 카탈로그. */
export const PLACEABLE_ITEMS: CatalogItem[] = ALL_ITEMS.filter(isPlaceable);

/** rigFor 가 돌려주는 리그 정보. 레지스트리에서 찾으면 atlas·defaults 도 함께 온다. */
export interface RigInfo {
  metadata: string;
  portrait?: string;
  /** 레지스트리 항목의 아틀라스 경로. loadSprite 가 리그 JSON 에 atlas 가 없을 때 쓴다. */
  atlas?: string;
  defaults?: number[];
  /** 어느 소스에서 찾았는지(테스트 리포팅·디버깅용). */
  source: "furniture" | "held" | "registry";
}

/**
 * 아이템의 리그를 찾는다.
 *
 * 순서대로 본다.
 *   1. 가구·소품 레지스트리(furniture.json) — `classNumber:style` 로 가장 많이 맞는다.
 *   2. held-items.json — 풍선(class 902)처럼 손 아이템 쪽에만 있는 것.
 *   3. LITERAL_SKU_COORDS — "얼음 상자"처럼 카탈로그 키가 글자 SKU 그대로라
 *      partCoords 가 좌표를 못 뽑는 아이템의 별명 좌표.
 *   4. rig-registry.json — 아바타가 쓰는 머리·장식·몸 리그. 키에 종류 접두사
 *      (head/item/body)가 붙어 있어 셋 다 시도한다. 머리·장식·스프레이도 이제
 *      방에 놓을 수 있으니 이 레지스트리까지 봐야 리그를 찾을 수 있다.
 *
 * "얼음 상자"처럼 카탈로그 키가 글자 SKU 그대로라 partCoords 가 좌표를 못 뽑는
 * 아이템도 드물게 있다. partCoords 가 null 을 줄 때만 LITERAL_SKU_COORDS 를
 * 봐서, 보통 아이템의 숫자 키가 레지스트리에 없는 경우(추출 누락 등)는 여전히
 * null 로 떨어져 테스트가 잡는다.
 */
export function rigFor(item: CatalogItem): RigInfo | null {
  const c = partCoords(item) ?? LITERAL_SKU_COORDS[item.key];
  if (!c) return null;
  const direct = RIGS[`${c.classNumber}:${c.style}`];
  if (direct) return { ...direct, source: "furniture" };
  const held = HELD[String(c.style)];
  if (held) return { metadata: held.metadata, source: "held" };
  for (const prefix of REGISTRY_PREFIXES) {
    const reg = REGISTRY[`${prefix}:${c.classNumber}:${c.style}`];
    if (reg) return { metadata: reg.metadata, atlas: reg.atlas, defaults: reg.defaults, source: "registry" };
  }
  return null;
}

/**
 * 리그가 전혀 없는 아이템(상품 썸네일만 있는 몇몇)을 위한 fallback 경로.
 *
 * item.image 는 `ASSET_ORIGIN + 상대경로` 꼴이라, 같은 출처 프록시(asset.ts 의
 * src())를 타려면 ASSET_ORIGIN 을 떼어낸 상대경로가 필요하다.
 */
function thumbnailPath(item: CatalogItem): string | null {
  if (!item.image) return null;
  return item.image.startsWith(ASSET_ORIGIN) ? item.image.slice(ASSET_ORIGIN.length) : item.image;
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
  /** 자식이 붙는 자리(frame 이 SLOT_FRAME 일 때만). 방에서는 쓰지 않는다. */
  slot?: number;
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
  /** 내보낼 때 쓴 좌표계 설명. 소품 리그에만 있고, 있으면 아래쪽 기준이다. */
  coordinateSystem?: string;
}

const FLIP_FLAG = 16; // flags 비트: 좌우 반전
const SLOT_FRAME = 65535; // frame 이 이 값이면 그림이 아니라 자식이 붙는 빈 자리

/** 한 파트를 스프라이트 캔버스 어디에 찍을지. */
export interface PartPlacement {
  celIndex: number;
  dx: number;
  dy: number;
  flip: boolean;
}

/**
 * 포즈의 파트들을 그릴 자리로 바꾼다. 캔버스를 안 만지는 순수 계산이다.
 *
 * 리그의 파트 좌표는 **아래쪽 기준**이다 (소품 리그에는 아예
 * `coordinateSystem: "part x/y bottom-origin; …"` 이라고 적혀 있다).
 * 식은 `lib/avatar.ts` 의 `drawRig` 와 같다 — 앵커를 (anchorX, anchorY) 에 두고 보면
 * sx = part.x, sy = pose.h − part.y 이고, 칸은 그 바닥선에서 위로 올라가므로
 * dy 는 sy − cel.h 다.
 *
 * 가구 리그는 파트가 하나뿐이고 그 칸이 포즈 전체를 채워서(cel.h === pose.h)
 * 이 식을 써도 결과가 dy = 0 으로 같다. 그래서 리그 종류를 가리지 않는다.
 */
export function partPlacements(rig: Rig): PartPlacement[] {
  const pose = poseFor(rig);
  if (!pose) return [];
  const out: PartPlacement[] = [];

  for (const part of pose.parts) {
    if (part.frame === SLOT_FRAME) continue; // 자식이 붙는 빈 자리 — 그릴 그림이 없다
    const cel = rig.cels[part.frame];
    if (!cel) continue;
    out.push({
      celIndex: part.frame,
      dx: part.x,
      dy: pose.h - part.y - cel.h,
      flip: (part.flags & FLIP_FLAG) !== 0,
    });
  }
  return out;
}

/**
 * 방 좌표가 놓일 점 — 리그가 들고 있는 앵커를 그대로 쓴다.
 *
 * 한동안 바닥 중앙(pose.w / 2)으로 덮어썼는데, 실제 빌라와 맞춰 보니 그게 틀렸다.
 * 고사리 머리는 리그 앵커가 28 인데 바닥 중앙은 32.5 라 4.5px 밀린다. 잎이 가늘어서
 * 그 정도만 밀려도 실루엣이 크게 어긋난다 — 실제 빌라의 고사리 40개 기준으로
 * 리그 앵커는 IoU 0.50, 바닥 중앙은 0.17 이었다.
 *
 * 좌우로 뒤집은 물건은 앵커도 같이 뒤집힌다.
 */
export function anchorFor(pose: Pose, facing = 0): { anchorX: number; anchorY: number } {
  const anchorX = facing === 1 ? pose.w - pose.anchorX : pose.anchorX;
  return { anchorX, anchorY: pose.anchorY };
}

/**
 * 아틀라스별 팔레트 마스크 — 번들의 paint 레지스트리를 접어 담은 것이다.
 *
 * 게임은 아틀라스마다 마스크 한 장과 기본색 16칸을 들고 있고, 마스크의 R 채널이
 * 가리키는 칸만 스프레이 색으로 바꾼다. 마스크 경로는 거의 전부
 * `<아틀라스>-mask.png` 라서 규칙에서 벗어나는 것만 `m` 으로 적어 뒀다.
 */
const PAINT_ATLASES = paintRegistryFile.atlases as Record<string, { p: number; m?: string }>;
const PAINT_PALETTES = paintRegistryFile.palettes as number[][];

/** 이 아틀라스를 마스크로 칠할 수 있으면 마스크 경로와 기본색을 준다. */
export function paintInfoFor(atlasPath: string): { mask: string; defaults: number[] } | null {
  const e = PAINT_ATLASES[atlasPath];
  if (!e) return null;
  return { mask: e.m ?? atlasPath.replace(/\.png$/, "-mask.png"), defaults: PAINT_PALETTES[e.p] };
}

const rigCache = new Map<string, Promise<Rig>>();
const spriteCache = new Map<string, { canvas: HTMLCanvasElement; box: SpriteBox }>();

function loadRig(path: string): Promise<Rig> {
  let p = rigCache.get(path);
  if (!p) {
    p = fetch(src(path)).then((r) => r.json());
    rigCache.set(path, p);
  }
  return p;
}

/** 캐시 키. 색과 방향이 다르면 다른 스프라이트다. */
function cacheKey(item: CatalogItem, colorMap: number[] | null, facing: number): string {
  return `${item.key}:${facing}:${colorMap?.join(".") ?? ""}`;
}

/**
 * 방에 놓을 때 쓰는 포즈 — 늘 그 상태의 첫 포즈다.
 *
 * 리그에는 방향별 포즈가 네 개 있지만(고사리 머리 normal = [0,3,1,2]) 방에 놓은
 * 물건은 그걸 쓰지 않는다. 꾸미기 창의 방향 조절은 "좌우 뒤집기" 체크박스 하나뿐이고
 * (번들에서 `facing: +!!checked` 로 0/1 만 보낸다), 뒤집기는 다른 방향 그림으로
 * 갈아 끼우는 게 아니라 첫 포즈를 좌우로 되비친다.
 *
 * 실제 빌라의 고사리 40개로 맞춰 보면 차이가 크다 — 되비치면 실루엣 일치도(IoU)가
 * 0.50, 방향 포즈(3번)로 갈아 끼우면 0.26 이다.
 */
function poseFor(rig: Rig): Pose {
  const idx = rig.states?.[0]?.poses?.[0] ?? 0;
  return rig.poses[idx] ?? rig.poses[0];
}

/**
 * 리그가 전혀 없는 아이템을 위한 가짜 리그. 상품 썸네일 이미지 한 장을 통째로
 * 한 칸(cel)짜리 포즈로 삼는다 — 게임 스프라이트가 아니라 상품 썸네일이라
 * 앞뒤·방향 구분 없이 늘 같은 그림이 나온다. 앵커는 바닥 중앙으로 둔다.
 */
function thumbnailRig(w: number, h: number): Rig {
  return {
    cels: [{ x: 0, y: 0, w, h }],
    poses: [{ w, h, anchorX: w / 2, anchorY: h, parts: [{ frame: 0, x: 0, y: 0, flags: 0 }] }],
    states: [],
  };
}

/**
 * 가구 한 개를 캔버스 한 장으로 그려 캐시한다.
 *
 * 색이 있으면 아틀라스를 먼저 리컬러한다. 마스크가 있는 스프라이트는 슬롯만
 * 골라 칠하고, 없으면 밝기 기준으로 칠한다 — 게임의 판정과 같다.
 *
 * 리그가 전혀 없는 아이템(상품 썸네일만 있는 몇몇)은 상품 썸네일을 한 칸짜리
 * 스프라이트로 그린다 — 게임 스프라이트가 아니라 상품 썸네일이라는 점만 다르다.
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
  let rig: Rig;
  let atlas: HTMLImageElement;
  let atlasPath: string | null = null;

  if (entry) {
    const fetchedRig = await loadRig(entry.metadata);
    // 아틀라스 경로는 리그 JSON 안(가구 리그)이나 레지스트리 항목(머리·장식·몸)에
    // 있다. 레지스트리 항목은 portrait 가 없고 atlas 로 들고 있다 — avatar.ts 와
    // 같은 자리에서 같은 값을 읽는다.
    const path = fetchedRig.atlas ?? entry.atlas ?? entry.portrait;
    if (!path) throw new Error(`${item.name} 의 아틀라스 경로가 없음`);
    rig = fetchedRig;
    atlasPath = path;
    atlas = await loadImg(src(path));
  } else {
    // 리그가 전혀 없는 아이템. 상품 썸네일(CatalogItem.image)로 대신한다 —
    // 게임 스프라이트가 아니라 상품 썸네일이라는 뜻이다.
    const path = thumbnailPath(item);
    if (!path) throw new Error(`${item.name} 의 리그도 썸네일도 없음`);
    const img = await loadImg(src(path));
    rig = thumbnailRig(img.width, img.height);
    atlas = img;
  }

  // 색이 있으면 아틀라스를 먼저 칠한다. 게임과 같은 갈림길이다 — 팔레트 마스크가
  // 있으면 마스크가 가리키는 칸만 colorMap 의 같은 칸으로 바꾸고, 없으면 밝기로
  // 칠한다. 머리·장식·가구는 거의 다 마스크가 있어서 이쪽이 기본 경로다.
  // 밝기 경로는 마스크를 못 찾은 아이템에만 남는 대비책이고, 그때는 집용
  // 스프레이라 16칸 전체를 그라데이션으로 쓴다.
  let painted: CanvasImageSource = atlas;
  if (colorMap) {
    const paint = atlasPath ? paintInfoFor(atlasPath) : null;
    if (paint) {
      const mask = await loadImg(src(paint.mask));
      const slotColor = new Map<number, number[]>();
      for (let s = 0; s < 16; s += 1) slotColor.set(s, colorMap);
      painted = recolorMasked(atlas, mask, slotColor, paint.defaults);
    } else {
      painted = tintByLuminance(atlas, colorMap, HOUSE_SPRAY_SLOTS);
    }
  }

  const pose = poseFor(rig);
  let canvas = document.createElement("canvas");
  canvas.width = pose.w;
  canvas.height = pose.h;
  let cx = canvas.getContext("2d")!;
  cx.imageSmoothingEnabled = false;

  for (const { celIndex, dx, dy, flip } of partPlacements(rig)) {
    const cel = rig.cels[celIndex];
    cx.save();
    if (flip) {
      cx.translate(dx + cel.w, dy);
      cx.scale(-1, 1);
      cx.drawImage(painted, cel.x, cel.y, cel.w, cel.h, 0, 0, cel.w, cel.h);
    } else {
      cx.drawImage(painted, cel.x, cel.y, cel.w, cel.h, dx, dy, cel.w, cel.h);
    }
    cx.restore();
  }

  // 좌우 뒤집기는 그린 결과를 통째로 되비친다 — 방향별 포즈로 갈아 끼우지 않는다.
  if (facing === 1) {
    const flipped = document.createElement("canvas");
    flipped.width = pose.w;
    flipped.height = pose.h;
    const fx = flipped.getContext("2d")!;
    fx.imageSmoothingEnabled = false;
    fx.translate(pose.w, 0);
    fx.scale(-1, 1);
    fx.drawImage(canvas, 0, 0);
    canvas = flipped;
    cx = fx;
  }
  void cx;

  const { anchorX, anchorY } = anchorFor(pose, facing);
  const made = {
    canvas,
    box: { w: pose.w, h: pose.h, anchorX: Math.round(anchorX), anchorY },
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
