import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { HOUSE_SPRAY_SLOTS, sampleGradient, sprayGradient } from "../../app/glass-city/lib/recolor";

/** 카탈로그에서 집용 스프레이 하나의 colorMap(16칸)을 그대로 가져온다. */
function houseSprayColorMap(name: string): number[] {
  const jsonPath = path.join(
    __dirname,
    "../../app/glass-city/lib/data/products.json",
  );
  const data = JSON.parse(readFileSync(jsonPath, "utf8")) as {
    products: { name: string; colorMap: number[] | null }[];
  };
  const product = data.products.find((p) => p.name === name);
  if (!product?.colorMap) throw new Error(`${name} 의 colorMap 을 카탈로그에서 못 찾음`);
  return product.colorMap;
}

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

describe("sprayGradient - 집용(16칸) slots", () => {
  it("slots 를 생략하면 여전히 10~14 칸을 밝기순으로 뽑는다", () => {
    expect(sprayGradient(colorMap)).toEqual([
      0x111111, 0x333333, 0x555555, 0x777777, 0x999999,
    ]);
  });

  it("16칸 slots 를 모두 넘기면 16개 색을 밝기순으로 뽑는다", () => {
    const full = [
      0xee0000, 0xdd0000, 0xcc0000, 0xbb0000, 0xaa0000, 0x990000, 0x880000, 0x770000,
      0x111111, 0x222222, 0x333333, 0x444444, 0x555555, 0x666666, 0x777777, 0x888888,
    ];
    const grad = sprayGradient(full, HOUSE_SPRAY_SLOTS);
    expect(grad).toHaveLength(16);
    const lum = (c: number) =>
      0.2126 * ((c >>> 16) & 255) + 0.7152 * ((c >>> 8) & 255) + 0.0722 * (c & 255);
    for (let i = 1; i < grad.length; i += 1) {
      expect(lum(grad[i])).toBeGreaterThanOrEqual(lum(grad[i - 1]));
    }
  });

  it("회귀 가드: 나무색(집용)과 옅은 빨강색(집용)은 16칸 기준으로 서로 다른 그라데이션이다", () => {
    // 옛 5슬롯(10~14) 방식은 두 색 모두 db8b8b 대 ff7f7f 근처의 옅은 핑크색이라
    // 거의 같은 그라데이션이 나왔다 — 그게 이 버그였다. 16칸 전체를 쓰면 나무색의
    // 진짜 갈색(슬롯 0~4)이 살아나 분명히 달라져야 한다.
    const wood = houseSprayColorMap("나무색 (집용)");
    const paleRed = houseSprayColorMap("옅은 빨강색 (집용)");
    const woodGrad = sprayGradient(wood, HOUSE_SPRAY_SLOTS);
    const paleRedGrad = sprayGradient(paleRed, HOUSE_SPRAY_SLOTS);
    expect(woodGrad).not.toEqual(paleRedGrad);
  });

  it("회귀 가드: 짙은 파랑색(집용)은 16칸 기준으로 파란색이 두드러지는 색을 포함한다", () => {
    // 옛 5슬롯 방식은 슬롯 10~14 가 순수 회색(9f9f9f~5f5f5f)이라 파란색이 전혀
    // 안 보였다 — 파란색은 슬롯 0~4 에 있다. 16칸 전체를 쓰면 파란 채널이
    // 빨강·초록보다 뚜렷이 높은 색이 그라데이션에 있어야 한다.
    const blue = houseSprayColorMap("짙은 파랑색 (집용)");
    const grad = sprayGradient(blue, HOUSE_SPRAY_SLOTS);
    const hasBlueDominant = grad.some((c) => {
      const r = (c >>> 16) & 255;
      const g = (c >>> 8) & 255;
      const b = c & 255;
      return b > r + 20 && b > g + 20;
    });
    expect(hasBlueDominant).toBe(true);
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
