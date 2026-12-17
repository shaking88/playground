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
  FLOOR_TOP,
  byDepth,
  sortedForDraw,
  toScreen,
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

/** 가로 40 세로 40, 바닥 가운데가 앵커인 네모 스프라이트. */
const box40 = (): SpriteBox => ({ w: 40, h: 40, anchorX: 20, anchorY: 40 });

describe("높이(z)", () => {
  it("0 아래와 200 위는 잘라낸다", () => {
    expect(clampZ(-5)).toBe(0);
    expect(clampZ(0)).toBe(0);
    expect(clampZ(200)).toBe(200);
    expect(clampZ(250)).toBe(200);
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
    // 바닥점 (100,210) 짜리를 60 올리면 스프라이트는 y 110~150 으로 간다.
    const p = at("a", 100, 20, 60);
    expect(hitTest([p], 100, 140, box40, () => true)?.id).toBe("a");
    expect(hitTest([p], 100, 200, box40, () => true)).toBeNull();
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
    expect(hitTest([a, b], 100, 200, box40, () => true)?.id).toBe("b");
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
    expect(normalizePlacements(saved)[0].z).toBe(200);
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
