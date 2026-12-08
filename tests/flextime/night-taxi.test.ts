import { describe, expect, it } from "vitest";
import { nightTaxiEligible, nightTaxiSummary } from "../../app/flextime/lib/calc";
import { companyPolicy } from "../../app/flextime/policy";
import type { DayPlan } from "../../app/flextime/types";

/** 월요일 하루. 구분·출퇴근만 바꿔 쓴다. */
function day(type: DayPlan["type"], start?: string, end?: string): DayPlan {
  return { date: "2026-12-07", weekday: 1, type, startTime: start, endTime: end };
}

describe("nightTaxiEligible 퇴근 시각", () => {
  it("23:00 정각 퇴근은 지원 대상이다", () => {
    // 14:30~23:00 체류 8h30m → 실근무 8h00m
    expect(nightTaxiEligible(day("work", "14:30", "23:00"), companyPolicy)).toBe(true);
  });

  it("22:59 퇴근은 아무리 오래 있었어도 대상이 아니다", () => {
    expect(nightTaxiEligible(day("work", "08:30", "22:59"), companyPolicy)).toBe(false);
  });

  it("23:00 을 넘겨 퇴근해도 대상이다", () => {
    expect(nightTaxiEligible(day("work", "08:30", "23:30"), companyPolicy)).toBe(true);
  });
});

describe("nightTaxiEligible 근무인정시간", () => {
  it("실근무 8h00m 이면 대상이다", () => {
    expect(nightTaxiEligible(day("work", "14:30", "23:00"), companyPolicy)).toBe(true);
  });

  it("실근무 7h59m 이면 대상이 아니다", () => {
    // 14:31~23:00 체류 8h29m → 실근무 7h59m
    expect(nightTaxiEligible(day("work", "14:31", "23:00"), companyPolicy)).toBe(false);
  });

  it("반차도 휴가 4h 를 더해 8h 를 채우면 대상이다", () => {
    // 19:00~23:00 실근무 4h + 반차 4h = 8h
    expect(nightTaxiEligible(day("half", "19:00", "23:00"), companyPolicy)).toBe(true);
  });

  it("반반차로 7h30m 밖에 안 되면 대상이 아니다", () => {
    // 19:30~23:00 실근무 3h30m + 반반차 2h = 5h30m
    expect(nightTaxiEligible(day("quarter", "19:30", "23:00"), companyPolicy)).toBe(false);
  });
});

describe("nightTaxiEligible 대상 아닌 날", () => {
  it("공휴일에 출퇴근이 찍혀 있어도 대상이 아니다", () => {
    expect(nightTaxiEligible(day("holiday", "14:30", "23:00"), companyPolicy)).toBe(false);
  });

  it("연차 전일처럼 출퇴근이 없으면 대상이 아니다", () => {
    expect(nightTaxiEligible(day("annual"), companyPolicy)).toBe(false);
  });
});

describe("nightTaxiSummary", () => {
  it("대상 날 수와 한도 합계를 낸다 (실비라 금액은 한도)", () => {
    const days = [
      day("work", "14:30", "23:00"), // 대상
      day("work", "08:30", "22:59"), // 퇴근이 일러서 제외
      day("half", "19:00", "23:00"), // 반차 + 4h → 대상
    ];
    expect(nightTaxiSummary(days, companyPolicy)).toEqual({ count: 2, maxAmount: 140000 });
  });

  it("대상이 없으면 0건 0원이다", () => {
    expect(nightTaxiSummary([day("work", "08:30", "17:30")], companyPolicy)).toEqual({
      count: 0,
      maxAmount: 0,
    });
  });
});
