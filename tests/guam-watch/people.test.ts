import { describe, expect, it } from "vitest";
import { passengerCount, perPersonAverage, perPersonLabel } from "../../app/guam-watch/lib/people";

// 1인당 평균가 — mail.ts 와 page.tsx 가 공유하는 단 하나의 나눗셈 로직.
// adult/child 운임이 실제로 다르더라도(네이버 성인 ₩809,600 / 소아 ₩677,300)
// Quote 는 합계만 갖고 있어 소스별로 쪼갤 수 없으므로 항상 "평균"이다.

describe("passengerCount", () => {
  it("QUERY.adults + QUERY.children 이다 — 3 을 하드코딩하지 않는다", () => {
    // 현재 QUERY: adults 2 + children 1 = 3
    expect(passengerCount()).toBe(3);
  });
});

describe("perPersonAverage", () => {
  it("합계를 인원수로 나눠 원 단위로 반올림한다", () => {
    // 2,247,800 / 3 = 749,266.666... → 반올림하면 749,267
    expect(perPersonAverage(2_247_800)).toBe(749_267);
  });

  it("나누어떨어지는 값도 그대로 정수로 돌려준다", () => {
    expect(perPersonAverage(2_400_000)).toBe(800_000);
  });
});

describe("perPersonLabel", () => {
  it("항상 '평균' 이라는 말을 라벨에 포함한다", () => {
    expect(perPersonLabel(2_247_800)).toBe("1인당 평균 ₩749,267");
  });

  it("원화 기호와 천단위 구분을 붙인다", () => {
    expect(perPersonLabel(2_400_000)).toBe("1인당 평균 ₩800,000");
  });
});
