import { describe, expect, it } from "vitest";
import {
  BOUNDS,
  CANVAS_H,
  CANVAS_W,
  clampX,
  clampZ,
  bringToFront,
  normalizePlacements,
  sendToBack,
  clampY,
  FLOOR_IMG_TOP,
  DEPTH_ORIGIN,
  clampDragX,
  clampDragY,
  byDepth,
  sortedForDraw,
  toScreen,
  fromScreen,
  stepForward,
  stepBackward,
  hitTest,
  cartFromPlacements,
  cartFromSprays,
  mergeCart,
  addToCart,
  parseStoredCart,
  setQty,
  sprayUsage,
  toggleCart,
} from "../../app/glass-city/lib/room";
import type { Placement, SpriteBox, CartLine } from "../../app/glass-city/lib/room";
import { ALL_ITEMS, HOME_SPRAYS } from "../../app/glass-city/lib/game-data";

describe("방 좌표 한계", () => {
  it("숫자칸 한계는 게임 번들의 Ze 와 같다", () => {
    expect(BOUNDS.x).toEqual([-512, 1024]);
    expect(BOUNDS.y).toEqual([0, 512]);
    expect(BOUNDS.z).toEqual([-576, 576]);
  });

  it("끌 때의 한계는 그보다 좁다 — 번들의 We() 와 같다", () => {
    expect(clampDragX(-100)).toBe(14);
    expect(clampDragX(9999)).toBe(498);
    expect(clampDragY(0)).toBe(20);
    expect(clampDragY(9999)).toBe(500);
  });

  it("장면은 512x288 이고 깊이 기준선과 바닥 그림 시작선은 다른 값이다", () => {
    expect(CANVAS_W).toBe(512);
    expect(CANVAS_H).toBe(288);
    expect(DEPTH_ORIGIN).toBe(176);
    expect(FLOOR_IMG_TOP).toBe(202);
  });
});

describe("clampX", () => {
  it("범위 안의 값은 그대로 둔다", () => {
    expect(clampX(240)).toBe(240);
  });

  it("범위 밖은 경계로 잡는다", () => {
    expect(clampX(-9999)).toBe(-512);
    expect(clampX(9999)).toBe(1024);
  });

  it("소수는 반올림한다", () => {
    expect(clampX(240.6)).toBe(241);
  });
});

describe("clampY", () => {
  it("범위 밖은 경계로 잡는다", () => {
    expect(clampY(-5)).toBe(0);
    expect(clampY(9999)).toBe(512);
  });
});

/** 테스트용 배치 한 개. */
function at(id: string, x: number, y: number, z = 0, seq = 0): Placement {
  return { id, itemKey: `900:${id}`, x, y, z, seq, facing: 0, colorMap: null };
}

/** 같은 아이템을 여러 번 놓는 테스트용 배치. */
function placed(itemKey: string, id: string): Placement {
  return { id, itemKey, x: 100, y: 100, z: 0, seq: 0, facing: 0, colorMap: null };
}

