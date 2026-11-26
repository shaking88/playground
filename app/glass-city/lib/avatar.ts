import rigRegistry from "./data/rig-registry.json";
import accessorySlots from "./data/accessory-slots.json";
import heldItems from "./data/held-items.json";
import type { CatalogItem } from "./game-data";

const HELD = (heldItems.items ?? {}) as Record<string, { classNumber: number; metadata: string }>;

/** 손에 들 수 있는 아이템인지(물건·수납·종이·주사위). */
export function isHoldable(item: CatalogItem): boolean {
  const m = /^(?:\d+|bundle|stock):(\d+):/.exec(item.key);
  return m !== null && HELD[m[1]] !== undefined;
}

const KNOWN_SLOTS = (accessorySlots.known ?? {}) as Record<
  string,
  { wear_slot: number; anchor: number }
>;

/**
 * 장식이 머리의 어느 슬롯(0 정수리 · 1 눈 · 2 턱 아래)에 붙는지.
 *
 * 게임의 `anchor` 값은 들쭉날쭉하지만(같은 귀걸이도 1/2 섞임) `wear_slot` 은 일관된다:
 * 0 모자 · 1 안경 · 2 귀걸이 · 3 목걸이. 이를 머리 슬롯 0/1/1/2 로 매핑한다
 * (안경·귀걸이는 눈 높이, 목걸이는 턱→가슴). 데이터가 없으면 이름으로 짐작한다.
 */
export function accessoryHeadSlot(style: number, name: string): number {
  const known = KNOWN_SLOTS[String(style)];
  if (known) {
    if (known.wear_slot === 0) return 0; // 모자·머리
    if (known.wear_slot === 3) return 2; // 목걸이 → 턱→가슴
    return 1; // 안경·귀걸이 → 눈 높이
  }
  if (/목걸이|펜던트|넥타이|나비넥타이|목도리|스카프|초커/.test(name)) return 2; // 턱→가슴
  if (/안경|선글라스|고글|담배|마스크|귀걸이|이어링/.test(name)) return 1; // 눈·귀
  return 0; // 모자·가발·왕관·머리띠·핀·뿔 등은 정수리
}

// 리그·스프라이트는 CORS 가 막혀 있어 같은 출처 프록시로 받는다. (route.ts 참고)
const PROXY = "/glass-city/asset";
const src = (path: string) => PROXY + (path.startsWith("/") ? path : "/" + path);

/** 아이템 키에서 classNumber·style 을 뽑는다. 종류별 기본 classNumber 로 보정. */
export function partCoords(
  item: CatalogItem,
): { classNumber: number; style: number } | null {
  const m = /^(\d+):(\d+):/.exec(item.key);
  if (m) return { classNumber: Number(m[1]), style: Number(m[2]) };
  // bundle:/stock: 형식은 style 만 있다. 종류로 classNumber 를 메운다.
  const m2 = /^(?:bundle|stock):(\d+):/.exec(item.key);
  if (m2) {
    const cn = item.kind === "head" ? 8 : item.kind === "body" ? 3 : null;
    if (cn !== null) return { classNumber: cn, style: Number(m2[1]) };
  }
  return null;
}

/**
 * 아바타 렌더러.
 *
 * 게임의 리그(rig) 데이터로 몸·머리 스프라이트를 겹쳐 정면 아바타를 그린다.
 * 각 부위는 아틀라스(cels.png) 안의 조각(cel)들로 이뤄지고, 포즈가 그 조각을 어디에
 * 놓을지 정한다. 몸의 slot 1 에 머리의 앵커를 맞추면 목 위에 머리가 얹힌다.
 */

interface RigEntry {
  metadata: string; // 리그 JSON 경로
  atlas: string; // cels.png 경로
  defaults: number[];
}

const REGISTRY = rigRegistry.rigs as Record<string, RigEntry>;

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
  atlas?: string; // 손 아이템 리그는 아틀라스 경로를 안에 들고 있다
}

const SLOT_FLAG = 65535; // frame 값이 이것이면 자식이 붙는 슬롯
const FLIP_FLAG = 16; // flags 비트: 좌우 반전

