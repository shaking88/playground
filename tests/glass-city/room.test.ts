import { describe, expect, it } from "vitest";
import {
  BOUNDS,
  CANVAS_H,
  CANVAS_W,
  clampX,
  clampY,
  FLOOR_TOP,
  byDepth,
  sortedForDraw,
  toScreen,
} from "../../app/glass-city/lib/room";
import type { Placement } from "../../app/glass-city/lib/room";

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
