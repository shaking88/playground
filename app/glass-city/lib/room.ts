/**
 * 빌라 방의 좌표계와 배치 계산.
 *
 * 이 파일에는 DOM 을 만지는 코드를 두지 않는다. 캔버스에 실제로 그리는 일은
 * furniture.ts 와 RoomBuilder.tsx 가 하고, 여기서는 좌표·정렬·히트테스트처럼
 * 테스트할 수 있는 계산만 다룬다.
 */

/**
 * 게임의 배치 한계.
 *
 * 번들의 `Ze = [[-N.width, 2*N.width], [0, 512], [Ge, P]]` 와 같다
 * (`N.width = 512`, `P = 2 * N.height = 576`, `Ge = -P`). 꾸미기 창의 숫자
 * 입력칸은 이 범위를 그대로 받는다 — 화면 밖이나 바닥 아래로도 놓을 수 있고,
 * 실제로 게임의 빌라에는 높이가 음수인 배치가 있다.
 */
export const BOUNDS = {
  x: [-512, 1024],
  y: [0, 512],
  z: [-576, 576],
} as const;

/**
 * 끌어서 옮길 때만 쓰는 좁은 한계.
 *
 * 번들의 `We()` 가 마우스 좌표를 이 범위로 자른다. 숫자칸으로는 더 넓게 갈 수
 * 있는데 드래그로는 못 가는 자리가 생기는 것이라, 한계가 둘인 게 맞다.
 */
export const DRAG_BOUNDS = {
  x: [14, 498],
  y: [20, 500],
} as const;

/** 장면 크기. 게임의 "장면 크기 · 원본" 과 같다(번들 `N = {width:512, height:288}`). */
export const CANVAS_W = 512;
export const CANVAS_H = 288;

/**
 * 앞뒤 0 이 놓이는 화면 y. 번들은 960x540 캔버스에서 330 을 쓰고, 배율이
 * 1.875 이므로 장면 좌표로는 330 / 1.875 = 176 이다.
 *
 * 바닥 **그림**이 시작하는 줄(FLOOR_IMG_TOP = 202)과는 다른 값이다. 둘을 같은
 * 값으로 두면 가구가 실제보다 아래로 내려간다.
 */
export const DEPTH_ORIGIN = 176;

/** 앞뒤 1 당 내려가는 화면 px. 번들의 `(173/512) / 1.875` 와 같다. */
export const DEPTH_PER_Y = 173 / 512 / 1.875;

/**
 * 바닥 그림이 시작하는 화면 y.
 *
 * 빌라 배경 `villa-floor` 의 rect 가 [-128, 202, 640, 157] 이다. 실제 게임
 * 화면에서 벽/바닥 경계를 재도 202 로 나온다.
 */
export const FLOOR_IMG_TOP = 202;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Math.round(v)));
}

export function clampX(x: number): number {
  return clamp(x, BOUNDS.x[0], BOUNDS.x[1]);
}

export function clampY(y: number): number {
  return clamp(y, BOUNDS.y[0], BOUNDS.y[1]);
}

export function clampZ(z: number): number {
  return clamp(z, BOUNDS.z[0], BOUNDS.z[1]);
}

/** 끌어 옮길 때의 좌우 한계. 숫자칸(clampX)보다 좁다. */
export function clampDragX(x: number): number {
  return clamp(x, DRAG_BOUNDS.x[0], DRAG_BOUNDS.x[1]);
}

/** 끌어 옮길 때의 앞뒤 한계. 숫자칸(clampY)보다 좁다. */
export function clampDragY(y: number): number {
  return clamp(y, DRAG_BOUNDS.y[0], DRAG_BOUNDS.y[1]);
}

/** 방에 놓은 가구 한 개. */
export interface Placement {
  /** 배치 인스턴스 고유 id. 같은 가구를 여러 개 놓을 수 있다. */
  id: string;
  /** 카탈로그 아이템 키(game-data 의 CatalogItem.key). */
  itemKey: string;
  /** 방 좌표 좌우. */
  x: number;
  /** 방 좌표 앞뒤. 클수록 앞(화면 아래). */
  y: number;
  /** 높이. 클수록 화면에서 위로 올라간다(게임 꾸미기의 "높이"). */
  z: number;
  /**
   * 쌓이는 순서. 앞뒤보다 먼저 보며, 클수록 앞(위)에 그린다. 기본값 0.
   * 게임은 앞뒤로만 순서를 정해서 겹친 가구의 위아래를 직접 고를 수 없다.
   * 여기서는 "맨 앞으로 / 맨 뒤로" 로 그 순서를 직접 정할 수 있게 둔다.
   */
  seq: number;
  /** 바라보는 방향 0~3. */
  facing: number;
  /** 집용 스프레이 colorMap 16칸. null 이면 가구 기본색. */
  colorMap: number[] | null;
}

