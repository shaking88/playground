import { describe, expect, it } from "vitest";
import { nextDay, parsePrice, parseStops } from "../../app/guam-watch/lib/parse";

describe("parsePrice", () => {
  it("원화 기호와 쉼표를 걷어낸다", () => {
    expect(parsePrice("₩779,634")).toBe(779_634);
  });

  it("뒤에 붙은 말도 무시한다", () => {
    expect(parsePrice("₩2,338,900 총 금액")).toBe(2_338_900);
  });
});

describe("parseStops", () => {
  it("직항은 0", () => {
    expect(parseStops("직항")).toBe(0);
  });

  it("경유 1회는 1", () => {
    expect(parseStops("경유 1회")).toBe(1);
  });

  it("경유 2회는 2", () => {
    expect(parseStops("경유 2회")).toBe(2);
  });

  it("알 수 없으면 경유로 친다 — 직항이 아닌 걸 직항으로 보는 쪽이 더 위험하다", () => {
    expect(parseStops("")).toBe(1);
  });
});

describe("nextDay", () => {
  it("하루를 더한다", () => {
    expect(nextDay("2027-02-23")).toBe("2027-02-24");
  });

  it("달을 넘긴다", () => {
    expect(nextDay("2027-02-28")).toBe("2027-03-01");
  });

  it("해를 넘긴다", () => {
    expect(nextDay("2027-12-31")).toBe("2028-01-01");
  });
});
