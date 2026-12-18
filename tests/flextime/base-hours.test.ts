import { describe, expect, it } from "vitest";
import { monthlyBaseHours } from "../../app/flextime/lib/calc";
import { companyPolicy } from "../../app/flextime/policy";

/** 2027년 한국 공휴일 (date.nager.at 기준) */
const holidays2027 = new Set([
  "2027-01-01", // 새해
  "2027-02-06", // 설날
  "2027-02-08",
  "2027-02-09",
  "2027-03-01", // 3·1절
  "2027-05-03", // 노동절(대체)
  "2027-05-05", // 어린이날
  "2027-05-13", // 부처님 오신 날
  "2027-06-06", // 현충일
  "2027-07-19", // 제헌절
  "2027-08-16", // 광복절
  "2027-09-14", // 추석
  "2027-09-15",
  "2027-09-16",
  "2027-10-04", // 개천절
  "2027-10-11", // 한글날
  "2027-12-27", // 크리스마스(대체)
]);

describe("monthlyBaseHours 2027년 이후 — 근무일수 기준", () => {
  // People팀 공지 "2027년 월별 기준근무시간" 표 전건
  const official: Record<number, number> = {
    1: 160,
    2: 144,
    3: 176,
    4: 176,
    5: 144,
    6: 176,
    7: 168,
    8: 168,
    9: 152,
    10: 152,
    11: 176,
    12: 176,
  };

  for (const [month, hours] of Object.entries(official)) {
    it(`2027-${month.padStart(2, "0")} 은 ${hours}h 이다`, () => {
      expect(monthlyBaseHours(2027, Number(month), holidays2027, companyPolicy)).toBe(hours);
    });
  }
});

describe("monthlyBaseHours 2026년까지 — 역일 기준 유지", () => {
  it("2026-06 은 ⌊30÷7×40⌋ − 1×8 = 163h 이다", () => {
    // 2026-06-06 현충일(토) 은 평일이 아니므로, 평일 공휴일 하나를 가정한다
    expect(monthlyBaseHours(2026, 6, new Set(["2026-06-08"]), companyPolicy)).toBe(163);
  });

  it("2026-12 까지는 바뀐 방식이 적용되지 않는다", () => {
    // 역일 31일 → ⌊31÷7×40⌋ = 177h, 공휴일 12/25(금) −8h → 169h
    // (근무일수 기준이면 평일 23 − 1 = 22일 × 8h = 176h 로 달라진다)
    expect(monthlyBaseHours(2026, 12, new Set(["2026-12-25"]), companyPolicy)).toBe(169);
  });
});