const rigCache = new Map<string, Promise<Rig>>();
const imgCache = new Map<string, Promise<HTMLImageElement>>();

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

/** style·classNumber 로 레지스트리 키를 찾는다(종류 지정). */
function resolve(kind: "head" | "body", classNumber: number, style: number): RigEntry | null {
  return REGISTRY[`${kind}:${classNumber}:${style}`] ?? null;
}

/**
 * 머리 팔레트 부위별 슬롯.
 * 0~9 피부(갈색→살구), 10~14 머리카락(검정→회색), 15 눈+외곽선(네이비).
 * 눈은 외곽선과 한 칸이라 따로 색을 못 고른다 → 스프레이 대상에서 뺀다.
 */
const HEAD_PART_SLOTS = {
  hair: [10, 11, 12, 13, 14],
  skin: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
} as const;
export type HeadPart = keyof typeof HEAD_PART_SLOTS;

/** 장식 리컬러는 외곽선(15)만 빼고 전부 칠한다. */
const ACC_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

/** 몸 팔레트 부위별 슬롯(0~4 하의, 5~9 피부, 10~14 상의). */
const BODY_PART_SLOTS = {
  bottom: [0, 1, 2, 3, 4],
  skin: [5, 6, 7, 8, 9],
  top: [10, 11, 12, 13, 14],
} as const;

export type BodyPart = keyof typeof BODY_PART_SLOTS;

/**
 * 이 머리가 스프레이 색을 입힐 수 있는지(리컬러 마스크가 있는지).
 *
 * patch·jp 세트만 cels-mask.png 를 갖는다. 그 외(attachment·기본 2002)는 마스크가
 * 없어 깔끔한 리컬러가 안 된다.
 */
export function headSupportsSpray(classNumber: number, style: number): boolean {
  const entry = resolve("head", classNumber, style);
  return !!entry && /appearance-(2002-patch|jp)/.test(entry.atlas);
}

/** 이 장식이 스프레이 색을 입힐 수 있는지(리컬러 마스크가 있는지). */
export function accessorySupportsSpray(classNumber: number, style: number): boolean {
  const entry = REGISTRY[`item:${classNumber}:${style}`];
  return !!entry && /appearance-(2002-patch|jp)/.test(entry.atlas);
}

/** 이 몸이 색-매칭 리컬러를 할 수 있는지(기본 팔레트가 있는지). 동물·미니 몸은 없다. */
export function bodySupportsSpray(classNumber: number, style: number): boolean {
  const entry = resolve("body", classNumber, style);
  return !!entry && entry.defaults.length > 0;
}

interface Loaded {
  rig: Rig;
  atlas: CanvasImageSource;
}

/**
 * 마스크로 정해진 슬롯만 스프레이 colorMap 으로 다시 칠한 아틀라스를 만든다.
 * slotColor: 슬롯 → 그 슬롯에 쓸 colorMap(16칸). 들어있는 슬롯만 칠한다.
 */
