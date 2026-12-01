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
