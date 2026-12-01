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