function recolorMasked(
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

/** 머리 부위별 스프레이 → 슬롯별 colorMap 지도. */
function headSlotColor(sprays?: Partial<Record<HeadPart, number[]>> | null): Map<number, number[]> {
  const m = new Map<number, number[]>();
  if (sprays) {
    for (const part of ["hair", "skin"] as HeadPart[]) {
      const cm = sprays[part];
      if (cm) for (const s of HEAD_PART_SLOTS[part]) m.set(s, cm);
    }
  }
  return m;
}

/** 장식 스프레이(한 색) → 슬롯별 colorMap 지도. */
function accSlotColor(spray?: number[] | null): Map<number, number[]> {
  const m = new Map<number, number[]>();
  if (spray) for (const s of ACC_SLOTS) m.set(s, spray);
  return m;
}

async function loadPart(entry: RigEntry, slotColor?: Map<number, number[]> | null): Promise<Loaded> {
  const [rig, atlas] = await Promise.all([loadRig(entry.metadata), loadImg(src(entry.atlas))]);
  // 칠할 슬롯이 있고 마스크가 있으면 그 부위를 다시 칠한다.
  if (slotColor && slotColor.size > 0 && /appearance-(2002-patch|jp)/.test(entry.atlas)) {
    try {
      const mask = await loadImg(src(entry.atlas.replace("cels.png", "cels-mask.png")));
      return { rig, atlas: recolorMasked(atlas, mask, slotColor, entry.defaults) };
    } catch {
      /* 마스크 로드 실패 시 원본으로 */
    }
  }
  return { rig, atlas };
}

/**
 * 마스크 없이 색-매칭으로 부위를 칠한다(몸 전용).
 *
 * 몸은 리컬러 마스크가 없다. 대신 각 픽셀을 기본 팔레트 색 중 가장 가까운 것에
 * 맞춰 어느 슬롯(=부위)인지 알아내고, 목표 부위면 명암을 보존한 채 칠한다. 상의·하의·
 * 피부가 서로 다른 색 계열이라 이 방법으로 충분히 갈린다.
 */
const MATCH_MAX_DIST = 2600; // 팔레트 색과 너무 멀면(경계 번짐) 건드리지 않는다

async function loadBody(
  entry: RigEntry,
  sprays: Partial<Record<BodyPart, number[]>>,
): Promise<Loaded> {
  const [rig, atlas] = await Promise.all([loadRig(entry.metadata), loadImg(src(entry.atlas))]);
  const parts = Object.entries(sprays).filter(([, cm]) => cm) as [BodyPart, number[]][];
  if (parts.length === 0) return { rig, atlas };

  // 슬롯 → 목표 colorMap
  const target = new Map<number, number[]>();
  for (const [part, cm] of parts) for (const slot of BODY_PART_SLOTS[part]) target.set(slot, cm);

  const defs = entry.defaults;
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
    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < defs.length; i += 1) {
      const c = defs[i];
      const dr = d[o] - ((c >>> 16) & 255);
      const dg = d[o + 1] - ((c >>> 8) & 255);
      const db = d[o + 2] - (c & 255);
      const dist = dr * dr + dg * dg + db * db;
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    const cm = target.get(best);
    if (!cm || bestDist > MATCH_MAX_DIST) continue;
    const c = cm[best];
    if (c == null) continue;
    const l = defs[best];
    const ratio = lum(d[o], d[o + 1], d[o + 2]) / Math.max(1, lum(l >>> 16, (l >>> 8) & 255, l & 255));
    d[o] = Math.min(255, Math.round(((c >>> 16) & 255) * ratio));
    d[o + 1] = Math.min(255, Math.round(((c >>> 8) & 255) * ratio));
    d[o + 2] = Math.min(255, Math.round((c & 255) * ratio));
  }
  cx.putImageData(img, 0, 0);
  return { rig, atlas: cv };
}

/** 스프레이 colorMap 에서 밝기순(어두움→밝음) 색 그라데이션을 뽑는다. */
function sprayGradient(colorMap: number[]): number[] {
  const lum = (c: number) => 0.2126 * ((c >>> 16) & 255) + 0.7152 * ((c >>> 8) & 255) + 0.0722 * (c & 255);
  const pick = [10, 11, 12, 13, 14].map((i) => colorMap[i]).filter((c): c is number => c != null);
  const base = pick.length ? pick : colorMap.filter((c): c is number => c != null);
  return [...base].sort((a, b) => lum(a) - lum(b));
}