/**
 * 방 좌표를 캔버스 좌표로 옮긴다. 게임 번들의 변환을 장면 좌표로 옮긴 것이다.
 *
 *     화면X = 좌우 / 512 * 960            -> 장면에서는 좌우 그대로
 *     화면Y = 330 + 앞뒤 * (173/512) - 높이 * 1.875
 *
 * 양변을 배율 1.875 로 나누면 아래 식이 된다. 깊이에 따라 스프라이트를
 * 확대·축소하지는 않으므로 배율은 따로 두지 않는다.
 *
 * 여기서 값을 자르지 않는다. 화면 밖 배치도 게임에서는 유효하고, 자르면
 * 그 배치를 미리 볼 수 없게 된다. 자르는 일은 입력받는 쪽이 한다.
 */
export function toScreen(x: number, y: number, z = 0): { sx: number; sy: number } {
  return { sx: Math.round(x), sy: Math.round(DEPTH_ORIGIN + y * DEPTH_PER_Y - z) };
}

/** toScreen 의 역변환. 끌어 옮길 때 마우스 y 를 앞뒤로 되돌린다. */
export function depthFromScreenY(sy: number, z = 0): number {
  return Math.round((sy + z - DEPTH_ORIGIN) / DEPTH_PER_Y);
}

/**
 * 화면의 한 점을 방 좌표로 푼다 — 끌어 옮기기가 화면 전체를 덮게 하는 식.
 *
 * 세로 한 값에서 앞뒤와 높이를 함께 뽑는다. 앞뒤만으로는 화면의 92px(176~268)
 * 밖에 못 가서, 끌어도 화면 중간까지밖에 안 올라간다. 바닥 띠를 벗어난 만큼을
 * 높이로 돌리면 천장부터 바닥 아래까지 한 번에 닿는다.
 *
 *   바닥 띠 안(176~268) : 앞뒤만 늘고 높이는 0
 *   그보다 위           : 앞뒤 0, 남는 만큼 높이가 올라감
 *   그보다 아래         : 앞뒤 512, 남는 만큼 높이가 음수로 내려감
 *
 * 경계에서 값이 튀지 않는다 — 어느 쪽이든 결국 toScreen 이 같은 sy 를 돌려준다.
 */
export function fromScreen(sx: number, sy: number): { x: number; y: number; z: number } {
  const [lo, hi] = BOUNDS.y;
  const y = Math.round(Math.min(hi, Math.max(lo, (sy - DEPTH_ORIGIN) / DEPTH_PER_Y)));
  return { x: clampDragX(sx), y, z: clampZ(DEPTH_ORIGIN + y * DEPTH_PER_Y - sy) };
}

/**
 * 그리는 순서를 한 칸만 옮긴다. dir 이 +1 이면 앞으로, -1 이면 뒤로.
 *
 * 손대지 않은 방은 순서값이 전부 0 이라 "바로 옆 하나만 넘어서는" 값을 줄 자리가
 * 없다 — 0 을 그대로 두면 안 움직이고 1 을 주면 0 인 가구를 전부 넘어가 버린다.
 * 그래서 지금 보이는 순서 그대로 0,1,2… 로 번호를 다시 매긴 뒤 이웃과 자리를
 * 바꾼다. 번호를 다시 매겨도 보이는 순서는 그대로다.
 *
 * 한 번 누르면 그 방의 순서가 번호로 굳는다 — 그 뒤로는 앞뒤를 바꿔도 순서가
 * 따라 움직이지 않고, 순서는 이 버튼들로만 바뀐다. 그림 편집기의 레이어와 같다.
 */
function stepOrder(ps: Placement[], id: string, dir: 1 | -1): Placement[] {
  const order = sortedForDraw(ps);
  const i = order.findIndex((p) => p.id === id);
  if (i < 0) return ps;
  const j = i + dir;
  if (j < 0 || j >= order.length) return ps;

  const swapped = [...order];
  [swapped[i], swapped[j]] = [swapped[j], swapped[i]];
  const seqById = new Map(swapped.map((p, idx) => [p.id, idx]));
  return ps.map((p) => ({ ...p, seq: seqById.get(p.id) ?? p.seq }));
}

/** 한 칸 앞으로 — 바로 앞 가구 하나만 넘어선다. */
export function stepForward(ps: Placement[], id: string): Placement[] {
  return stepOrder(ps, id, 1);
}

