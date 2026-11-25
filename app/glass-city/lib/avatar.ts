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
 * 게임 offers 의 `anchor` 값이 곧 머리 슬롯이다(모자 0, 안경 1, 귀걸이·목걸이 2).
 * 목걸이·스카프는 턱 슬롯(2)에 걸려 가슴으로 늘어진다. 데이터가 있으면 그걸 쓰고,
 * 없으면 이름으로 짐작한다.
 */
export function accessoryHeadSlot(style: number, name: string): number {
  const known = KNOWN_SLOTS[String(style)];
  if (known) return Math.min(known.anchor, 2);
  if (/목걸이|펜던트|넥타이|나비넥타이|목도리|스카프|초커/.test(name)) return 2; // 턱→가슴
  if (/안경|선글라스|고글|담배/.test(name)) return 1; // 눈
  if (/귀걸이|이어링/.test(name)) return 2; // 귀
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

interface Loaded {
  rig: Rig;
  atlas: HTMLImageElement;
}

async function loadPart(entry: RigEntry): Promise<Loaded> {
  const [rig, atlas] = await Promise.all([loadRig(entry.metadata), loadImg(src(entry.atlas))]);
  return { rig, atlas };
}

/** 손 아이템은 아틀라스 경로가 레지스트리가 아니라 리그 JSON 안에 있다. */
async function loadHeld(metadata: string): Promise<Loaded | null> {
  const rig = await loadRig(metadata);
  if (!rig.atlas) return null;
  const atlas = await loadImg(src(rig.atlas));
  return { rig, atlas };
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
}

export interface RenderOptions {
  head?: { classNumber: number; style: number } | null;
  body?: { classNumber: number; style: number } | null;
  accessories?: RenderAccessory[];
  /** 손에 든 아이템(style). 몸의 손 슬롯에 걸린다. */
  held?: { style: number } | null;
  scale?: number;
}

export interface RenderResult {
  ok: boolean;
  /** 렌더에 성공했는지(몸이라도 그려졌는지). */
  drewBody: boolean;
  drewHead: boolean;
}

/**
 * canvas 에 정면 아바타를 그린다.
 *
 * 몸을 먼저 그리고, 몸의 slot 1(목)에 머리를 얹는다. 둘 중 하나만 있어도 그린다.
 * 리그를 못 찾으면 그 부위는 건너뛴다.
 */
export async function renderAvatar(
  canvas: HTMLCanvasElement,
  opts: RenderOptions,
): Promise<RenderResult> {
  const scale = opts.scale ?? 3;
  const result: RenderResult = { ok: false, drewBody: false, drewHead: false };

  const bodyEntry = opts.body ? resolve("body", opts.body.classNumber, opts.body.style) : null;
  const headEntry = opts.head ? resolve("head", opts.head.classNumber, opts.head.style) : null;
  if (!bodyEntry && !headEntry) return result;

  // 장식은 머리가 있을 때만 (머리 슬롯에 붙는다).
  const accEntries = headEntry
    ? (opts.accessories ?? [])
        .map((a) => ({ a, entry: REGISTRY[`item:${a.classNumber}:${a.style}`] }))
        .filter((x) => x.entry)
    : [];

  const heldMeta = opts.held ? HELD[String(opts.held.style)]?.metadata : undefined;

  const [body, head, held, ...accs] = await Promise.all([
    bodyEntry ? loadPart(bodyEntry) : Promise.resolve(null),
    headEntry ? loadPart(headEntry) : Promise.resolve(null),
    heldMeta ? loadHeld(heldMeta) : Promise.resolve(null),
    ...accEntries.map((x) => loadPart(x.entry!)),
  ]);

  // 캔버스 크기: 몸 기준. 위쪽은 모자·장식이 들어가도록 여백을 둔다.
  const boxW = 92;
  const boxH = 200; // 위쪽에 모자·장식 여백 포함
  canvas.width = boxW * scale;
  canvas.height = boxH * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return result;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);

  const ax = boxW / 2;
  const ay = boxH - 8; // 발이 바닥 가까이

  // 정면(facing 0) 포즈.
  const frontPose = (rig: Rig) => rig.states[0]?.poses[0] ?? 0;

  // 머리를 얹고, 장식을 머리 슬롯에 건다(게임과 같은 anchor-at-slot 방식).
  // 모자 0 정수리 / 안경 1 눈 / 귀걸이·목걸이 2 턱. 목걸이·스카프는 턱에서 가슴으로 늘어진다.
  const placeAccessories = (headSlots: Record<number, { x: number; y: number }>) => {
    accEntries.forEach((x, i) => {
      const acc = accs[i];
      if (!acc) return;
      const target = headSlots[x.a.headSlot] ?? headSlots[0];
      if (target) drawRig(ctx, acc, frontPose(acc.rig), target.x, target.y);
    });
  };

  if (body) {
    const slots = drawRig(ctx, body, frontPose(body.rig), ax, ay);
    result.drewBody = true;
    const neck = slots[1] ?? null; // 몸의 slot 1 = 머리 자리
    if (head && neck) {
      const headSlots = drawRig(ctx, head, frontPose(head.rig), neck.x, neck.y);
      result.drewHead = true;
      placeAccessories(headSlots);
    }
    // 손에 든 아이템 — 몸의 손 슬롯(0)에 건다.
    const hand = slots[0];
    if (held && hand) drawRig(ctx, held, frontPose(held.rig), hand.x, hand.y);
  } else if (head) {
    const headSlots = drawRig(ctx, head, frontPose(head.rig), ax, ay - 90);
    result.drewHead = true;
    placeAccessories(headSlots);
  }

  result.ok = result.drewBody || result.drewHead;
  return result;
}

/** 이 아이템을 아바타로 그릴 수 있는지(리그가 있는지). */
export function canRenderPart(kind: "head" | "body", classNumber: number, style: number): boolean {
  return resolve(kind, classNumber, style) !== null;
}