/** 밝기 t(0~1)에 해당하는 그라데이션 색을 선형보간으로 고른다. */
function sampleGradient(grad: number[], t: number): number {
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
function tintByLuminance(atlas: HTMLImageElement, spray: number[]): HTMLCanvasElement {
  const grad = sprayGradient(spray);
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

/** 손 아이템은 아틀라스 경로가 레지스트리가 아니라 리그 JSON 안에 있다. */
async function loadHeld(metadata: string, spray?: number[] | null): Promise<Loaded | null> {
  const rig = await loadRig(metadata);
  if (!rig.atlas) return null;
  const atlas = await loadImg(src(rig.atlas));
  if (!spray) return { rig, atlas };
  return { rig, atlas: tintByLuminance(atlas, spray) };
}

/** 한 리그의 pose 를 ctx 에 그린다. 앵커가 (ax, ay) 에 오도록. 슬롯 위치를 돌려준다. */
function drawRig(
  ctx: CanvasRenderingContext2D,
  loaded: Loaded,
  poseIdx: number,
  ax: number,
  ay: number,
): Record<number, { x: number; y: number }> {
  const pose = loaded.rig.poses[poseIdx];
  const slots: Record<number, { x: number; y: number }> = {};
  if (!pose) return slots;

  for (const part of pose.parts) {
    const flip = (part.flags & FLIP_FLAG) !== 0;
    const sx = ax + (part.x - pose.anchorX);
    const sy = ay + (pose.h - part.y - pose.anchorY);
    if (part.frame === SLOT_FLAG) {
      if (part.slot !== undefined) slots[part.slot] = { x: sx, y: sy };
      continue;
    }
    const cel = loaded.rig.cels[part.frame];
    if (!cel) continue;
    const dx = sx;
    const dy = sy - cel.h;
    ctx.save();
    if (flip) {
      ctx.translate(dx + cel.w, dy);
      ctx.scale(-1, 1);
      ctx.drawImage(loaded.atlas, cel.x, cel.y, cel.w, cel.h, 0, 0, cel.w, cel.h);
    } else {
      ctx.drawImage(loaded.atlas, cel.x, cel.y, cel.w, cel.h, dx, dy, cel.w, cel.h);
    }
    ctx.restore();
  }
  return slots;
}

export interface RenderAccessory {
  classNumber: number;
  style: number;
  headSlot: number; // 머리 슬롯 0 정수리 / 1 눈 / 2 턱
  spray?: number[] | null; // 장식 스프레이 색(colorMap 16칸)
}

export interface RenderOptions {
  head?: { classNumber: number; style: number } | null;
  body?: { classNumber: number; style: number } | null;
  accessories?: RenderAccessory[];
  /** 손에 든 아이템(style). 몸의 손 슬롯에 걸린다. */
  held?: { style: number } | null;
  /** 손 아이템 스프레이 색(colorMap 16칸). 밝기 기준으로 칠한다. */
  heldSpray?: number[] | null;
  /** 머리 부위별 스프레이 색(머리카락·피부). 마스크 있는 머리면 칠한다. */
  headSprays?: Partial<Record<HeadPart, number[]>> | null;
  /** 몸 부위별 스프레이 색(상의·하의·피부). 색-매칭으로 칠한다. */
  bodySprays?: Partial<Record<BodyPart, number[]>> | null;
  scale?: number;
}

export interface RenderResult {
  ok: boolean;
  /** 렌더에 성공했는지(몸이라도 그려졌는지). */
  drewBody: boolean;
  drewHead: boolean;
}

/** 방향(facing): 0 앞 · 1 오른쪽 · 2 뒤 · 3 왼쪽 (게임 facingNames 순서). */
export const FACINGS = ["앞", "오른쪽", "뒤", "왼쪽"] as const;

/** 한 동작(가만히·걷기·제스처). 방향별 프레임(포즈 인덱스) 목록을 들고 있다. */
export interface AvatarAction {
  id: string;
  label: string;
  loop: boolean;
  /** [facing][frame] = 포즈 인덱스. */
  framesByFacing: number[][];
}

/** 로드된 아바타(아틀라스·리그 + 동작·표정 정보). 프레임마다 다시 그릴 때 재사용한다. */
export interface LoadedAvatar {
  body: Loaded | null;
  head: Loaded | null;
  held: Loaded | null;
  accs: (Loaded | null)[];
  accMeta: RenderAccessory[];
  actions: AvatarAction[];
  moods: { idx: number; label: string }[];
  frameDurationMs: number;
  ok: boolean;
}

interface BodyMeta {
  frameDurationMs?: number;
  animations?: {
    idle?: number[];
    walk?: { frames: number[]; loop?: boolean }[];
    gestures?: Record<string, { frames: number[]; loop?: boolean }[]>;
  };
}

const metaCache = new Map<string, Promise<BodyMeta | null>>();

/** 몸 메타(동작 시퀀스)를 받는다. rig 경로에서 /rigs/ 를 빼면 메타 경로다. */
function loadBodyMeta(rigMetaPath: string): Promise<BodyMeta | null> {
  const metaPath = rigMetaPath.replace("/rigs/", "/");
  if (metaPath === rigMetaPath) return Promise.resolve(null);
  let p = metaCache.get(metaPath);
  if (!p) {
    p = fetch(src(metaPath))
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    metaCache.set(metaPath, p);
  }
  return p;
}

/** state·facing 으로 포즈 인덱스를 고른다. 포즈가 모자라면 앞(0)으로 되돌린다. */
function poseFor(rig: Rig, stateIdx: number, facing: number): number {
  const st = rig.states[stateIdx] ?? rig.states[0];
  if (!st) return 0;
  return st.poses[facing] ?? st.poses[0] ?? 0;
}

const MOOD_LABELS: Record<string, string> = {
  normal: "보통",
  neutral: "보통",
  glad: "웃음",
  happy: "웃음",
  sad: "슬픔",
  mad: "성냄",
};

const GESTURE_LABELS: Record<string, string> = {
  jump_up: "점프",
  stomp_internal_leg: "발 구르기",
  "61451": "손인사",
  "61452": "인사",
  "61453": "반신반의",
  "61455": "소개",
};
// UI 에 보여줄 동작 순서(없는 건 건너뜀).
const ACTION_ORDER = ["idle", "walk", "g_jump_up", "g_61451", "g_61452", "g_61453", "g_61455", "g_stomp_internal_leg"];

/** 몸 메타에서 동작 목록(가만히·걷기·제스처)을 만든다. */
function buildActions(meta: BodyMeta | null, bodyRig: Rig | null): AvatarAction[] {
  const facings = [0, 1, 2, 3];
  const idlePer = facings.map((f) => [bodyRig ? poseFor(bodyRig, 0, f) : 0]);
  const list: AvatarAction[] = [{ id: "idle", label: "가만히", loop: true, framesByFacing: idlePer }];
  const anim = meta?.animations;
  if (anim?.walk) {
    list.push({
      id: "walk",
      label: "걷기",
      loop: true,
      framesByFacing: facings.map((f) => anim.walk![f]?.frames ?? idlePer[f]),
    });
  }
  if (anim?.gestures) {
    for (const [gid, perFacing] of Object.entries(anim.gestures)) {
      list.push({
        id: "g_" + gid,
        label: GESTURE_LABELS[gid] ?? gid,
        loop: !!perFacing[0]?.loop,
        framesByFacing: facings.map((f) => perFacing[f]?.frames ?? idlePer[f]),
      });
    }
  }
  return list.sort((a, b) => {
    const ia = ACTION_ORDER.indexOf(a.id);
    const ib = ACTION_ORDER.indexOf(b.id);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
}

/** 아바타를 한 번 로드한다(아틀라스·리그 + 동작·표정). 프레임 그리기는 drawAvatarFrame 로. */
export async function loadAvatar(opts: RenderOptions): Promise<LoadedAvatar> {
  const empty: LoadedAvatar = {
    body: null, head: null, held: null, accs: [], accMeta: [],
    actions: [], moods: [], frameDurationMs: 175, ok: false,
  };
  const bodyEntry = opts.body ? resolve("body", opts.body.classNumber, opts.body.style) : null;
  const headEntry = opts.head ? resolve("head", opts.head.classNumber, opts.head.style) : null;
  if (!bodyEntry && !headEntry) return empty;

  const accEntries = headEntry
    ? (opts.accessories ?? [])
        .map((a) => ({ a, entry: REGISTRY[`item:${a.classNumber}:${a.style}`] }))
        .filter((x) => x.entry)
    : [];
  const heldMeta = opts.held ? HELD[String(opts.held.style)]?.metadata : undefined;
  const bodySprays = opts.bodySprays ?? {};

  const [body, head, held, meta, ...accs] = await Promise.all([
    bodyEntry ? loadBody(bodyEntry, bodySprays) : Promise.resolve(null),
    headEntry ? loadPart(headEntry, headSlotColor(opts.headSprays)) : Promise.resolve(null),
    heldMeta ? loadHeld(heldMeta, opts.heldSpray) : Promise.resolve(null),
    bodyEntry ? loadBodyMeta(bodyEntry.metadata) : Promise.resolve(null),
    ...accEntries.map((x) => loadPart(x.entry!, accSlotColor(x.a.spray))),
  ]);

  const moods = (head?.rig.states ?? []).map((s, i) => ({
    idx: i,
    label: MOOD_LABELS[s.name] ?? s.name,
  }));
  // 중복 라벨(같은 표정 여러 state) 정리: 처음 나온 것만.
  const seen = new Set<string>();
  const uniqMoods = moods.filter((m) => (seen.has(m.label) ? false : (seen.add(m.label), true)));

  return {
    body, head, held,
    accs: accs as (Loaded | null)[],
    accMeta: accEntries.map((x) => x.a),
    actions: buildActions(meta, body?.rig ?? null),
    moods: uniqMoods.length ? uniqMoods : [{ idx: 0, label: "보통" }],
    frameDurationMs: meta?.frameDurationMs ?? 175,
    ok: !!(body || head),
  };
}

/** 로드된 아바타의 한 프레임을 그린다(방향·표정·몸 포즈 지정). */
export function drawAvatarFrame(
  canvas: HTMLCanvasElement,
  la: LoadedAvatar,
  view: { facing?: number; mood?: number; bodyPose?: number },
  scale = 1,
): RenderResult {
  const result: RenderResult = { ok: false, drewBody: false, drewHead: false };
  const facing = view.facing ?? 0;
  const mood = view.mood ?? 0;

  const boxW = 92;
  const boxH = 200;
  canvas.width = boxW * scale;
  canvas.height = boxH * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return result;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);

  const ax = boxW / 2;
  const ay = boxH - 8;

  const placeAccessories = (headSlots: Record<number, { x: number; y: number }>) => {
    la.accMeta.forEach((a, i) => {
      const acc = la.accs[i];
      if (!acc) return;
      const target = headSlots[a.headSlot] ?? headSlots[0];
      if (target) drawRig(ctx, acc, poseFor(acc.rig, 0, facing), target.x, target.y);
    });
  };

  if (la.body) {
    const bodyPose = view.bodyPose ?? poseFor(la.body.rig, 0, facing);
    const slots = drawRig(ctx, la.body, bodyPose, ax, ay);
    result.drewBody = true;
    const neck = slots[1] ?? null;
    if (la.head && neck) {
      const headSlots = drawRig(ctx, la.head, poseFor(la.head.rig, mood, facing), neck.x, neck.y);
      result.drewHead = true;
      placeAccessories(headSlots);
    }
    const hand = slots[0];
    if (la.held && hand) drawRig(ctx, la.held, poseFor(la.held.rig, 0, facing), hand.x, hand.y);
  } else if (la.head) {
    const headSlots = drawRig(ctx, la.head, poseFor(la.head.rig, mood, facing), ax, ay - 90);
    result.drewHead = true;
    placeAccessories(headSlots);
  }

  result.ok = result.drewBody || result.drewHead;
  return result;
}

/**
 * canvas 에 정면 아바타를 한 번 그린다(정적). 애니메이션은 loadAvatar + drawAvatarFrame 사용.
 */
export async function renderAvatar(
  canvas: HTMLCanvasElement,
  opts: RenderOptions,
): Promise<RenderResult> {
  const la = await loadAvatar(opts);
  if (!la.ok) return { ok: false, drewBody: false, drewHead: false };
  return drawAvatarFrame(canvas, la, { facing: 0, mood: 0 }, opts.scale ?? 3);
}

/** 이 아이템을 아바타로 그릴 수 있는지(리그가 있는지). */
export function canRenderPart(kind: "head" | "body", classNumber: number, style: number): boolean {
  return resolve(kind, classNumber, style) !== null;
}