/** 한 칸 뒤로 — 바로 뒤 가구 하나만 넘어선다. */
export function stepBackward(ps: Placement[], id: string): Placement[] {
  return stepOrder(ps, id, -1);
}

/**
 * 저장본에서 읽은 배치를 쓸 수 있는 꼴로 맞춘다.
 * 높이를 넣기 전에 저장한 방에는 z 가 없다 — 그런 건 바닥(0)에 놓인 것으로 본다.
 */
export function normalizePlacements(raw: unknown): Placement[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((p) => ({
    ...(p as Placement),
    x: clampX(Number((p as Placement).x)),
    y: clampY(Number((p as Placement).y)),
    z: clampZ(Number((p as Placement).z ?? 0)),
    seq: Math.round(Number((p as Placement).seq ?? 0)) || 0,
  }));
}

/**
 * 그리는 순서 비교. 순서값(seq)이 작은 것부터, 같으면 앞뒤가 작은 것부터.
 *
 * 기본 순서값은 모두 0 이라 손대지 않은 방은 예전처럼 앞뒤로만 그려진다.
 * "맨 앞으로" 를 누른 가구만 0 보다 큰 값을 받아 앞뒤와 상관없이 맨 위로,
 * "맨 뒤로" 는 0 보다 작은 값을 받아 맨 아래로 빠진다.
 */
