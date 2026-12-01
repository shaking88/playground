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