describe("toScreen", () => {
  it("좌우는 그대로 화면 x 가 된다", () => {
    expect(toScreen(240, 20).sx).toBe(240);
  });

  it("앞뒤 0 은 깊이 기준선", () => {
    expect(toScreen(240, 0).sy).toBe(DEPTH_ORIGIN);
  });

  it("앞뒤 맨 앞(512)은 기준선에서 92px 아래 — 게임의 173/1.875 와 같다", () => {
    expect(toScreen(240, 512).sy).toBe(268);
  });

  it("앞뒤 1 당 0.18px 내려간다", () => {
    expect(toScreen(240, 256).sy).toBe(222);
  });

  it("범위 밖 좌표도 자르지 않고 그대로 투영한다 — 화면 밖 배치가 게임에 있다", () => {
    expect(toScreen(-50, 0)).toEqual({ sx: -50, sy: 176 });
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

/** 가로 40 세로 40, 바닥 가운데가 앵커인 네모 스프라이트. */
const box40 = (): SpriteBox => ({ w: 40, h: 40, anchorX: 20, anchorY: 40 });

describe("높이(z)", () => {
  it("-576 아래와 576 위만 잘라낸다 — 음수 높이도 게임에 있다", () => {
    expect(clampZ(-38)).toBe(-38);
    expect(clampZ(-9999)).toBe(-576);
    expect(clampZ(0)).toBe(0);
    expect(clampZ(576)).toBe(576);
    expect(clampZ(9999)).toBe(576);
  });

  it("소수는 반올림한다", () => {
    expect(clampZ(37.4)).toBe(37);
  });

  it("높이만큼 화면에서 위로 올라간다 — 게임 설명과 같다", () => {
    const ground = toScreen(240, 260);
    const lifted = toScreen(240, 260, 80);
    expect(lifted.sx).toBe(ground.sx);
    expect(lifted.sy).toBe(ground.sy - 80);
  });

  it("높이를 안 주면 예전과 똑같다", () => {
    expect(toScreen(240, 260)).toEqual(toScreen(240, 260, 0));
  });

  it("그리는 순서는 높이가 아니라 앞뒤로만 정한다", () => {
    const low = at("low", 100, 400, 0);
    const high = at("high", 100, 100, 200);
    expect(sortedForDraw([low, high]).map((p) => p.id)).toEqual(["high", "low"]);
  });

  it("올려놓은 가구는 올라간 자리에서 집힌다", () => {
    // 바닥점 (100,180) 짜리를 60 올리면 스프라이트는 y 80~120 으로 간다.
    const p = at("a", 100, 20, 60);
    expect(hitTest([p], 100, 100, box40, () => true)?.id).toBe("a");
    expect(hitTest([p], 100, 170, box40, () => true)).toBeNull();
  });
});

describe("쌓이는 순서(seq)", () => {
  it("앞뒤가 같으면 순서값이 큰 쪽이 앞에 그려진다", () => {
    const a = at("a", 100, 300, 0, 0);
    const b = at("b", 100, 300, 0, 5);
    expect(sortedForDraw([b, a]).map((p) => p.id)).toEqual(["a", "b"]);
  });

  it("순서값을 주면 앞뒤와 상관없이 그 순서가 이긴다", () => {
    const back = at("back", 100, 100, 0, 99);
    const front = at("front", 100, 400, 0, 0);
    expect(sortedForDraw([front, back]).map((p) => p.id)).toEqual(["front", "back"]);
  });

  it("아무도 안 건드린 방은 예전처럼 앞뒤로만 그려진다", () => {
    const ps = [at("c", 100, 400), at("a", 100, 100), at("b", 100, 300)];
    expect(sortedForDraw(ps).map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("맨 앞으로 누르면 더 앞(앞뒤가 큰) 가구보다도 위에 온다", () => {
    const ps = [at("뒤", 100, 100), at("앞", 100, 480)];
    const next = bringToFront(ps, "뒤");
    expect(sortedForDraw(next).map((p) => p.id)).toEqual(["앞", "뒤"]);
  });

  it("맨 뒤로 누르면 더 뒤(앞뒤가 작은) 가구보다도 아래로 간다", () => {
    const ps = [at("뒤", 100, 100), at("앞", 100, 480)];
    const next = sendToBack(ps, "앞");
    expect(sortedForDraw(next).map((p) => p.id)).toEqual(["앞", "뒤"]);
  });

  it("맨 앞으로 보내면 제일 큰 순서값을 받는다", () => {
    const ps = [at("a", 100, 300, 0, 0), at("b", 100, 300, 0, 3)];
    const next = bringToFront(ps, "a");
    expect(next.find((p) => p.id === "a")!.seq).toBe(4);
    expect(sortedForDraw(next).map((p) => p.id)).toEqual(["b", "a"]);
  });

  it("맨 뒤로 보내면 제일 작은 순서값을 받는다", () => {
    const ps = [at("a", 100, 300, 0, 0), at("b", 100, 300, 0, 3)];
    const next = sendToBack(ps, "b");
    expect(next.find((p) => p.id === "b")!.seq).toBe(-1);
    expect(sortedForDraw(next).map((p) => p.id)).toEqual(["b", "a"]);
  });

  it("없는 id 면 아무것도 안 바뀐다", () => {
    const ps = [at("a", 100, 300)];
    expect(bringToFront(ps, "없음")).toEqual(ps);
    expect(sendToBack(ps, "없음")).toEqual(ps);
  });

  it("집을 때도 맨 앞에 그려진 것부터 집는다", () => {
    const a = at("a", 100, 20, 0, 0);
    const b = at("b", 100, 20, 0, 1);
    expect(hitTest([a, b], 100, 170, box40, () => true)?.id).toBe("b");
  });
});

describe("normalizePlacements", () => {
  it("높이·순서가 없던 옛 저장본은 0 으로 읽는다", () => {
    const old = [{ id: "a", itemKey: "900:a", x: 100, y: 100, facing: 0, colorMap: null }];
    expect(normalizePlacements(old)).toEqual([
      { id: "a", itemKey: "900:a", x: 100, y: 100, z: 0, seq: 0, facing: 0, colorMap: null },
    ]);
  });

  it("높이는 한계 안으로 들여놓는다", () => {
    const saved = [{ id: "a", itemKey: "900:a", x: 100, y: 100, z: 999, facing: 0, colorMap: null }];
    expect(normalizePlacements(saved)[0].z).toBe(576);
  });

  it("배열이 아니면 빈 배열", () => {
    expect(normalizePlacements(null)).toEqual([]);
    expect(normalizePlacements({ nope: 1 })).toEqual([]);
  });
});

describe("hitTest", () => {
  it("아무것도 없으면 null", () => {
    expect(hitTest([], 100, 300, box40, () => true)).toBeNull();
  });

  it("bbox 안이고 불투명하면 집는다", () => {
    // at("a",100,20) 의 바닥점은 (100,180) → 스프라이트는 x 80~120, y 140~180
    const p = at("a", 100, 20);
    expect(hitTest([p], 100, 170, box40, () => true)?.id).toBe("a");
  });

  it("bbox 밖이면 안 집는다", () => {
    const p = at("a", 100, 20);
    expect(hitTest([p], 100, 130, box40, () => true)).toBeNull();
    expect(hitTest([p], 40, 170, box40, () => true)).toBeNull();
  });

  it("bbox 안이지만 투명하면 안 집는다", () => {
    const p = at("a", 100, 20);
    expect(hitTest([p], 100, 170, box40, () => false)).toBeNull();
  });

  it("겹치면 앞(앞뒤가 큰) 것을 집는다", () => {
    // 앞뒤 1 당 0.18px 뿐이라 두 바닥점이 가깝다 — 그래서 bbox 가 크게 겹친다.
    const back = at("back", 100, 460); // 바닥점 y=259, bbox 219~259
    const front = at("front", 100, 500); // 바닥점 y=266, bbox 226~266
    expect(hitTest([back, front], 100, 250, box40, () => true)?.id).toBe("front");
  });

  it("앞것이 투명하면 뒤것으로 넘어간다", () => {
    const back = at("back", 100, 460);
    const front = at("front", 100, 500);
    const opaque = (p: Placement) => p.id === "back";
    expect(hitTest([back, front], 100, 250, box40, opaque)?.id).toBe("back");
  });

  it("box 가 null 인 가구는 건너뛴다", () => {
    const p = at("a", 100, 20);
    expect(
      hitTest(
        [p],
        100,
        170,
        () => null,
        () => true,
      ),
    ).toBeNull();
  });

  it("알파 판정에 스프라이트 안의 좌표를 넘긴다", () => {
    const p = at("a", 100, 20);
    const seen: [number, number][] = [];
    hitTest([p], 110, 160, box40, (_p, lx, ly) => {
      seen.push([lx, ly]);
      return true;
    });
    expect(seen).toEqual([[30, 20]]);
  });
});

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
      { id: "a", itemKey: "900:3", x: 0, y: 0, z: 0, seq: 0, facing: 0, colorMap: mint },
      { id: "b", itemKey: "900:3", x: 0, y: 0, z: 0, seq: 0, facing: 0, colorMap: navy },
    ];
    expect(sprayUsage(ps, { wall: null, floor: null }, sprays)).toEqual([
      { key: "175:1", times: 1 },
      { key: "175:2", times: 1 },
    ]);
  });

  it("목록에 없는 colorMap 은 센다", () => {
    const ps: Placement[] = [
      { id: "a", itemKey: "900:3", x: 0, y: 0, z: 0, seq: 0, facing: 0, colorMap: [0] },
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

describe("HOME_SPRAYS 키", () => {
  it("모든 집용 스프레이 키가 카탈로그에 있다", () => {
    const keys = new Set(ALL_ITEMS.map((i) => i.key));
    expect(HOME_SPRAYS.filter((s) => !keys.has(s.key)).map((s) => s.name)).toEqual([]);
  });
});

describe("fromScreen — 끌기가 화면 전체를 덮는다", () => {
  it("바닥 띠 안은 앞뒤만 바뀌고 높이는 0", () => {
    expect(fromScreen(240, DEPTH_ORIGIN)).toEqual({ x: 240, y: 0, z: 0 });
    // 앞뒤 512 는 sy 268.3 이라, 268 은 아직 511 이다.
    expect(fromScreen(240, 268)).toEqual({ x: 240, y: 511, z: 0 });
    expect(fromScreen(240, 280).y).toBe(512);
  });

  it("바닥 띠 위로 올리면 앞뒤는 0 이고 높이가 올라간다", () => {
    expect(fromScreen(240, 100)).toEqual({ x: 240, y: 0, z: 76 });
    expect(fromScreen(240, 0)).toEqual({ x: 240, y: 0, z: 176 });
  });

  it("바닥 띠 아래로 내리면 앞뒤는 512 이고 높이가 음수가 된다", () => {
    const r = fromScreen(240, 288);
    expect(r.y).toBe(512);
    expect(r.z).toBeLessThan(0);
  });

  it("푼 값을 다시 투영하면 끌던 자리로 돌아온다 — 경계에서 튀지 않는다", () => {
    for (const sy of [0, 100, 175, 176, 177, 220, 268, 270, 287]) {
      const { x, y, z } = fromScreen(240, sy);
      expect(toScreen(x, y, z).sy).toBe(Math.round(sy));
    }
  });

  it("좌우는 끌기 한계로 자른다", () => {
    expect(fromScreen(-99, 200).x).toBe(14);
    expect(fromScreen(9999, 200).x).toBe(498);
  });
});

describe("한 칸씩 앞뒤로", () => {
  const p = (id: string, y: number, seq = 0): Placement =>
    ({ id, itemKey: "900:a", x: 100, y, z: 0, seq, facing: 0, colorMap: null });

  it("한 칸 앞으로 가면 바로 앞 가구 하나만 넘어선다", () => {
    const ps = [p("a", 100), p("b", 200), p("c", 300)];
    const ids = sortedForDraw(stepForward(ps, "a")).map((q) => q.id);
    expect(ids).toEqual(["b", "a", "c"]);
  });

  it("한 칸 뒤로 가면 바로 뒤 가구 하나만 넘어선다", () => {
    const ps = [p("a", 100), p("b", 200), p("c", 300)];
    const ids = sortedForDraw(stepBackward(ps, "c")).map((q) => q.id);
    expect(ids).toEqual(["a", "c", "b"]);
  });

  it("맨 앞에서 더 앞으로는 안 간다", () => {
    const ps = [p("a", 100), p("b", 200)];
    expect(stepForward(ps, "b")).toBe(ps);
  });

  it("맨 뒤에서 더 뒤로는 안 간다", () => {
    const ps = [p("a", 100), p("b", 200)];
    expect(stepBackward(ps, "a")).toBe(ps);
  });

  it("앞뒤가 같아도 한 칸씩 갈린다", () => {
    const ps = [p("a", 100), p("b", 100), p("c", 100)];
    const ids = sortedForDraw(stepForward(ps, "a")).map((q) => q.id);
    expect(ids).toEqual(["b", "a", "c"]);
  });

  it("없는 id 면 그대로 둔다", () => {
    const ps = [p("a", 100)];
    expect(stepForward(ps, "zzz")).toBe(ps);
  });

  it("번호를 다시 매겨도 보이는 순서는 그대로다", () => {
    const ps = [p("a", 100), p("b", 200), p("c", 300)];
    const before = sortedForDraw(ps).map((q) => q.id);
    const after = stepForward(ps, "a");
    expect(after.map((q) => q.seq).sort()).toEqual([0, 1, 2]);
    expect(before).toEqual(["a", "b", "c"]);
  });

  it("앞으로 갔다 뒤로 오면 제자리", () => {
    const ps = [p("a", 100), p("b", 200), p("c", 300)];
    const there = stepForward(ps, "a");
    const back = stepBackward(there, "a");
    expect(sortedForDraw(back).map((q) => q.id)).toEqual(["a", "b", "c"]);
  });
});
