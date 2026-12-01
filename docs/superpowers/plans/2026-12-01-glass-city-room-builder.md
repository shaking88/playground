# 빌라 꾸미기 미리보기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** glass-city 자료집에 1칸 빌라 방을 미리 꾸며보는 탭을 추가한다. 가구를 배치하고 벽지·바닥·가구 색을 입혀보며, 배치한 개수에서 장바구니 수량이 파생되어 총액과 쇼핑 동선이 나온다.

**Architecture:** 512×362 캔버스 하나에 벽지 → 바닥 → 가구(앞뒤 오름차순) 순으로 그린다. 좌표 변환·깊이 정렬·히트테스트·수량 파생은 DOM 없는 순수 함수로 `lib/room.ts` 에 모아 테스트한다. 캔버스·이미지를 만지는 부분(`lib/furniture.ts`, `RoomBuilder.tsx`)은 그 순수 함수를 호출만 한다. 리컬러는 `lib/avatar.ts` 에 이미 있는 두 함수를 `lib/recolor.ts` 로 빼서 아바타와 공유한다.

**Tech Stack:** Next.js 16 (app router) · React 19 · TypeScript 5 · Canvas 2D · vitest (이 계획에서 새로 도입)

**Spec:** `docs/superpowers/specs/2026-12-01-glass-city-room-builder-design.md`

**Spec 과의 차이 하나:** spec 의 파일 목록은 `lib/room.ts` 하나지만, 이 계획은
`lib/room.ts`(순수 계산)와 `lib/room-render.ts`(캔버스 합성)로 나눈다. spec 이
"좌표·정렬·히트테스트는 DOM 없는 순수 함수로 테스트한다"고 요구하므로, 한 파일에
두면 그 파일이 `document` 를 끌어와 node 환경에서 테스트할 수 없다.

## Global Constraints

- 런타임에 `city.funiz.com` 을 직접 치지 않는다. 게임 데이터는 `app/glass-city/lib/data/*.json` 에서만 읽는다. 아틀라스·스프라이트 이미지만 기존 프록시로 받는다 — `app/glass-city/asset/[...path]/route.ts`, 경로 접두사 `/glass-city/asset`.
- 방 좌표 한계는 게임 값 그대로다: 좌우 `14~498`, 앞뒤 `20~500`, 높이 `0~200`.
- 캔버스는 `512 × 362`. 벽지 띠 `210`, 바닥 띠 `152`.
- 벽지 리컬러는 `tintByLuminance`, 바닥 리컬러는 `recolorMasked`.
- 1칸 방이므로 문은 그리지 않는다.
- 주석과 UI 문구는 한국어로 쓴다. 기존 파일의 주석 밀도·말투를 따른다.
- 커밋 메시지는 `glass-city: ` 로 시작하고 한국어로 쓴다. 마지막 `-m` 으로 `Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>` 를 붙인다.
- 각 태스크 끝에서 `npm test` 와 `npx tsc --noEmit` 이 모두 깨끗해야 한다. 단 Task 5는 예외로, 호출부를 Task 6에서 맞출 때까지 타입 오류가 남는다.

---

### Task 1: 테스트 러너 도입과 좌표 clamp

이 저장소에는 테스트가 하나도 없고 러너도 설치돼 있지 않다. 이 태스크가 러너를 깔고, 첫 순수 함수로 그게 도는 걸 확인한다.

테스트는 `tests/` 아래 둔다. `app/` 안에 두면 Next 가 빌드 때 타입 검사 대상으로 끌어간다.

**Files:**
- Modify: `package.json` (devDependencies, scripts)
- Create: `vitest.config.ts`
- Create: `app/glass-city/lib/room.ts`
- Test: `tests/glass-city/room.test.ts`

**Interfaces:**
- Consumes: 없음 (첫 태스크)
- Produces:
  - `BOUNDS: { readonly x: readonly [14, 498]; readonly y: readonly [20, 500]; readonly z: readonly [0, 200] }`
  - `CANVAS_W: 512` · `CANVAS_H: 362` · `WALL_H: 210` · `FLOOR_H: 152` · `FLOOR_TOP: 210`
  - `clampX(x: number): number`
  - `clampY(y: number): number`

- [ ] **Step 1: vitest 설치**

```bash
npm install -D vitest@^3
```

- [ ] **Step 2: `package.json` 의 `scripts` 에 두 줄 추가**

```json
"test": "vitest run",
"test:watch": "vitest"
```

- [ ] **Step 3: `vitest.config.ts` 작성**

순수 함수만 테스트하므로 node 환경이면 된다. jsdom 은 깔지 않는다.

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
```

- [ ] **Step 4: 실패하는 테스트 작성**

```ts
// tests/glass-city/room.test.ts
import { describe, expect, it } from "vitest";
import {
  BOUNDS,
  CANVAS_H,
  CANVAS_W,
  clampX,
  clampY,
  FLOOR_TOP,
} from "../../app/glass-city/lib/room";

describe("방 좌표 한계", () => {
  it("게임과 같은 값을 쓴다", () => {
    expect(BOUNDS.x).toEqual([14, 498]);
    expect(BOUNDS.y).toEqual([20, 500]);
    expect(BOUNDS.z).toEqual([0, 200]);
  });

  it("캔버스는 512x362 이고 바닥은 210 에서 시작한다", () => {
    expect(CANVAS_W).toBe(512);
    expect(CANVAS_H).toBe(362);
    expect(FLOOR_TOP).toBe(210);
  });
});

describe("clampX", () => {
  it("범위 안의 값은 그대로 둔다", () => {
    expect(clampX(240)).toBe(240);
  });

  it("범위 밖은 경계로 잡는다", () => {
    expect(clampX(-100)).toBe(14);
    expect(clampX(9999)).toBe(498);
  });

  it("소수는 반올림한다", () => {
    expect(clampX(240.6)).toBe(241);
  });
});

describe("clampY", () => {
  it("범위 밖은 경계로 잡는다", () => {
    expect(clampY(0)).toBe(20);
    expect(clampY(9999)).toBe(500);
  });
});
```

- [ ] **Step 5: 테스트가 실패하는 걸 확인**

Run: `npm test`
Expected: FAIL — `Failed to resolve import "../../app/glass-city/lib/room"`

- [ ] **Step 6: `app/glass-city/lib/room.ts` 작성**

```ts
/**
 * 빌라 방의 좌표계와 배치 계산.
 *
 * 이 파일에는 DOM 을 만지는 코드를 두지 않는다. 캔버스에 실제로 그리는 일은
 * furniture.ts 와 RoomBuilder.tsx 가 하고, 여기서는 좌표·정렬·히트테스트처럼
 * 테스트할 수 있는 계산만 다룬다.
 */

/** 게임의 배치 한계. 클라이언트 번들의 P = [[14,498],[20,500],[0,200]] 과 같다. */
export const BOUNDS = {
  x: [14, 498],
  y: [20, 500],
  z: [0, 200],
} as const;

/** 벽지 띠 높이. 벽지 스프라이트(base:214:f0)가 231x210 이다. */
export const WALL_H = 210;
/** 바닥 띠 높이. 바닥 스프라이트가 640x152 이다. */
export const FLOOR_H = 152;
export const CANVAS_W = 512;
export const CANVAS_H = WALL_H + FLOOR_H;
/** 바닥 띠가 시작하는 화면 y. */
export const FLOOR_TOP = WALL_H;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Math.round(v)));
}

export function clampX(x: number): number {
  return clamp(x, BOUNDS.x[0], BOUNDS.x[1]);
}

export function clampY(y: number): number {
  return clamp(y, BOUNDS.y[0], BOUNDS.y[1]);
}
```

- [ ] **Step 7: 테스트가 통과하는 걸 확인**

Run: `npm test`
Expected: PASS — 이 태스크에서 더한 6개 통과

- [ ] **Step 8: 커밋**

```bash
git add package.json package-lock.json vitest.config.ts app/glass-city/lib/room.ts tests/glass-city/room.test.ts
git commit -m "glass-city: vitest 도입과 방 좌표 한계" \
  -m "빌라 꾸미기 미리보기의 좌표 계산을 테스트할 러너를 깐다. 순수 함수만 다루므로 node 환경으로 두고 jsdom 은 깔지 않는다." \
  -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 2: 화면 투영과 깊이 정렬

방 좌표 `[x, y]` 를 캔버스 좌표로 옮기고, 가구를 그릴 순서를 정한다. 게임은 `position[1]`(앞뒤) 오름차순으로 그려 앞뒤를 표현한다.

**Files:**
- Modify: `app/glass-city/lib/room.ts`
- Test: `tests/glass-city/room.test.ts`

**Interfaces:**
- Consumes: `BOUNDS` · `FLOOR_TOP` · `FLOOR_H` · `clampX` · `clampY` (Task 1)
- Produces:
  - `interface Placement { id: string; itemKey: string; x: number; y: number; facing: number; colorMap: number[] | null }`
  - `toScreen(x: number, y: number): { sx: number; sy: number }`
  - `byDepth(a: Placement, b: Placement): number`
  - `sortedForDraw(ps: Placement[]): Placement[]`

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/glass-city/room.test.ts` 끝에 덧붙인다. import 줄은 기존 import 블록에 합친다.

```ts
import { byDepth, sortedForDraw, toScreen } from "../../app/glass-city/lib/room";
import type { Placement } from "../../app/glass-city/lib/room";

/** 테스트용 배치 한 개. */
function at(id: string, x: number, y: number): Placement {
  return { id, itemKey: `900:${id}`, x, y, facing: 0, colorMap: null };
}

describe("toScreen", () => {
  it("좌우는 그대로 화면 x 가 된다", () => {
    expect(toScreen(240, 20).sx).toBe(240);
  });

  it("앞뒤 맨 뒤(20)는 바닥 띠 맨 위", () => {
    expect(toScreen(240, 20).sy).toBe(210);
  });

  it("앞뒤 맨 앞(500)은 바닥 띠 맨 아래", () => {
    expect(toScreen(240, 500).sy).toBe(362);
  });

  it("앞뒤 가운데는 바닥 띠 가운데", () => {
    expect(toScreen(240, 260).sy).toBe(286);
  });

  it("범위 밖 좌표도 경계로 잡아서 투영한다", () => {
    expect(toScreen(-50, 9999)).toEqual({ sx: 14, sy: 362 });
  });
});

describe("byDepth", () => {
  it("앞뒤가 작은 쪽이 먼저", () => {
    expect(byDepth(at("a", 0, 100), at("b", 0, 200))).toBeLessThan(0);
  });
});

