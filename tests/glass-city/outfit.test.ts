import { describe, expect, it } from "vitest";
import { ALL_ITEMS, partCoords } from "../../app/glass-city/lib/game-data";

describe("partCoords — bundle: 장식(accessory) 키", () => {
  it("bundle: 장식 키는 classNumber 116 으로 채운다", () => {
    expect(partCoords({ key: "bundle:900:안경", kind: "accessory" } as never)).toEqual({
      classNumber: 116,
      style: 900,
    });
  });
});

describe("partCoords — 기존 동작 회귀 방지", () => {
  it("숫자 키(classNumber:style:이름)는 그대로 뽑는다", () => {
    expect(partCoords({ key: "900:1:곡선 소파" } as never)).toEqual({
      classNumber: 900,
      style: 1,
    });
  });

  it("bundle: 머리 키는 여전히 classNumber 8 로 채운다", () => {
    expect(partCoords({ key: "bundle:630:사자 머리", kind: "head" } as never)).toEqual({
      classNumber: 8,
      style: 630,
    });
  });

  it("bundle: 몸 키는 여전히 classNumber 3 으로 채운다", () => {
    expect(partCoords({ key: "bundle:40:전신 수트", kind: "body" } as never)).toEqual({
      classNumber: 3,
      style: 40,
    });
  });

  it("알 수 없는 키는 여전히 null", () => {
    expect(partCoords({ key: "이상한키", kind: "object" } as never)).toBeNull();
  });
});

describe("코디 머리 슬롯 — notSold 포함", () => {
  it("머리(head) 아이템 수는 미판매분을 포함해 크게 늘어난다", () => {
    const headCount = ALL_ITEMS.filter((i) => i.kind === "head").length;
    // 판매분만 282개. 미판매(옛 머리 등)까지 더하면 521개 안팎이라, 데이터가
    // 갱신돼도 안정적인 기준으로 400 을 넘는지만 본다.
    expect(headCount).toBeGreaterThan(400);
  });
});

describe("코디 장식 슬롯 — 장식은 모두 자리를 찾는다", () => {
  it("모든 accessory 아이템은 partCoords 를 구할 수 있다(앵커 분류가 가능해야 한다)", () => {
    const missing = ALL_ITEMS.filter((i) => i.kind === "accessory" && partCoords(i) === null);
    expect(missing.map((i) => i.name)).toEqual([]);
  });
});