export function byDepth(a: Placement, b: Placement): number {
  if (a.seq !== b.seq) return a.seq - b.seq;
  if (a.y !== b.y) return a.y - b.y;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** 맨 앞으로 — 가장 큰 순서값보다 하나 큰 값을 준다. */
export function bringToFront(ps: Placement[], id: string): Placement[] {
  if (!ps.some((p) => p.id === id)) return ps;
  const top = Math.max(...ps.map((p) => p.seq));
  return ps.map((p) => (p.id === id ? { ...p, seq: top + 1 } : p));
}

/** 맨 뒤로 — 가장 작은 순서값보다 하나 작은 값을 준다. */
export function sendToBack(ps: Placement[], id: string): Placement[] {
  if (!ps.some((p) => p.id === id)) return ps;
  const bottom = Math.min(...ps.map((p) => p.seq));
  return ps.map((p) => (p.id === id ? { ...p, seq: bottom - 1 } : p));
}

/** 그리는 순서대로 정렬한 새 배열. */
export function sortedForDraw(ps: Placement[]): Placement[] {
  return [...ps].sort(byDepth);
}

/** 스프라이트의 크기와 앵커. 앵커는 스프라이트 안에서 방 좌표가 놓이는 점이다. */
export interface SpriteBox {
  w: number;
  h: number;
  anchorX: number;
  anchorY: number;
}

/**
 * 화면 좌표 (sx, sy) 에서 집힌 가구를 고른다.
 *
 * 앞에 있는 것부터(앞뒤 내림차순) 보며, bbox 안이고 그 지점이 불투명한 첫
 * 가구를 고른다. 가구 스프라이트는 투명 여백이 넓어서 bbox 만으로는 겹친 뒤
 * 가구를 잘못 집는다.
 *
 * box·opaque 를 주입받아 이 함수 자체는 캔버스를 모른다.
 */
export function hitTest(
  ps: Placement[],
  sx: number,
  sy: number,
  box: (p: Placement) => SpriteBox | null,
  opaque: (p: Placement, lx: number, ly: number) => boolean,
): Placement | null {
  const frontFirst = sortedForDraw(ps).reverse();
  for (const p of frontFirst) {
    const b = box(p);
    if (!b) continue;
    const { sx: ax, sy: ay } = toScreen(p.x, p.y, p.z);
    const lx = sx - (ax - b.anchorX);
    const ly = sy - (ay - b.anchorY);
    if (lx < 0 || lx >= b.w || ly < 0 || ly >= b.h) continue;
    if (!opaque(p, lx, ly)) continue;
    return p;
  }
  return null;
}

/** 장바구니 한 줄이 어디서 왔는지. */
export type CartSource = "manual" | "room" | "both";

/** 장바구니 한 줄. */
export interface CartLine {
  key: string;
  qty: number;
  source: CartSource;
}

/** 배치에서 장바구니 줄을 뽑는다. 같은 아이템을 여러 개 놓으면 그게 수량이 된다. */
export function cartFromPlacements(ps: Placement[]): CartLine[] {
  const byKey = new Map<string, CartLine>();
  for (const p of ps) {
    const line = byKey.get(p.itemKey);
    if (line) line.qty += 1;
    else byKey.set(p.itemKey, { key: p.itemKey, qty: 1, source: "room" });
  }
  return [...byKey.values()];
}

/**
 * 브라우저에 저장된 장바구니를 읽는다.
 *
 * 옛 형식은 키만 담은 배열(`["8:630"]`)이었다. 수량이 생기면서 형식이 바뀌어,
 * 옛 값이 남아 있으면 수량 1 짜리 줄로 바꿔 읽는다. 변환하지 않으면 기존
 * 사용자의 장바구니가 조용히 사라진다.
 */
export function parseStoredCart(raw: string | null): CartLine[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const out: CartLine[] = [];
  for (const entry of parsed) {
    if (typeof entry === "string") {
      out.push({ key: entry, qty: 1, source: "manual" });
      continue;
    }
    if (entry && typeof entry === "object" && typeof (entry as CartLine).key === "string") {
      const e = entry as { key: string; qty?: unknown };
      const qty = typeof e.qty === "number" && Number.isFinite(e.qty) ? e.qty : 1;
      out.push({ key: e.key, qty: Math.max(1, Math.round(qty)), source: "manual" });
    }
  }
  return out;
}

/** 키들을 장바구니에 담는다. 이미 있으면 수량을 늘리지 않고 둔다. */
export function addToCart(lines: CartLine[], keys: string[]): CartLine[] {
  const out = lines.map((l) => ({ ...l }));
  const have = new Set(out.map((l) => l.key));
  for (const key of keys) {
    if (have.has(key)) continue;
    out.push({ key, qty: 1, source: "manual" });
    have.add(key);
  }
  return out;
}

/** 담겨 있으면 빼고 없으면 담는다. */
export function toggleCart(lines: CartLine[], key: string): CartLine[] {
  return lines.some((l) => l.key === key)
    ? lines.filter((l) => l.key !== key)
    : [...lines.map((l) => ({ ...l })), { key, qty: 1, source: "manual" as const }];
}

/** 수량을 바꾼다. 0 이하로 내리면 줄을 뺀다. */
export function setQty(lines: CartLine[], key: string, qty: number): CartLine[] {
  if (qty <= 0) return lines.filter((l) => l.key !== key);
  return lines.map((l) => (l.key === key ? { ...l, qty: Math.round(qty) } : { ...l }));
}

/**
 * 쓴 집용 스프레이와 칠한 횟수를 센다.
 *
 * 벽지·바닥·가구 하나하나가 1회다. 게임도 한 번 칠할 때 스프레이를 1회 쓴다.
 * 어느 스프레이인지는 colorMap 이 같은 것으로 맞춘다.
 */
export function sprayUsage(
  placements: Placement[],
  colors: { wall: number[] | null; floor: number[] | null },
  sprays: { key: string; colorMap: number[] }[],
): { key: string; times: number }[] {
  const keyByColor = new Map(sprays.map((s) => [s.colorMap.join(","), s.key]));
  const times = new Map<string, number>();

  const count = (cm: number[] | null) => {
    if (!cm) return;
    const key = keyByColor.get(cm.join(","));
    if (!key) return; // 카탈로그에 없는 색은 셀 수 없다
    times.set(key, (times.get(key) ?? 0) + 1);
  };

  count(colors.wall);
  count(colors.floor);
  for (const p of placements) count(p.colorMap);

  return [...times].map(([key, n]) => ({ key, times: n }));
}

/**
 * 쓴 스프레이를 장바구니 줄로 바꾼다.
 *
 * 칠한 횟수가 몇 번이든 캔은 1개씩만 담는다. 카탈로그에 캔 하나의 충전
 * 횟수(charges)가 없어서 — 소지한 아이템 인스턴스에만 있는 서버 필드다 —
 * 몇 캔이 필요한지 계산할 수 없다. 칠한 횟수는 화면에서 따로 보여준다.
 */
export function cartFromSprays(
  usage: { key: string; times: number }[],
): CartLine[] {
  return usage.map((u) => ({ key: u.key, qty: 1, source: "room" }));
}

/**
 * 손으로 담은 줄과 배치에서 파생된 줄을 합친다.
 *
 * 같은 아이템이 양쪽에 있으면 수량을 더하고 source 를 both 로 둔다. 화면에서
 * "배치를 지워야 줄어드는 수량"을 구분해 보여주려고 source 를 남긴다.
 */
export function mergeCart(manual: CartLine[], room: CartLine[]): CartLine[] {
  const out: CartLine[] = manual.map((l) => ({ ...l }));
  const idx = new Map(out.map((l, i) => [l.key, i]));
  for (const l of room) {
    const i = idx.get(l.key);
    if (i === undefined) {
      out.push({ ...l });
      idx.set(l.key, out.length - 1);
    } else {
      out[i].qty += l.qty;
      out[i].source = "both";
    }
  }
  return out;
}