describe("sortedForDraw", () => {
  it("앞뒤 오름차순으로 그린다 — 작은 쪽이 먼저(뒤)", () => {
    const ps = [at("c", 100, 400), at("a", 100, 100), at("b", 100, 250)];
    expect(sortedForDraw(ps).map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("원본 배열을 바꾸지 않는다", () => {
    const ps = [at("c", 100, 400), at("a", 100, 100)];
    sortedForDraw(ps);
    expect(ps.map((p) => p.id)).toEqual(["c", "a"]);
  });

  it("앞뒤가 같으면 id 로 갈라 순서가 흔들리지 않게 한다", () => {
    const ps = [at("b", 100, 200), at("a", 300, 200)];
    expect(sortedForDraw(ps).map((p) => p.id)).toEqual(["a", "b"]);
  });
});
```

- [ ] **Step 2: 테스트가 실패하는 걸 확인**

Run: `npm test`
Expected: FAIL — `toScreen is not a function`

- [ ] **Step 3: `lib/room.ts` 에 구현 추가**

```ts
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
  /** 바라보는 방향 0~3. */
  facing: number;
  /** 집용 스프레이 colorMap 16칸. null 이면 가구 기본색. */
  colorMap: number[] | null;
}

/**
 * 방 좌표를 캔버스 좌표로 옮긴다.
 *
 * 좌우는 그대로 쓰고, 앞뒤(20~500)를 바닥 띠 높이(152px)에 선형으로 깐다.
 * 원작은 깊이에 따라 스프라이트를 확대·축소하지 않으므로 배율은 두지 않는다.
 */
export function toScreen(x: number, y: number): { sx: number; sy: number } {
  const [y0, y1] = BOUNDS.y;
  const t = (clampY(y) - y0) / (y1 - y0);
  return { sx: clampX(x), sy: Math.round(FLOOR_TOP + t * FLOOR_H) };
}

/** 그리는 순서 비교. 앞뒤가 작은 것부터(뒤에서 앞으로). */
export function byDepth(a: Placement, b: Placement): number {
  if (a.y !== b.y) return a.y - b.y;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** 그리는 순서대로 정렬한 새 배열. */
export function sortedForDraw(ps: Placement[]): Placement[] {
  return [...ps].sort(byDepth);
}
```

- [ ] **Step 4: 테스트가 통과하는 걸 확인**

Run: `npm test`
Expected: PASS — 이 태스크에서 더한 9개 통과

- [ ] **Step 5: 커밋**

```bash
git add app/glass-city/lib/room.ts tests/glass-city/room.test.ts
git commit -m "glass-city: 방 화면 투영과 깊이 정렬" \
  -m "앞뒤(20~500)를 바닥 띠 152px 에 선형으로 깔고, 게임과 같이 앞뒤 오름차순으로 그린다." \
  -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 3: 히트테스트

겹친 가구에서 포인터가 집은 걸 고른다. 가구 스프라이트는 투명 여백이 커서 bbox 만 보면 뒤 가구를 잘못 집는다. 그래서 알파까지 본다.

알파를 읽는 일은 캔버스가 필요하므로, 이 함수는 알파 판정을 콜백으로 받아 순수하게 유지한다.

**Files:**
- Modify: `app/glass-city/lib/room.ts`
- Test: `tests/glass-city/room.test.ts`

**Interfaces:**
- Consumes: `Placement` · `toScreen` · `sortedForDraw` (Task 2)
- Produces:
  - `interface SpriteBox { w: number; h: number; anchorX: number; anchorY: number }`
  - `hitTest(ps: Placement[], sx: number, sy: number, box: (p: Placement) => SpriteBox | null, opaque: (p: Placement, lx: number, ly: number) => boolean): Placement | null`

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
import { hitTest } from "../../app/glass-city/lib/room";
import type { SpriteBox } from "../../app/glass-city/lib/room";

/** 가로 40 세로 40, 바닥 가운데가 앵커인 네모 스프라이트. */
const box40 = (): SpriteBox => ({ w: 40, h: 40, anchorX: 20, anchorY: 40 });

describe("hitTest", () => {
  it("아무것도 없으면 null", () => {
    expect(hitTest([], 100, 300, box40, () => true)).toBeNull();
  });

  it("bbox 안이고 불투명하면 집는다", () => {
    // at("a",100,20) 의 바닥점은 (100,210) → 스프라이트는 x 80~120, y 170~210
    const p = at("a", 100, 20);
    expect(hitTest([p], 100, 200, box40, () => true)?.id).toBe("a");
  });

  it("bbox 밖이면 안 집는다", () => {
    const p = at("a", 100, 20);
    expect(hitTest([p], 100, 160, box40, () => true)).toBeNull();
    expect(hitTest([p], 40, 200, box40, () => true)).toBeNull();
  });

  it("bbox 안이지만 투명하면 안 집는다", () => {
    const p = at("a", 100, 20);
    expect(hitTest([p], 100, 200, box40, () => false)).toBeNull();
  });

  it("겹치면 앞(앞뒤가 큰) 것을 집는다", () => {
    // back 바닥점 y=305, front 바닥점 y=356. bbox 는 265~305 와 316~356.
    // 겹치게 하려고 back 을 더 앞으로 당긴다.
    const back = at("back", 100, 460); // 바닥점 y=349, bbox 309~349
    const front = at("front", 100, 500); // 바닥점 y=362, bbox 322~362
    expect(hitTest([back, front], 100, 340, box40, () => true)?.id).toBe("front");
  });

  it("앞것이 투명하면 뒤것으로 넘어간다", () => {
    const back = at("back", 100, 460);
    const front = at("front", 100, 500);
    const opaque = (p: Placement) => p.id === "back";
    expect(hitTest([back, front], 100, 340, box40, opaque)?.id).toBe("back");
  });

  it("box 가 null 인 가구는 건너뛴다", () => {
    const p = at("a", 100, 20);
    expect(
      hitTest(
        [p],
        100,
        200,
        () => null,
        () => true,
      ),
    ).toBeNull();
  });

  it("알파 판정에 스프라이트 안의 좌표를 넘긴다", () => {
    const p = at("a", 100, 20);
    const seen: [number, number][] = [];
    hitTest([p], 110, 190, box40, (_p, lx, ly) => {
      seen.push([lx, ly]);
      return true;
    });
    expect(seen).toEqual([[30, 20]]);
  });
});
```

- [ ] **Step 2: 테스트가 실패하는 걸 확인**

Run: `npm test`
Expected: FAIL — `hitTest is not a function`

- [ ] **Step 3: `lib/room.ts` 에 구현 추가**

```ts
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
    const { sx: ax, sy: ay } = toScreen(p.x, p.y);
    const lx = sx - (ax - b.anchorX);
    const ly = sy - (ay - b.anchorY);
    if (lx < 0 || lx >= b.w || ly < 0 || ly >= b.h) continue;
    if (!opaque(p, lx, ly)) continue;
    return p;
  }
  return null;
}
```

- [ ] **Step 4: 테스트가 통과하는 걸 확인**

Run: `npm test`
Expected: PASS — 이 태스크에서 더한 8개 통과

- [ ] **Step 5: 커밋**

```bash
git add app/glass-city/lib/room.ts tests/glass-city/room.test.ts
git commit -m "glass-city: 방 히트테스트" \
  -m "앞것부터 보며 bbox 와 알파를 함께 본다. 가구 스프라이트는 투명 여백이 넓어서 bbox 만으로는 겹친 뒤 가구를 잘못 집는다. 알파 판정은 콜백으로 주입받아 이 모듈은 캔버스를 모른다." \
  -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 4: 배치에서 장바구니 수량 파생

의자를 4개 놓으면 `qty: 4` 가 된다. 수량은 따로 입력하지 않는다.

**Files:**
- Modify: `app/glass-city/lib/room.ts`
- Test: `tests/glass-city/room.test.ts`

**Interfaces:**
- Consumes: `Placement` (Task 2)
- Produces:
  - `type CartSource = "manual" | "room" | "both"`
  - `interface CartLine { key: string; qty: number; source: CartSource }`
  - `cartFromPlacements(ps: Placement[]): CartLine[]`
  - `mergeCart(manual: CartLine[], room: CartLine[]): CartLine[]`

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
import { cartFromPlacements, mergeCart } from "../../app/glass-city/lib/room";
import type { CartLine } from "../../app/glass-city/lib/room";

/** 같은 아이템을 여러 번 놓는 테스트용 배치. */
function placed(itemKey: string, id: string): Placement {
  return { id, itemKey, x: 100, y: 100, facing: 0, colorMap: null };
}

describe("cartFromPlacements", () => {
  it("빈 배치는 빈 장바구니", () => {
    expect(cartFromPlacements([])).toEqual([]);
  });

  it("같은 아이템 4개 배치는 qty 4", () => {
    const ps = [
      placed("900:3", "a"),
      placed("900:3", "b"),
      placed("900:3", "c"),
      placed("900:3", "d"),
    ];
    expect(cartFromPlacements(ps)).toEqual([{ key: "900:3", qty: 4, source: "room" }]);
  });

  it("처음 놓인 순서를 지킨다", () => {
    const ps = [placed("900:9", "a"), placed("900:3", "b"), placed("900:9", "c")];
    expect(cartFromPlacements(ps).map((l) => l.key)).toEqual(["900:9", "900:3"]);
  });
});

describe("mergeCart", () => {
  const manual: CartLine[] = [{ key: "8:630", qty: 1, source: "manual" }];

  it("겹치지 않으면 이어 붙인다", () => {
    const room: CartLine[] = [{ key: "900:3", qty: 2, source: "room" }];
    expect(mergeCart(manual, room)).toEqual([
      { key: "8:630", qty: 1, source: "manual" },
      { key: "900:3", qty: 2, source: "room" },
    ]);
  });

  it("같은 키는 수량을 더하고 source 를 both 로 둔다", () => {
    const room: CartLine[] = [{ key: "8:630", qty: 2, source: "room" }];
    expect(mergeCart(manual, room)).toEqual([{ key: "8:630", qty: 3, source: "both" }]);
  });

  it("원본을 바꾸지 않는다", () => {
    const room: CartLine[] = [{ key: "8:630", qty: 2, source: "room" }];
    mergeCart(manual, room);
    expect(manual[0].qty).toBe(1);
  });

  it("빈 쪽이 있어도 된다", () => {
    expect(mergeCart([], [])).toEqual([]);
    expect(mergeCart(manual, [])).toEqual(manual);
  });
});
```

- [ ] **Step 2: 테스트가 실패하는 걸 확인**

Run: `npm test`
Expected: FAIL — `cartFromPlacements is not a function`

- [ ] **Step 3: `lib/room.ts` 에 구현 추가**

```ts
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
```

- [ ] **Step 4: 테스트가 통과하는 걸 확인**

Run: `npm test`
Expected: PASS — 이 태스크에서 더한 7개 통과

- [ ] **Step 5: 커밋**

```bash
git add app/glass-city/lib/room.ts tests/glass-city/room.test.ts
git commit -m "glass-city: 배치에서 장바구니 수량 파생" \
  -m "같은 가구를 4개 놓으면 qty 4 가 된다. 손으로 담은 줄과 합칠 때 수량을 더하고, 배치를 지워야 줄어드는 수량인지 구분하려고 source 를 남긴다." \
  -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 5: 장바구니 수량을 합계에 반영

지금 `buildPlan` 은 아이템 키 목록을 받아 1개씩 센다. 수량을 곱하게 바꾼다.

이 태스크 끝에서는 `tsc` 가 깨진 채로 남는다. 호출부(`page.tsx`, `ShoppingCart.tsx`, `OutfitBuilder.tsx`)는 Task 6에서 맞춘다. 두 태스크를 합치지 않는 이유는 계산 변경과 UI 변경을 따로 리뷰할 수 있게 하려는 것이다.

**Files:**
- Modify: `app/glass-city/lib/plan.ts`
- Test: `tests/glass-city/plan.test.ts`

**Interfaces:**
- Consumes: `CartLine` 모양 `{ key, qty }` (Task 4)
- Produces:
  - `interface PlanLine { item: CatalogItem; seller: Seller | null; price: number | null; qty: number; lineTotal: number | null }`
  - `buildPlan(lines: { key: string; qty: number }[], startId?: string): Plan` — 첫 인자 타입 변경

- [ ] **Step 1: 실패하는 테스트 작성**

실제 카탈로그를 쓴다. 특정 아이템 가격을 박아두면 데이터를 다시 받을 때 깨지므로, 가격이 있는 아이템을 골라 수량 곱만 확인한다.

```ts
// tests/glass-city/plan.test.ts
import { describe, expect, it } from "vitest";
import { ALL_ITEMS } from "../../app/glass-city/lib/game-data";
import { buildPlan, cheapestSeller } from "../../app/glass-city/lib/plan";

/**
 * 가격과 판매 지역을 모두 아는 아이템 하나와 그 최저가.
 *
 * region 까지 확인하는 이유는 아래 "들러야 할 지역" 테스트가 그걸 쓰기 때문이다.
 * 가격만 보고 고르면 카탈로그 순서가 바뀔 때 그 테스트가 흔들린다.
 */
function pricedItem(): { key: string; price: number } {
  for (const item of ALL_ITEMS) {
    const seller = cheapestSeller(item);
    if (seller?.price != null && seller.region) return { key: item.key, price: seller.price };
  }
  throw new Error("가격과 지역을 함께 아는 아이템이 카탈로그에 없다");
}

describe("buildPlan 수량", () => {
  it("수량 1 은 단가와 같다", () => {
    const { key, price } = pricedItem();
    expect(buildPlan([{ key, qty: 1 }]).total).toBe(price);
  });

  it("수량 4 는 단가의 4배", () => {
    const { key, price } = pricedItem();
    expect(buildPlan([{ key, qty: 4 }]).total).toBe(price * 4);
  });

  it("줄에 수량과 줄 합계를 남긴다", () => {
    const { key, price } = pricedItem();
    const plan = buildPlan([{ key, qty: 3 }]);
    expect(plan.lines[0].qty).toBe(3);
    expect(plan.lines[0].lineTotal).toBe(price * 3);
  });

  it("없는 키는 건너뛴다", () => {
    const plan = buildPlan([{ key: "없는키:0", qty: 2 }]);
    expect(plan.lines).toEqual([]);
    expect(plan.total).toBe(0);
  });

  it("수량이 0 이하면 줄을 만들지 않는다", () => {
    const { key } = pricedItem();
    expect(buildPlan([{ key, qty: 0 }]).lines).toEqual([]);
    expect(buildPlan([{ key, qty: -1 }]).lines).toEqual([]);
  });

  it("들러야 할 지역은 그대로 계산한다", () => {
    const { key } = pricedItem();
    expect(buildPlan([{ key, qty: 2 }]).stops.length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: 테스트가 실패하는 걸 확인**

Run: `npm test -- plan`
Expected: FAIL — `plan.lines[0].qty` 가 `undefined`

- [ ] **Step 3: `lib/plan.ts` 의 `PlanLine` 에 두 필드 추가**

```ts
export interface PlanLine {
  item: CatalogItem;
  seller: Seller | null;
  /** 단가. 모르면 null. */
  price: number | null;
  /** 사야 할 개수. */
  qty: number;
  /** 단가 × 개수. 단가를 모르면 null. */
  lineTotal: number | null;
}
```

- [ ] **Step 4: `buildPlan` 의 앞부분 교체**

지역 묶기와 동선 계산(`// 지역별로 묶는다.` 아래)은 손대지 않는다.

```ts
/**
 * 장바구니(아이템 키와 개수)를 구매 계획으로 바꾼다.
 *
 * 각 아이템의 최저가 판매처를 고르고, 들러야 할 지역을 묶어 동선을 짠다.
 * startId 를 주면 거기서 출발하는 순서로 정렬한다.
 */
export function buildPlan(
  entries: { key: string; qty: number }[],
  startId?: string,
): Plan {
  const lines: PlanLine[] = [];
  for (const { key, qty } of entries) {
    if (qty <= 0) continue;
    const item = ITEM_BY_KEY.get(key);
    if (!item) continue;
    const seller = cheapestSeller(item);
    const price = seller?.price ?? null;
    lines.push({
      item,
      seller,
      price,
      qty,
      lineTotal: price === null ? null : price * qty,
    });
  }

  const total = lines.reduce((sum, l) => sum + (l.lineTotal ?? 0), 0);
```

- [ ] **Step 5: 테스트가 통과하는 걸 확인**

Run: `npm test`
Expected: PASS — 이 태스크에서 더한 6개 통과

- [ ] **Step 6: 호출부가 깨진 걸 확인(의도한 것)**

Run: `npx tsc --noEmit`
Expected: `ShoppingCart.tsx` 에서 `string[]` 을 `{ key: string; qty: number }[]` 에 넣을 수 없다는 오류. Task 6에서 고친다.

- [ ] **Step 7: 커밋**

```bash
git add app/glass-city/lib/plan.ts tests/glass-city/plan.test.ts
git commit -m "glass-city: 장바구니 수량을 합계에 반영" \
  -m "buildPlan 이 아이템 키 목록 대신 키와 개수를 받는다. 줄마다 단가와 줄 합계를 함께 남긴다. 호출부는 다음 커밋에서 맞춘다." \
  -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 6: 장바구니 UI 를 수량에 맞추고 저장 형식을 옮긴다

`page.tsx` 의 장바구니 상태를 `string[]` 에서 `CartLine[]` 으로 바꾼다. 브라우저에 이미 저장된 옛 형식(`string[]`)은 읽을 때 변환한다 — 안 하면 기존 사용자의 장바구니가 조용히 사라진다.

**Files:**
- Modify: `app/glass-city/page.tsx`
- Modify: `app/glass-city/ShoppingCart.tsx`
- Modify: `app/glass-city/OutfitBuilder.tsx` (장바구니에 담는 호출부)
- Modify: `app/glass-city/ItemBrowser.tsx` (장바구니에 담는 호출부)
- Modify: `app/glass-city/lib/room.ts`
- Test: `tests/glass-city/room.test.ts`

**Interfaces:**
- Consumes: `CartLine` · `mergeCart` (Task 4), `buildPlan` · `PlanLine` (Task 5)
- Produces:
  - `parseStoredCart(raw: string | null): CartLine[]` — 옛 형식 변환 포함
  - `addToCart(lines: CartLine[], keys: string[]): CartLine[]`
  - `toggleCart(lines: CartLine[], key: string): CartLine[]`
  - `setQty(lines: CartLine[], key: string, qty: number): CartLine[]`

- [ ] **Step 1: 저장 형식 변환 테스트 작성**

```ts
import {
  addToCart,
  parseStoredCart,
  setQty,
  toggleCart,
} from "../../app/glass-city/lib/room";

describe("parseStoredCart", () => {
  it("저장된 게 없으면 빈 장바구니", () => {
    expect(parseStoredCart(null)).toEqual([]);
  });

  it("옛 형식(키 배열)은 수량 1 짜리 줄로 바꾼다", () => {
    expect(parseStoredCart(`["8:630","900:3"]`)).toEqual([
      { key: "8:630", qty: 1, source: "manual" },
      { key: "900:3", qty: 1, source: "manual" },
    ]);
  });

  it("새 형식은 그대로 읽는다", () => {
    const raw = `[{"key":"900:3","qty":4,"source":"manual"}]`;
    expect(parseStoredCart(raw)).toEqual([{ key: "900:3", qty: 4, source: "manual" }]);
  });

  it("망가진 JSON 은 빈 장바구니로 떨어진다", () => {
    expect(parseStoredCart("{{{")).toEqual([]);
  });

  it("배열이 아니면 빈 장바구니로 떨어진다", () => {
    expect(parseStoredCart(`{"key":"900:3"}`)).toEqual([]);
  });

  it("수량이 숫자가 아닌 줄은 1 로 고친다", () => {
    expect(parseStoredCart(`[{"key":"900:3","qty":"넷"}]`)).toEqual([
      { key: "900:3", qty: 1, source: "manual" },
    ]);
  });
});

describe("addToCart", () => {
  it("없는 키는 수량 1 로 담는다", () => {
    expect(addToCart([], ["900:3"])).toEqual([{ key: "900:3", qty: 1, source: "manual" }]);
  });

  it("이미 있는 키는 그대로 둔다(수량을 늘리지 않는다)", () => {
    const start = [{ key: "900:3", qty: 4, source: "manual" as const }];
    expect(addToCart(start, ["900:3"])).toEqual(start);
  });
});

describe("toggleCart", () => {
  it("없으면 담고 있으면 뺀다", () => {
    const once = toggleCart([], "900:3");
    expect(once).toHaveLength(1);
    expect(toggleCart(once, "900:3")).toEqual([]);
  });
});

describe("setQty", () => {
  it("수량을 바꾼다", () => {
    const start = [{ key: "900:3", qty: 1, source: "manual" as const }];
    expect(setQty(start, "900:3", 5)[0].qty).toBe(5);
  });

  it("0 이하로 내리면 줄을 뺀다", () => {
    const start = [{ key: "900:3", qty: 1, source: "manual" as const }];
    expect(setQty(start, "900:3", 0)).toEqual([]);
  });
});
```

- [ ] **Step 2: 테스트가 실패하는 걸 확인**

Run: `npm test`
Expected: FAIL — `parseStoredCart is not a function`

- [ ] **Step 3: `lib/room.ts` 에 장바구니 조작 함수 추가**

```ts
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
```

- [ ] **Step 4: 테스트가 통과하는 걸 확인**

Run: `npm test`
Expected: PASS — 이 태스크에서 더한 11개 통과

- [ ] **Step 5: `page.tsx` 의 장바구니 상태 교체**

`CART_STORAGE_KEY` 는 그대로 두고(옛 값을 읽어 변환하므로), 상태 타입과 조작 함수만 바꾼다.

```tsx
import {
  addToCart as addLines,
  parseStoredCart,
  setQty as setLineQty,
  toggleCart as toggleLine,
} from "./lib/room";
import type { CartLine } from "./lib/room";

const [cart, setCart] = useState<CartLine[]>([]);

useEffect(() => {
  try {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCart(parseStoredCart(localStorage.getItem(CART_STORAGE_KEY)));
  } catch {
    /* 저장소를 못 써도 앱은 돈다 */
  }
}, []);

const cartSet = useMemo(() => new Set(cart.map((l) => l.key)), [cart]);

const toggleCart = useCallback((key: string) => {
  setCart((prev) => toggleLine(prev, key));
}, []);

const addToCart = useCallback((keys: string[]) => {
  setCart((prev) => addLines(prev, keys));
}, []);

const changeQty = useCallback((key: string, qty: number) => {
  setCart((prev) => setLineQty(prev, key, qty));
}, []);
```

탭 배지의 `cart.length` 는 줄 수라서 그대로 두면 된다.

- [ ] **Step 6: `ShoppingCart.tsx` 를 수량에 맞추기**

Props 타입을 바꾸고, 줄에 수량과 줄 합계를 보여준다.

```tsx
interface Props {
  cart: CartLine[];
  onRemove: (key: string) => void;
  onChangeQty: (key: string, qty: number) => void;
  onClear: () => void;
  onGoToRegion: (regionId: string) => void;
  onBrowse?: () => void;
  embedded?: boolean;
}
```

`cart.length === 0` 판정과 `buildPlan(cart, ...)` 호출은 그대로 쓸 수 있다. 줄 렌더링에서 가격 칸을 바꾼다.

```tsx
<span className={styles.cartQty}>
  {line.source === "room" ? (
    // 배치에서 온 수량은 방 탭에서 가구를 더 놓거나 지워야 바뀐다.
    <span className={styles.qtyFixed} title="방에 놓은 개수입니다">
      ×{line.qty}
    </span>
  ) : (
    <input
      type="number"
      min={1}
      value={line.qty}
      aria-label={`${line.item.name} 개수`}
      onChange={(e) => onChangeQty(line.item.key, Number(e.target.value))}
    />
  )}
</span>
<span className={styles.cartPrice}>
  {line.lineTotal !== null ? `${line.lineTotal.toLocaleString()}T` : "미상"}
</span>
```

`plan.lines.map(({ item, seller, price }) => ...)` 를 `plan.lines.map((line) => ...)` 로 바꿔 `line.qty` · `line.lineTotal` · `line.source` 를 쓸 수 있게 한다. `PlanLine` 에는 `source` 가 없으므로, `buildPlan` 에 넘길 때 쓴 `cart` 에서 키로 찾아 쓴다.

```tsx
const sourceByKey = useMemo(
  () => new Map(cart.map((l) => [l.key, l.source])),
  [cart],
);
```

동선 목록(`stop.lines`)에서도 개수를 보여준다.

```tsx
<li key={l.item.key}>
  {l.item.name}
  {l.qty > 1 && <span className={styles.dim}> ×{l.qty}</span>}
  <span className={styles.dim}>
    {l.lineTotal !== null ? ` ${l.lineTotal.toLocaleString()}T` : " 미상"}
  </span>
</li>
```

- [ ] **Step 7: `glass-city.module.css` 에 클래스 두 개 추가**

기존 `.cartPrice` 바로 아래에 둔다. 주변 스타일의 토큰·간격을 따른다.

`.muted` 가 쓰는 색 변수는 `--text-dim` 이다(`glass-city.module.css:151`). `.qtyFixed` 도 그걸 쓴다.

```css
.cartQty {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 4rem;
}

.cartQty input {
  width: 3.5rem;
  text-align: right;
}

.qtyFixed {
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
}
```

- [ ] **Step 8: `OutfitBuilder.tsx` 의 cart prop 타입 바꾸기**

`OutfitBuilder` 는 `ShoppingCart` 를 안에 품고 있어서(`OutfitBuilder.tsx:302`) 타입과 전달을 같이 고쳐야 한다.

`OutfitBuilder.tsx:115` 의 prop 타입을 바꾼다.

```tsx
cart: CartLine[];
onAddToCart: (keys: string[]) => void;
onRemoveFromCart: (key: string) => void;
onChangeQty: (key: string, qty: number) => void;
onClearCart: () => void;
```

`import type { CartLine } from "./lib/room";` 를 넣고, 구조분해에 `onChangeQty` 를 더한 뒤 품고 있는 `ShoppingCart` 에 넘긴다.

```tsx
<ShoppingCart
  cart={cart}
  onRemove={onRemoveFromCart}
  onChangeQty={onChangeQty}
  onClear={onClearCart}
```

`page.tsx` 에서 `OutfitBuilder` 를 부를 때도 `onChangeQty={changeQty}` 를 넘긴다.

`ItemBrowser.tsx:40` 은 `cart: Set<string>` 으로 `cartSet` 을 받는다. `page.tsx` 가 `cartSet` 을 계속 만들어 주므로 이 파일은 고치지 않는다.

- [ ] **Step 9: 타입과 테스트가 모두 깨끗한지 확인**

Run: `npx tsc --noEmit && npm test && npm run lint`
Expected: 오류 없음, 전체 테스트 통과

- [ ] **Step 10: 브라우저에서 확인**

Run: `npm run dev`

확인할 것:
1. `http://localhost:3000/glass-city` 에서 아이템 탭에서 아이템 몇 개를 담는다
2. 코디·장바구니 탭에서 수량 입력칸이 보이고, 4로 올리면 합계가 4배가 된다
3. 새로고침해도 수량이 남아 있다
4. DevTools 콘솔에서 옛 형식을 넣고 새로고침해 변환되는지 본다:
   `localStorage.setItem("glass-city-cart", '["8:630"]')`

- [ ] **Step 11: 커밋**

```bash
git add app/glass-city/page.tsx app/glass-city/ShoppingCart.tsx app/glass-city/OutfitBuilder.tsx app/glass-city/glass-city.module.css app/glass-city/lib/room.ts tests/glass-city/room.test.ts
git commit -m "glass-city: 장바구니에 수량 붙이기" \
  -m "장바구니 상태를 키 배열에서 줄 배열로 바꾸고 수량 입력칸을 붙인다. 브라우저에 남아 있는 옛 형식은 읽을 때 수량 1 짜리 줄로 변환한다 — 안 하면 기존 장바구니가 조용히 사라진다." \
  -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 7: 리컬러 함수를 `lib/recolor.ts` 로 분리

`lib/avatar.ts` 는 688줄로 이미 크다. 가구도 같은 리컬러를 써야 하니 네 함수를 옮겨 공유한다. 동작은 바꾸지 않는다.

**Files:**
- Create: `app/glass-city/lib/recolor.ts`
- Modify: `app/glass-city/lib/avatar.ts`
- Test: `tests/glass-city/recolor.test.ts`

**Interfaces:**
- Consumes: 없음
- Produces:
  - `sprayGradient(colorMap: number[]): number[]`
  - `sampleGradient(grad: number[], t: number): number`
  - `recolorMasked(atlas: HTMLImageElement, mask: HTMLImageElement, slotColor: Map<number, number[]>, defaults: number[]): HTMLCanvasElement`
  - `tintByLuminance(atlas: HTMLImageElement, spray: number[]): HTMLCanvasElement`

- [ ] **Step 1: 순수 함수 두 개의 테스트 작성**

`recolorMasked` 와 `tintByLuminance` 는 `document` 를 쓰므로 node 환경에서 테스트하지 않는다. 밝기 그라데이션 계산은 순수하므로 테스트한다.

```ts
// tests/glass-city/recolor.test.ts
import { describe, expect, it } from "vitest";
import { sampleGradient, sprayGradient } from "../../app/glass-city/lib/recolor";

/** 10~14 칸이 어두움에서 밝음으로 가는 colorMap 16칸. */
const colorMap = [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0x111111, 0x333333, 0x555555, 0x777777, 0x999999,
  0xffffff,
];

describe("sprayGradient", () => {
  it("10~14 칸을 밝기순으로 뽑는다", () => {
    expect(sprayGradient(colorMap)).toEqual([
      0x111111, 0x333333, 0x555555, 0x777777, 0x999999,
    ]);
  });

  it("뒤섞여 있어도 밝기순으로 정렬한다", () => {
    const shuffled = [...colorMap];
    shuffled[10] = 0x999999;
    shuffled[14] = 0x111111;
    expect(sprayGradient(shuffled)).toEqual([
      0x111111, 0x333333, 0x555555, 0x777777, 0x999999,
    ]);
  });
});

describe("sampleGradient", () => {
  const grad = [0x000000, 0xffffff];

  it("t=0 은 가장 어두운 색", () => {
    expect(sampleGradient(grad, 0)).toBe(0x000000);
  });

  it("t=1 은 가장 밝은 색", () => {
    expect(sampleGradient(grad, 1)).toBe(0xffffff);
  });

  it("t=0.5 는 가운데로 섞는다", () => {
    expect(sampleGradient(grad, 0.5)).toBe(0x808080);
  });

  it("범위 밖은 양 끝으로 잡는다", () => {
    expect(sampleGradient(grad, -1)).toBe(0x000000);
    expect(sampleGradient(grad, 2)).toBe(0xffffff);
  });

  it("빈 그라데이션은 0", () => {
    expect(sampleGradient([], 0.5)).toBe(0);
  });

  it("색이 하나면 그 색", () => {
    expect(sampleGradient([0x123456], 0.7)).toBe(0x123456);
  });
});
```

- [ ] **Step 2: 테스트가 실패하는 걸 확인**

Run: `npm test`
Expected: FAIL — `Failed to resolve import ".../lib/recolor"`

- [ ] **Step 3: `lib/recolor.ts` 만들고 네 함수를 그대로 옮기기**

`lib/avatar.ts` 에서 아래 네 함수를 **코드 변경 없이** 잘라 옮기고 `export` 를 붙인다.

- `recolorMasked` (현재 `avatar.ts:189`)
- `sprayGradient` (`avatar.ts:330`)
- `sampleGradient` (`avatar.ts:338`)
- `tintByLuminance` (`avatar.ts:358`)

파일 머리에 설명을 둔다.

```ts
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
```

- [ ] **Step 4: `lib/avatar.ts` 에서 import 로 바꾸기**

옮긴 함수 자리에 import 를 넣는다.

```ts
import { recolorMasked, tintByLuminance } from "./recolor";
```

`sprayGradient` 와 `sampleGradient` 는 `tintByLuminance` 안에서만 불린다(`avatar.ts:359,379`). 그 함수가 같이 옮겨가므로 `avatar.ts` 는 두 함수를 더 쓰지 않는다 — import 에 넣지 않는다.

그 외 호출부 코드는 바꾸지 않는다.

- [ ] **Step 5: 테스트와 타입 확인**

Run: `npx tsc --noEmit && npm test && npm run lint`
Expected: 오류 없음, 전체 테스트 통과

- [ ] **Step 6: 아바타가 그대로 그려지는지 확인**

Run: `npm run dev`

`http://localhost:3000/glass-city` 코디 탭에서 머리·몸·장식·손 아이템을 고르고 색을 바꿔본다. 분리 전과 똑같이 보여야 한다. 손 아이템 색(밝기 기준)과 장식 색(마스크 기준) 둘 다 확인한다.

- [ ] **Step 7: 커밋**

```bash
git add app/glass-city/lib/recolor.ts app/glass-city/lib/avatar.ts tests/glass-city/recolor.test.ts
git commit -m "glass-city: 리컬러 함수를 recolor.ts 로 분리" \
  -m "빌라 가구도 같은 리컬러를 써야 해서 avatar.ts 에서 네 함수를 옮겼다. 동작은 바꾸지 않았다. 순수 함수인 그라데이션 계산에 테스트를 붙였다." \
  -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 8: 가구 리그와 방 자실 스프라이트 데이터 추출

`scripts/extract.mjs` 가 산출물 두 개를 더 만들게 한다. 런타임에 퍼니즈 서버를 치지 않는 원칙을 지키기 위함이다.

번들의 변수 이름은 빌드마다 바뀌므로, 아래 정규식은 변수명이 아니라 **값의 모양**에 걸었다.

**Files:**
- Modify: `app/glass-city/scripts/extract.mjs`
- Create: `app/glass-city/lib/data/furniture.json` (스크립트 산출)
- Create: `app/glass-city/lib/data/house-surfaces.json` (스크립트 산출)
- Modify: `app/glass-city/README.md` (데이터 표에 두 줄 추가)

**Interfaces:**
- Consumes: 없음
- Produces (JSON 모양):
  - `furniture.json` → `{ source, fetchedAt, count, items: { "<classNumber>:<style>": { classNumber, style, name, metadata, portrait } } }`
  - `house-surfaces.json` → `{ source, fetchedAt, wall: Surface, floor: Surface, door: Surface }` 이고 `Surface = { sprite: string; image: string; mask: string | null; width: number | null; height: number | null; defaults: number[] }`

- [ ] **Step 1: 추출 함수 두 개를 `extract.mjs` 에 추가**

기존 `extractImages` · `extractVendors` 와 같은 자리(번들 텍스트를 받는 함수들)에 둔다.

```js
/* ------------------------------------------------------- 가구 리그 */

/**
 * 가구·소품 리그 레지스트리를 뽑는다.
 *
 * 번들에 `prepare_furniture_assets.py` 가 만든 목록이 있다. 이름과 달리 가구만
 * 있는 게 아니다 — 머리(class 8) 20개, 장식(116) 29개, 가구(900) 17개, 얼음
 * 상자(901) 1개, 소품·수납이 나머지다. 방에 놓을 수 있는 것만 쓰는 건 앱에서
 * 카탈로그와 맞춰 가린다.
 */
function extractFurniture(bundle) {
  const items = {};
  const re =
    /id:`(\d+)-(\d+)`,classNumber:(\d+),style:(\d+),name:`([^`]*)`,metadata:`([^`]*)`,portrait:`([^`]*)`/g;
  for (const m of bundle.matchAll(re)) {
    const classNumber = Number(m[3]);
    const style = Number(m[4]);
    items[`${classNumber}:${style}`] = {
      classNumber,
      style,
      name: m[5],
      metadata: m[6],
      portrait: m[7],
    };
  }
  return items;
}

/* --------------------------------------------- 방 벽지·바닥·문 */

/**
 * 1칸 빌라 방을 조립할 스프라이트 정의를 뽑는다.
 *
 * 바닥·문은 번들의 `house:{floor:…,door:…}` 에 있고, 벽지는 `base:214:f0` 를
 * 따로 가리킨다. 바닥은 base + mask 쌍이라 마스크 리컬러가 되고, 벽지는
 * 마스크가 없어 밝기 리컬러로 간다.
 *
 * 크기는 2026-12-01 HAR 로 실측했다 — 벽지 231x210, 바닥 640x152, 문 88x210.
 */
function extractHouseSurfaces(bundle) {
  // house:{floor:{sprite:`…`,image:`…`,width:640,height:152,defaults:[…]},door:{…}}
  const houseRe =
    /house:\{floor:\{sprite:`([^`]+)`,image:`([^`]+)`,width:(\d+),height:(\d+),defaults:\[([^\]]+)\][^}]*\},door:\{sprite:`([^`]+)`,image:`([^`]+)`,width:(\d+),height:(\d+),defaults:\[([^\]]+)\]/;
  const h = houseRe.exec(bundle);
  if (!h) throw new Error('house 바닥·문 정의를 번들에서 못 찾음');

  const nums = (s) => s.split(',').map(Number);
  const floorImage = h[2];

  // 바닥 마스크: 색 리소스 레지스트리에 base/mask 쌍으로 들어 있다.
  const maskRe = new RegExp(
    `"${floorImage.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}":\\{"base":"[^"]+","mask":"([^"]+)"`,
  );
  const maskHit = maskRe.exec(bundle);

  // 벽지: sprite 가 base:214:f0 이고 defaults 를 든 객체.
  const wallRe = /sprite:`(base:214:f0)`,defaults:\[([^\]]+)\]/;
  const w = wallRe.exec(bundle);
  if (!w) throw new Error('벽지(base:214:f0) 정의를 번들에서 못 찾음');

  const wallImgRe = /"base:214:f0":\{"image":"([^"]+)"/;
  const wi = wallImgRe.exec(bundle);
  if (!wi) throw new Error('벽지 이미지 경로를 번들에서 못 찾음');

  return {
    wall: {
      sprite: w[1],
      image: wi[1],
      mask: null,
      width: 231,
      height: 210,
      defaults: nums(w[2]),
    },
    floor: {
      sprite: h[1],
      image: floorImage,
      mask: maskHit ? maskHit[1] : null,
      width: Number(h[3]),
      height: Number(h[4]),
      defaults: nums(h[5]),
    },
    door: {
      sprite: h[6],
      image: h[7],
      mask: null,
      width: Number(h[8]),
      height: Number(h[9]),
      defaults: nums(h[10]),
    },
  };
}
```

- [ ] **Step 2: `main()` 에서 두 함수를 부르고 파일로 쓰기**

기존 `images.json` · `vendors.json` 을 쓰는 자리 옆에 둔다. 기존 코드의 쓰기 방식(`writeFile` + `JSON.stringify`)을 그대로 따른다.

```js
// fetchBundles() 는 { source, text } 를 준다. images.json·vendors.json 과 같은
// source 값을 쓴다 — 번들 경로 배열이다.
const furniture = extractFurniture(bundle);
await writeFile(
  join(OUT_DIR, 'furniture.json'),
  JSON.stringify(
    {
      source,
      fetchedAt: new Date().toISOString(),
      count: Object.keys(furniture).length,
      items: furniture,
    },
    null,
    2,
  ),
);
console.log(`가구·소품 리그 ${Object.keys(furniture).length}개`);

const surfaces = extractHouseSurfaces(bundle);
await writeFile(
  join(OUT_DIR, 'house-surfaces.json'),
  JSON.stringify({ source, fetchedAt: new Date().toISOString(), ...surfaces }, null, 2),
);
console.log('방 벽지·바닥·문 정의 저장');
```

`source` 와 `bundle` 은 `main()` 이 `fetchBundles()` 에서 이미 꺼내 쓰는 값이다. 기존 `images.json` 쓰기 코드가 쓰는 변수명을 그대로 따른다.

- [ ] **Step 3: 스크립트 실행**

Run: `node app/glass-city/scripts/extract.mjs`
Expected: `가구·소품 리그 93개` 와 `방 벽지·바닥·문 정의 저장` 이 찍히고 파일 두 개가 생긴다

- [ ] **Step 4: 산출물 검증**

Run:
```bash
node -e "const f=require('./app/glass-city/lib/data/furniture.json');console.log(f.count, f.items['900:1'])"
node -e "const s=require('./app/glass-city/lib/data/house-surfaces.json');console.log(s.wall, s.floor.mask?'바닥 마스크 있음':'바닥 마스크 없음')"
```

Expected:
- `93` 과 `{ classNumber: 900, style: 1, name: '곡선 소파', metadata: '/data/furniture/item-900-1-…json', portrait: '/assets/furniture/…png' }`
- 벽지가 `231x210`, 바닥 마스크 있음

마스크가 없다고 나오면 Step 1의 `maskRe` 를 다시 본다 — 바닥은 base/mask 쌍으로 등록돼 있어야 한다.

- [ ] **Step 5: `README.md` 데이터 표에 두 줄 추가**

```markdown
| `furniture.json` | 가구·소품 리그 93개 (가구만이 아니다 — 머리·장식도 섞여 있다) | `node scripts/extract.mjs` |
| `house-surfaces.json` | 1칸 방의 벽지·바닥·문 스프라이트 정의 | 〃 |
```

- [ ] **Step 6: 커밋**

```bash
git add app/glass-city/scripts/extract.mjs app/glass-city/lib/data/furniture.json app/glass-city/lib/data/house-surfaces.json app/glass-city/README.md
git commit -m "glass-city: 가구 리그와 방 자실 스프라이트 데이터 추출" \
  -m "빌라 꾸미기 미리보기에 필요한 두 산출물을 extract.mjs 에 추가했다. 런타임에 퍼니즈 서버를 치지 않는 원칙을 지킨다." \
  -m "레지스트리 이름이 prepare_furniture_assets.py 라서 가구 전용으로 읽히지만 아니다 - 93개 중 가구(class 900)는 17개다." \
  -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 9: 가구 스프라이트 로더

리그를 받아 캔버스 한 장으로 그려 캐시한다. 색이 있으면 리컬러한다. 배치 가능한 아이템을 카탈로그와 맞춰 가린다.

풍선은 예외다. 가구 레지스트리에 없고 `held-items.json` 을 거쳐 `/data/balloon-rig.json` 에 있다. 두 곳을 합쳐 찾아야 한다.

**먼저 알아둘 것:** `CatalogItem` 에는 `classNumber` 와 `style` 필드가 **없다**(`lib/game-data.ts:186`). 아이템 키가 `"<classNumber>:<style>:<이름>"` 이고, 거기서 파싱하는 `partCoords` 가 `lib/avatar.ts:43` 에 있다. 가구 쪽에서 아바타 렌더러를 끌어오지 않도록 이 함수를 `lib/game-data.ts` 로 옮기는 게 Step 1이다.

**Files:**
- Create: `app/glass-city/lib/furniture.ts`
- Test: `tests/glass-city/furniture.test.ts`

**Interfaces:**
- Consumes: `SpriteBox` (Task 3), `recolorMasked` · `tintByLuminance` (Task 7), `furniture.json` (Task 8), `ALL_ITEMS` · `CatalogItem` · `normalizeKind` (`lib/game-data.ts`)
- Produces:
  - `partCoords(item: CatalogItem): { classNumber: number; style: number } | null` — `lib/game-data.ts` 로 이사
  - `interface FurnitureEntry { classNumber: number; style: number; name: string; metadata: string; portrait: string }`
  - `PLACEABLE_ITEMS: CatalogItem[]` — 방에 놓을 수 있는 카탈로그 아이템
  - `isPlaceable(item: CatalogItem): boolean`
  - `rigFor(item: CatalogItem): { metadata: string; portrait?: string } | null`
  - `loadSprite(item: CatalogItem, colorMap: number[] | null, facing: number): Promise<{ canvas: HTMLCanvasElement; box: SpriteBox }>`
  - `spriteBoxOf(item: CatalogItem, colorMap: number[] | null, facing: number): SpriteBox | null` — 이미 받아둔 것만, 없으면 null
  - `isOpaqueAt(item: CatalogItem, colorMap: number[] | null, facing: number, lx: number, ly: number): boolean`

`spriteBoxOf` 와 `isOpaqueAt` 이 `colorMap` 을 받는 이유는 캐시 키가 색을 포함하기 때문이다 — 색을 바꾸면 다른 스프라이트다. Task 11이 이 시그니처를 쓴다.

- [ ] **Step 1: `partCoords` 를 `lib/game-data.ts` 로 옮기기**

`lib/avatar.ts:43-56` 의 `partCoords` 를 잘라 `lib/game-data.ts` 로 **코드 변경 없이** 옮긴다. `CatalogItem` 만 쓰는 순수 함수라 거기가 제자리다. `avatar.ts` 에는 import 를 넣는다.

`avatar.ts` 는 현재 `game-data` 에서 타입만 가져온다(`import type { CatalogItem } from "./game-data";`). 값 import 를 한 줄 더한다.

```ts
// lib/avatar.ts
import { partCoords } from "./game-data";
import type { CatalogItem } from "./game-data";
```

`partCoords` 를 `avatar` 에서 가져오던 두 곳의 출처를 바꾼다.

- `lib/outfit.ts:3` — `import { accessoryHeadSlot, partCoords } from "./avatar";` → `accessoryHeadSlot` 만 남기고 `partCoords` 는 `./game-data` 에서 가져온다
- `OutfitBuilder.tsx:17` — import 목록에서 `partCoords` 를 빼고 `./lib/game-data` 에서 가져온다

Run: `grep -rn "partCoords" app/glass-city`
Expected: `lib/game-data.ts` 의 정의와 위 두 곳의 새 import 만 나온다. `lib/avatar.ts` 에는 정의가 남아 있지 않다.

- [ ] **Step 2: `partCoords` 테스트 작성**

키 파싱은 순수 함수라 테스트한다.

```ts
// tests/glass-city/game-data.test.ts
import { describe, expect, it } from "vitest";
import { ALL_ITEMS, partCoords } from "../../app/glass-city/lib/game-data";

describe("partCoords", () => {
  it("키에서 classNumber 와 style 을 뽑는다", () => {
    expect(partCoords({ key: "900:1:곡선 소파" } as never)).toEqual({
      classNumber: 900,
      style: 1,
    });
  });

  it("bundle: 키는 종류로 classNumber 를 메운다", () => {
    expect(partCoords({ key: "bundle:630:사자 머리", kind: "head" } as never)).toEqual({
      classNumber: 8,
      style: 630,
    });
  });

  it("알 수 없는 키는 null", () => {
    expect(partCoords({ key: "이상한키", kind: "object" } as never)).toBeNull();
  });

  it("카탈로그 아이템 대부분은 좌표를 안다", () => {
    const known = ALL_ITEMS.filter((i) => partCoords(i) !== null);
    expect(known.length).toBeGreaterThan(ALL_ITEMS.length * 0.9);
  });
});
```

Run: `npx tsc --noEmit && npm test`
Expected: 오류 없음, 이 스텝에서 더한 4개 통과

- [ ] **Step 3: 배치 가능 판정 테스트 작성**

로더 자체는 캔버스가 필요해 테스트하지 않는다. 어떤 아이템을 놓을 수 있는지 고르는 순수 로직만 테스트한다.

```ts
// tests/glass-city/furniture.test.ts
import { describe, expect, it } from "vitest";
import { ALL_ITEMS } from "../../app/glass-city/lib/game-data";
import { isPlaceable, PLACEABLE_ITEMS, rigFor } from "../../app/glass-city/lib/furniture";

describe("PLACEABLE_ITEMS", () => {
  it("가구·수납·물건·종이·주사위 말고는 안 들어간다", () => {
    const allowed = ["container", "dice", "furniture", "object", "paper"];
    const bad = PLACEABLE_ITEMS.filter((i) => !allowed.includes(i.kind));
    expect(bad.map((i) => `${i.name}(${i.kind})`)).toEqual([]);
  });

  it("가구가 적어도 하나는 들어간다", () => {
    expect(PLACEABLE_ITEMS.some((i) => i.kind === "furniture")).toBe(true);
  });

  it("머리나 몸은 안 들어간다", () => {
    expect(PLACEABLE_ITEMS.some((i) => i.kind === "head")).toBe(false);
    expect(PLACEABLE_ITEMS.some((i) => i.kind === "body")).toBe(false);
  });

  it("스프레이는 안 들어간다 — 방에 놓는 게 아니라 칠하는 데 쓴다", () => {
    expect(PLACEABLE_ITEMS.some((i) => i.kind === "spray")).toBe(false);
  });

  it("비어 있지 않다", () => {
    expect(PLACEABLE_ITEMS.length).toBeGreaterThan(0);
  });
});

describe("rigFor", () => {
  it("배치 가능한 아이템은 모두 리그를 찾는다", () => {
    const missing = PLACEABLE_ITEMS.filter((i) => rigFor(i) === null).map((i) => i.name);
    expect(missing).toEqual([]);
  });

  it("풍선도 리그를 찾는다 — 가구 레지스트리에 없고 balloon-rig.json 에 있다", () => {
    const balloon = ALL_ITEMS.find((i) => i.name === "풍선");
    expect(balloon).toBeDefined();
    expect(isPlaceable(balloon!)).toBe(true);
    expect(rigFor(balloon!)?.metadata).toContain("balloon");
  });

  it("머리는 리그를 찾지 않는다", () => {
    const head = ALL_ITEMS.find((i) => i.kind === "head");
    expect(rigFor(head!)).toBeNull();
  });
});
```

- [ ] **Step 4: 테스트가 실패하는 걸 확인**

Run: `npm test`
Expected: FAIL — `Failed to resolve import ".../lib/furniture"`

- [ ] **Step 5: `lib/furniture.ts` 작성**

```ts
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
 */
export function rigFor(item: CatalogItem): { metadata: string; portrait?: string } | null {
  if (!isPlaceable(item)) return null;
  const c = partCoords(item);
  if (!c) return null;
  const direct = RIGS[`${c.classNumber}:${c.style}`];
  if (direct) return direct;
  const held = HELD[String(c.style)];
  if (held) return { metadata: held.metadata };
  return null;
}
```

이어서 리그 로딩과 캔버스 합성을 쓴다. `lib/avatar.ts` 의 `loadRig` · `loadImg` · `drawRig` 와 같은 모양으로 가되, 이 파일 안에 따로 둔다 — `avatar.ts` 의 것은 아바타의 슬롯·부착 개념이 섞여 있어 그대로 쓰기 어렵다.

```ts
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
```

- [ ] **Step 6: 테스트가 통과하는 걸 확인**

Run: `npm test`
Expected: PASS — 이 스텝에서 더한 9개 통과

`rigFor` 테스트에서 빠진 아이템이 나오면, 그 아이템의 `classNumber:style` 이 `furniture.json` 과 `held-items.json` 중 어디에도 없는 것이다. 어느 쪽에 있어야 하는지 확인하고 Task 8의 추출을 고친다.

- [ ] **Step 7: 타입과 린트 확인**

Run: `npx tsc --noEmit && npm run lint`
Expected: 오류 없음

- [ ] **Step 8: 커밋**

```bash
git add app/glass-city/lib/furniture.ts tests/glass-city/furniture.test.ts
git commit -m "glass-city: 가구 스프라이트 로더" \
  -m "리그를 받아 캔버스 한 장으로 그려 색·방향별로 캐시한다. 히트테스트용 알파 채널도 한 번만 꺼내 캐시한다 - 매번 getImageData 를 부르면 드래그가 끊긴다." \
  -m "리그는 두 곳에서 찾는다. 풍선만 가구 레지스트리에 없고 balloon-rig.json 에 있다." \
  -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 10: 방 배경 합성과 캔버스 렌더

벽지·바닥을 조립하고, 가구를 깊이 순으로 겹쳐 그린다.

**Files:**
- Create: `app/glass-city/lib/room-render.ts`
- Modify: `app/glass-city/lib/room.ts` (상수 재사용만, 변경 없음)

**Interfaces:**
- Consumes: `CANVAS_W` · `CANVAS_H` · `WALL_H` · `FLOOR_H` · `FLOOR_TOP` · `Placement` · `sortedForDraw` · `toScreen` (Task 1~3), `loadSprite` (Task 9), `recolorMasked` · `tintByLuminance` (Task 7), `house-surfaces.json` (Task 8)
- Produces:
  - `interface RoomColors { wall: number[] | null; floor: number[] | null }`
  - `loadSurfaces(colors: RoomColors): Promise<{ wall: CanvasImageSource; floor: CanvasImageSource }>`
  - `drawRoom(cx: CanvasRenderingContext2D, opts: { placements: Placement[]; items: Map<string, CatalogItem>; colors: RoomColors; selectedId: string | null }): Promise<void>`
  - `WALL_DEFAULTS: number[]` · `FLOOR_DEFAULTS: number[]` — 기본 colorMap

- [ ] **Step 1: `lib/room-render.ts` 작성**

테스트는 붙이지 않는다 — 캔버스 픽셀 출력은 스펙에서 테스트 대상이 아니다. 대신 Step 3의 눈으로 확인하는 절차를 반드시 따른다.

```ts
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
```

- [ ] **Step 2: 타입과 린트 확인**

Run: `npx tsc --noEmit && npm run lint && npm test`
Expected: 오류 없음, 전체 테스트 통과

- [ ] **Step 3: 커밋**

```bash
git add app/glass-city/lib/room-render.ts
git commit -m "glass-city: 방 배경 합성과 캔버스 렌더" \
  -m "벽지는 231px 타일을 가로로 반복하고 바닥은 640px 를 중앙 정렬한다. 벽지는 밝기 리컬러, 바닥은 마스크 리컬러로 간다 - 게임의 판정과 같다." \
  -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 11: 방 탭 UI

캔버스와 배치 목록을 붙이고, 드래그·선택·색칠·제거를 붙인다. 이 태스크로 기능이 눈에 보이게 된다.

**Files:**
- Create: `app/glass-city/RoomBuilder.tsx`
- Modify: `app/glass-city/page.tsx` (탭 추가, 배치 상태와 저장)
- Modify: `app/glass-city/glass-city.module.css` (방 탭 스타일)

**Interfaces:**
- Consumes: `Placement` · `hitTest` · `clampX` · `clampY` · `toScreen` · `cartFromPlacements` · `mergeCart` · `CANVAS_W` · `CANVAS_H` (Task 1~4), `PLACEABLE_ITEMS` · `loadSprite` · `spriteBoxOf` · `isOpaqueAt` (Task 9), `drawRoom` · `RoomColors` · `WALL_DEFAULTS` · `FLOOR_DEFAULTS` (Task 10), `HOME_SPRAYS` (Step 2에서 추가)
- Produces:
  - `RoomBuilder` 기본 내보내기
  - `HOME_SPRAYS: HairSpray[]` in `lib/game-data.ts` — 집용 스프레이 9색

- [ ] **Step 1: `lib/game-data.ts` 에 집용 스프레이 목록 추가**

`HAIR_SPRAYS` · `BODY_SPRAYS` 바로 아래에 한 줄 넣는다. `spraysFor` 가 이미 있다.

```ts
/** 집용 스프레이. 벽지·바닥·바닥에 놓인 물건을 칠한다(canType 2). */
export const HOME_SPRAYS: HairSpray[] = spraysFor("집용");
```

- [ ] **Step 2: 집용 스프레이가 비어 있지 않은지 테스트**

```ts
// tests/glass-city/furniture.test.ts 끝에 덧붙인다
import { HOME_SPRAYS } from "../../app/glass-city/lib/game-data";

describe("HOME_SPRAYS", () => {
  it("집용 스프레이가 있다", () => {
    expect(HOME_SPRAYS.length).toBeGreaterThan(0);
  });

  it("모두 colorMap 을 들고 있다", () => {
    expect(HOME_SPRAYS.every((s) => s.colorMap.length === 16)).toBe(true);
  });
});
```

Run: `npm test`
Expected: PASS — 이 스텝에서 더한 2개 통과

- [ ] **Step 3: `RoomBuilder.tsx` 작성**

```tsx
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./glass-city.module.css";
import ItemCombobox from "./ItemCombobox";
import { isOpaqueAt, PLACEABLE_ITEMS, spriteBoxOf } from "./lib/furniture";
import { HOME_SPRAYS } from "./lib/game-data";
import type { CatalogItem } from "./lib/game-data";
// 기본색은 colorMap: null 로 두고 loadSurfaces 가 처리한다. WALL_DEFAULTS·
// FLOOR_DEFAULTS 를 여기서 쓸 일이 없어 import 하지 않는다.
import { drawRoom } from "./lib/room-render";
import type { RoomColors } from "./lib/room-render";
import { CANVAS_H, CANVAS_W, clampX, clampY, hitTest } from "./lib/room";
import type { Placement } from "./lib/room";

interface Props {
  placements: Placement[];
  onChange: (next: Placement[]) => void;
  colors: RoomColors;
  onColors: (next: RoomColors) => void;
}

/** 방 가운데 즈음. 새 가구를 여기에 놓는다. */
const DROP_X = 256;
const DROP_Y = 260;

let seq = 0;
function nextId(): string {
  seq += 1;
  return `p${Date.now().toString(36)}-${seq}`;
}

export default function RoomBuilder({ placements, onChange, colors, onColors }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null);

  const itemByKey = useMemo(
    () => new Map(PLACEABLE_ITEMS.map((i) => [i.key, i])),
    [],
  );

  const selected = placements.find((p) => p.id === selectedId) ?? null;
  const selectedItem = selected ? itemByKey.get(selected.itemKey) ?? null : null;

  // 배치·색이 바뀌면 다시 그린다. 스프라이트를 받는 동안에도 몇 프레임 더 그린다.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cx = canvas.getContext("2d");
    if (!cx) return;

    let alive = true;
    let frames = 0;
    const tick = () => {
      if (!alive) return;
      void drawRoom(cx, { placements, items: itemByKey, colors, selectedId });
      frames += 1;
      // 스프라이트가 늦게 도착할 수 있어 잠깐 더 돌린다.
      if (frames < 30) requestAnimationFrame(tick);
    };
    tick();
    return () => {
      alive = false;
    };
  }, [placements, colors, selectedId, itemByKey]);

  /** 캔버스 좌표로 바꾼다. CSS 로 확대돼 있어도 맞게. */
  const toCanvas = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget;
    const r = canvas.getBoundingClientRect();
    return {
      sx: ((e.clientX - r.left) / r.width) * CANVAS_W,
      sy: ((e.clientY - r.top) / r.height) * CANVAS_H,
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { sx, sy } = toCanvas(e);
    const hit = hitTest(
      placements,
      sx,
      sy,
      (p) => {
        const item = itemByKey.get(p.itemKey);
        return item ? spriteBoxOf(item, p.colorMap, p.facing) : null;
      },
      (p, lx, ly) => {
        const item = itemByKey.get(p.itemKey);
        return item ? isOpaqueAt(item, p.colorMap, p.facing, lx, ly) : false;
      },
    );
    setSelectedId(hit?.id ?? null);
    if (hit) {
      dragRef.current = { id: hit.id, dx: sx - hit.x, dy: sy - hit.y };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { sx, sy } = toCanvas(e);
    onChange(
      placements.map((p) =>
        p.id === drag.id ? { ...p, x: clampX(sx - drag.dx), y: clampY(sy - drag.dy) } : p,
      ),
    );
  };

  const endDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current) e.currentTarget.releasePointerCapture(e.pointerId);
    dragRef.current = null;
  };

  const place = useCallback(
    (item: CatalogItem) => {
      const p: Placement = {
        id: nextId(),
        itemKey: item.key,
        x: DROP_X,
        y: DROP_Y,
        facing: 0,
        colorMap: null,
      };
      onChange([...placements, p]);
      setSelectedId(p.id);
    },
    [placements, onChange],
  );

  const update = (id: string, patch: Partial<Placement>) => {
    onChange(placements.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const remove = (id: string) => {
    onChange(placements.filter((p) => p.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  /** 선택된 가구를 방향키로 1px 민다. 캔버스를 못 쓰는 상황을 위한 길이다. */
  const onListKeyDown = (e: React.KeyboardEvent) => {
    if (!selected) return;
    const step = e.shiftKey ? 10 : 1;
    const moves: Record<string, Partial<Placement>> = {
      ArrowLeft: { x: clampX(selected.x - step) },
      ArrowRight: { x: clampX(selected.x + step) },
      ArrowUp: { y: clampY(selected.y - step) },
      ArrowDown: { y: clampY(selected.y + step) },
    };
    const patch = moves[e.key];
    if (patch) {
      e.preventDefault();
      update(selected.id, patch);
    }
  };

  return (
    <div className={styles.roomTab}>
      <section className={styles.roomStage}>
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className={styles.roomCanvas}
          aria-label="빌라 방 미리보기"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />
        <p className={styles.muted}>
          가구를 끌어 옮길 수 있어요. 오른쪽 목록에서 고른 뒤 방향키로도 밀 수 있어요.
        </p>

        <div className={styles.roomSurfaces}>
          <label>
            벽지
            <select
              value={colors.wall?.join(",") ?? ""}
              onChange={(e) =>
                onColors({
                  ...colors,
                  wall: e.target.value ? e.target.value.split(",").map(Number) : null,
                })
              }
            >
              <option value="">기본색</option>
              {HOME_SPRAYS.map((s) => (
                <option key={s.name} value={s.colorMap.join(",")}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            바닥
            <select
              value={colors.floor?.join(",") ?? ""}
              onChange={(e) =>
                onColors({
                  ...colors,
                  floor: e.target.value ? e.target.value.split(",").map(Number) : null,
                })
              }
            >
              <option value="">기본색</option>
              {HOME_SPRAYS.map((s) => (
                <option key={s.name} value={s.colorMap.join(",")}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <aside className={styles.roomSide}>
        <h3 className={styles.sideTitle}>가구 놓기</h3>
        <ItemCombobox
          options={PLACEABLE_ITEMS}
          value=""
          onChange={(key) => {
            const item = itemByKey.get(key);
            if (item) place(item);
          }}
          placeholder="가구·수납·물건 찾기"
        />

        <h3 className={styles.sideTitle}>배치한 가구 {placements.length}개</h3>
        {placements.length === 0 ? (
          <p className={styles.muted}>위에서 가구를 골라 방에 놓아 보세요.</p>
        ) : (
          <ul className={styles.roomList} onKeyDown={onListKeyDown}>
            {placements.map((p) => {
              const item = itemByKey.get(p.itemKey);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className={p.id === selectedId ? styles.roomListSel : styles.roomListBtn}
                    aria-pressed={p.id === selectedId}
                    onClick={() => setSelectedId(p.id)}
                  >
                    {item?.name ?? p.itemKey}
                  </button>
                  <button
                    type="button"
                    className={styles.cartRemove}
                    aria-label={`${item?.name ?? "가구"} 빼기`}
                    onClick={() => remove(p.id)}
                  >
                    ✕
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {selected && (
          <div className={styles.roomInspector}>
            <h3 className={styles.sideTitle}>{selectedItem?.name ?? "선택한 가구"}</h3>
            <label>
              좌우
              <input
                type="number"
                value={selected.x}
                onChange={(e) => update(selected.id, { x: clampX(Number(e.target.value)) })}
              />
            </label>
            <label>
              앞뒤
              <input
                type="number"
                value={selected.y}
                onChange={(e) => update(selected.id, { y: clampY(Number(e.target.value)) })}
              />
            </label>
            <label>
              색
              <select
                value={selected.colorMap?.join(",") ?? ""}
                onChange={(e) =>
                  update(selected.id, {
                    colorMap: e.target.value ? e.target.value.split(",").map(Number) : null,
                  })
                }
              >
                <option value="">기본색</option>
                {HOME_SPRAYS.map((s) => (
                  <option key={s.name} value={s.colorMap.join(",")}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={styles.ghostBtn}
              onClick={() => update(selected.id, { facing: (selected.facing + 1) % 4 })}
            >
              방향 전환
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
```

`ItemCombobox` 의 props 는 `{ options, value, onChange, placeholder }` 다(`ItemCombobox.tsx:9-14`). 고른 값을 들고 있을 필요가 없으니 `value` 는 빈 문자열로 고정하고, `onChange` 가 올 때마다 방에 하나 놓는다 — 같은 가구를 연달아 고르면 연달아 놓인다.

`itemByKey` 는 `PLACEABLE_ITEMS` 로 만든 Map 이라 `onChange` 가 주는 키를 바로 찾을 수 있다.

- [ ] **Step 4: `page.tsx` 에 방 탭 붙이기**

```tsx
import RoomBuilder from "./RoomBuilder";
import { cartFromPlacements, mergeCart } from "./lib/room";
import type { Placement } from "./lib/room";
import type { RoomColors } from "./lib/room-render";

type Tab = "map" | "items" | "outfit" | "room";

const ROOM_STORAGE_KEY = "glass-city-room";

const [placements, setPlacements] = useState<Placement[]>([]);
const [roomColors, setRoomColors] = useState<RoomColors>({ wall: null, floor: null });

// 배치도 새로고침해도 남도록 저장한다.
useEffect(() => {
  try {
    const saved = localStorage.getItem(ROOM_STORAGE_KEY);
    if (!saved) return;
    const parsed = JSON.parse(saved);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (Array.isArray(parsed?.placements)) setPlacements(parsed.placements);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (parsed?.colors) setRoomColors(parsed.colors);
  } catch {
    /* 저장소를 못 써도 앱은 돈다 */
  }
}, []);

useEffect(() => {
  try {
    localStorage.setItem(
      ROOM_STORAGE_KEY,
      JSON.stringify({ placements, colors: roomColors }),
    );
  } catch {
    /* 무시 */
  }
}, [placements, roomColors]);

// 장바구니는 손으로 담은 것과 배치에서 파생된 것을 합쳐 보여준다.
const fullCart = useMemo(
  () => mergeCart(cart, cartFromPlacements(placements)),
  [cart, placements],
);
```

`TABS` 에 한 줄 넣는다.

```tsx
{ id: "room", label: "빌라 꾸미기", badge: placements.length || undefined },
```

탭 내용에 분기를 넣고, `ShoppingCart` 에 `fullCart` 를 넘긴다.

```tsx
{tab === "room" && (
  <RoomBuilder
    placements={placements}
    onChange={setPlacements}
    colors={roomColors}
    onColors={setRoomColors}
  />
)}
```

`cart` 를 넘기던 `ShoppingCart` 호출을 `fullCart` 로 바꾼다. `onRemove` 는 손으로 담은 줄만 뺄 수 있으므로, 배치에서 온 줄(`source === "room"`)이면 방 탭으로 보낸다.

```tsx
<ShoppingCart
  cart={fullCart}
  onRemove={(key) => {
    if (fullCart.find((l) => l.key === key)?.source === "room") {
      setTab("room");
      return;
    }
    setCart((prev) => prev.filter((l) => l.key !== key));
  }}
  onChangeQty={changeQty}
  onClear={() => setCart([])}
  onGoToRegion={goToRegion}
/>
```

- [ ] **Step 5: `glass-city.module.css` 에 방 탭 스타일 추가**

`.outfitTab` 등 기존 탭 레이아웃 클래스 바로 아래에 두고, 같은 토큰·간격을 쓴다.

```css
.roomTab {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 20rem;
  gap: 1.5rem;
  align-items: start;
}

.roomStage {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.roomCanvas {
  width: 100%;
  max-width: 512px;
  height: auto;
  image-rendering: pixelated;
  border-radius: 0.5rem;
  touch-action: none;
}

.roomSurfaces {
  display: flex;
  gap: 1rem;
  flex-wrap: wrap;
}

.roomSide {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.roomList {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.roomList li {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.roomListBtn,
.roomListSel {
  flex: 1;
  text-align: left;
  background: none;
  border: 1px solid transparent;
  border-radius: 0.375rem;
  padding: 0.375rem 0.5rem;
  cursor: pointer;
}

.roomListSel {
  border-color: #2f6fed;
}

.roomInspector {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.roomInspector label {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
}

@media (max-width: 52rem) {
  .roomTab {
    grid-template-columns: minmax(0, 1fr);
  }
}
```

`touch-action: none` 은 모바일에서 드래그가 스크롤로 먹히지 않게 하려고 넣는다. 기존 CSS 가 색을 변수로 쓰면 `#2f6fed` 대신 그 변수를 쓴다.

- [ ] **Step 6: 타입·린트·테스트 확인**

Run: `npx tsc --noEmit && npm run lint && npm test`
Expected: 오류 없음, 전체 테스트 통과

- [ ] **Step 7: 브라우저에서 끝까지 확인**

Run: `npm run dev`

`http://localhost:3000/glass-city` 에서 확인할 것:

1. "빌라 꾸미기" 탭이 보인다
2. 가구를 하나 놓으면 방 그림에 나온다 — 벽지 위, 바닥 아래로 나뉘어 보인다
3. 가구를 끌어 옮길 수 있고, 뒤로 끌면(위로) 다른 가구 뒤로 들어간다
4. 가구 두 개를 겹쳐 놓고 앞것의 투명한 부분을 클릭하면 뒤것이 잡힌다
5. 벽지·바닥 색을 바꾸면 방 색이 바뀐다
6. 가구 색을 바꾸면 그 가구만 바뀐다
7. 같은 의자를 4개 놓고 코디·장바구니 탭에 가면 `×4` 와 4배 금액이 보인다
8. 장바구니에서 배치로 온 줄의 ✕ 를 누르면 방 탭으로 넘어간다
9. 새로고침해도 배치와 색이 남아 있다
10. 브라우저 콘솔에 오류가 없다
11. 창을 좁혀 한 칸으로 접히는지 본다
12. 캔버스를 쓰지 않고 목록에서 가구를 고른 뒤 방향키로 밀어본다

3번에서 앞뒤 순서가 거꾸로면 `toScreen` 이나 `sortedForDraw` 가 아니라 `drawRoom` 의 그리는 순서를 본다.

2번에서 벽지·바닥 비율이 실제 게임과 달라 보이면 `lib/room.ts` 의 `WALL_H` · `FLOOR_H` 만 고친다. 다른 코드는 이 두 상수에서 파생된다.

- [ ] **Step 8: 커밋**

```bash
git add app/glass-city/RoomBuilder.tsx app/glass-city/page.tsx app/glass-city/glass-city.module.css app/glass-city/lib/game-data.ts tests/glass-city/furniture.test.ts
git commit -m "glass-city: 빌라 꾸미기 탭" \
  -m "방 캔버스에 가구를 끌어 놓고 벽지·바닥·가구 색을 입혀본다. 배치한 개수가 장바구니 수량이 되어 총액과 동선에 합쳐진다." \
  -m "캔버스는 가구 하나씩 포커스를 받을 수 없어서, 옆 목록에서 고른 뒤 방향키로 미는 길을 함께 둔다." \
  -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 12: 스프레이를 장바구니에 반영

쓴 색마다 집용 스프레이를 1개씩 담고 칠한 횟수를 함께 보여준다. 카탈로그에 캔 하나의 충전 횟수(`charges`)가 없어 필요한 캔 수를 계산할 수 없다.

**Files:**
- Modify: `app/glass-city/lib/room.ts`
- Modify: `app/glass-city/page.tsx`
- Modify: `app/glass-city/ShoppingCart.tsx`
- Test: `tests/glass-city/room.test.ts`

**Interfaces:**
- Consumes: `Placement` · `CartLine` (Task 4), `RoomColors` (Task 10), `HOME_SPRAYS` (Task 11)
- Produces:
  - `sprayUsage(placements: Placement[], colors: RoomColors, sprays: { key: string; colorMap: number[] }[]): { key: string; times: number }[]`
  - `cartFromSprays(usage: { key: string; times: number }[]): CartLine[]`

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
import { cartFromSprays, sprayUsage } from "../../app/glass-city/lib/room";

const mint = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const navy = [9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9];
const sprays = [
  { key: "175:1", colorMap: mint },
  { key: "175:2", colorMap: navy },
];

describe("sprayUsage", () => {
  it("아무 색도 안 쓰면 빈 목록", () => {
    expect(sprayUsage([], { wall: null, floor: null }, sprays)).toEqual([]);
  });

  it("벽지와 바닥에 같은 색을 쓰면 2회", () => {
    expect(sprayUsage([], { wall: mint, floor: mint }, sprays)).toEqual([
      { key: "175:1", times: 2 },
    ]);
  });

  it("가구에 쓴 색도 센다", () => {
    const ps: Placement[] = [
      { id: "a", itemKey: "900:3", x: 0, y: 0, facing: 0, colorMap: mint },
      { id: "b", itemKey: "900:3", x: 0, y: 0, facing: 0, colorMap: navy },
    ];
    expect(sprayUsage(ps, { wall: null, floor: null }, sprays)).toEqual([
      { key: "175:1", times: 1 },
      { key: "175:2", times: 1 },
    ]);
  });

  it("목록에 없는 colorMap 은 센다", () => {
    const ps: Placement[] = [
      { id: "a", itemKey: "900:3", x: 0, y: 0, facing: 0, colorMap: [0] },
    ];
    expect(sprayUsage(ps, { wall: null, floor: null }, sprays)).toEqual([]);
  });
});

describe("cartFromSprays", () => {
  it("쓴 색마다 1개씩 담는다 — 칠한 횟수와 무관하게", () => {
    expect(cartFromSprays([{ key: "175:1", times: 7 }])).toEqual([
      { key: "175:1", qty: 1, source: "room" },
    ]);
  });

  it("빈 사용량은 빈 장바구니", () => {
    expect(cartFromSprays([])).toEqual([]);
  });
});
```

- [ ] **Step 2: 테스트가 실패하는 걸 확인**

Run: `npm test`
Expected: FAIL — `sprayUsage is not a function`

- [ ] **Step 3: `lib/room.ts` 에 구현 추가**

```ts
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
```

- [ ] **Step 4: 테스트가 통과하는 걸 확인**

Run: `npm test`
Expected: PASS — 이 태스크에서 더한 6개 통과

- [ ] **Step 5: `page.tsx` 에서 스프레이를 장바구니에 합치기**

```tsx
import { cartFromSprays, sprayUsage } from "./lib/room";
import { HOME_SPRAYS } from "./lib/game-data";

const sprayLines = useMemo(() => {
  const sprays = HOME_SPRAYS.map((s) => ({ key: s.key, colorMap: s.colorMap }));
  return sprayUsage(placements, roomColors, sprays);
}, [placements, roomColors]);

const fullCart = useMemo(
  () =>
    mergeCart(
      cart,
      [...cartFromPlacements(placements), ...cartFromSprays(sprayLines)],
    ),
  [cart, placements, sprayLines],
);
```

`HairSpray` 에는 `key` 가 없다(`lib/game-data.ts:390`). 먼저 넣어야 한다.

`buildPlan` 이 찾을 수 있어야 하므로 키는 `CatalogItem.key` 와 **똑같이** 만들어야 한다. 그 키는 `itemKey(name, classNumber, style)` = `` `${classNumber}:${style}:${name}` `` 이고, 이름은 접미사를 **떼기 전** 원본(`"짙은 녹색 (집용)"`)이다. `spraysFor` 가 표시용으로 접미사를 떼므로 순서를 조심해야 한다.

```ts
export interface HairSpray {
  /** 카탈로그 아이템 키. 장바구니에 담으려면 CatalogItem.key 와 같아야 한다. */
  key: string;
  name: string;
  price: number;
  swatch: string | null;
  colorMap: number[];
  region: Region | null;
}

function spraysFor(suffix: string): HairSpray[] {
  return PRODUCTS.filter((p) => p.kind === "spray" && p.name.includes(suffix) && p.colorMap)
    .map((p) => ({
      // 키는 접미사를 떼기 전 원본 이름으로 만든다.
      key: itemKey(p.name, p.classNumber, p.style),
      name: p.name.replace(new RegExp(`\s*\(${suffix}\)\s*`), ""),
      price: p.price,
      swatch: swatchFromColorMap(p.colorMap),
      colorMap: p.colorMap as number[],
      region: regionOfProduct(p),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
```

이 키가 실제로 카탈로그에 있는지 테스트로 묶는다.

```ts
// tests/glass-city/furniture.test.ts 에 덧붙인다
import { ALL_ITEMS, HOME_SPRAYS } from "../../app/glass-city/lib/game-data";

describe("HOME_SPRAYS 키", () => {
  it("모든 집용 스프레이 키가 카탈로그에 있다", () => {
    const keys = new Set(ALL_ITEMS.map((i) => i.key));
    expect(HOME_SPRAYS.filter((s) => !keys.has(s.key)).map((s) => s.name)).toEqual([]);
  });
});
```

`sprayLines` 를 `ShoppingCart` 에도 넘긴다.

```tsx
<ShoppingCart cart={fullCart} sprayUsage={sprayLines} ... />
```

- [ ] **Step 6: `ShoppingCart.tsx` 에 칠한 횟수 보여주기**

Props 에 한 줄 더 받는다.

```tsx
sprayUsage?: { key: string; times: number }[];
```

줄 렌더링에서 스프레이면 횟수를 덧붙인다.

```tsx
const timesByKey = useMemo(
  () => new Map((sprayUsage ?? []).map((u) => [u.key, u.times])),
  [sprayUsage],
);

// 줄 안에서
{timesByKey.has(line.item.key) && (
  <span className={styles.dim}>
    {timesByKey.get(line.item.key)}회 칠함 · 캔 하나로 몇 번 칠할 수 있는지는
    게임에서 확인하세요
  </span>
)}
```

- [ ] **Step 7: 타입·린트·테스트 확인**

Run: `npx tsc --noEmit && npm run lint && npm test`
Expected: 오류 없음, 전체 테스트 통과

- [ ] **Step 8: 브라우저에서 확인**

Run: `npm run dev`

1. 벽지와 바닥에 같은 색을 쓰고 장바구니를 보면 그 스프레이가 1개 담겨 있고 "2회 칠함" 이 보인다
2. 가구 하나에 다른 색을 쓰면 스프레이 줄이 하나 더 생긴다
3. 색을 기본색으로 되돌리면 그 스프레이 줄이 사라진다
4. 스프레이 가격이 합계에 들어간다

- [ ] **Step 9: 커밋**

```bash
git add app/glass-city/lib/room.ts app/glass-city/page.tsx app/glass-city/ShoppingCart.tsx app/glass-city/lib/game-data.ts tests/glass-city/room.test.ts
git commit -m "glass-city: 스프레이를 장바구니에 반영" \
  -m "쓴 색마다 집용 스프레이를 1개씩 담고 칠한 횟수를 함께 보여준다. 카탈로그에 캔 하나의 충전 횟수가 없어서 - 소지한 아이템 인스턴스에만 있는 서버 필드다 - 몇 캔이 필요한지는 계산하지 않고 게임에서 확인할 일로 남긴다." \
  -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

## 되돌아보기

구현을 마치면 spec 과 맞는지 확인한다.

- `WALL_H` · `FLOOR_H` 가 실제 게임 방과 맞는가. 안 맞으면 이 두 상수만 고친다
- 배치 가능한 35개 아이템이 모두 그려지는가. `rigFor` 테스트가 빈 배열을 내는지 본다
- 풍선이 그려지는가. 이 기능의 출발점이었고 리그가 다른 곳에 있는 유일한 아이템이다
