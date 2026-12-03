import { describe, expect, it } from "vitest";
import { nightMealStatus, nightMealSummary } from "../../app/flextime/lib/calc";
import { companyPolicy } from "../../app/flextime/policy";
import type { DayPlan } from "../../app/flextime/types";

/** 월요일 근무일 하나. 출근 08:30 기준으로 체류시간만 바꿔 쓴다. */
function workday(date: string, start: string, end: string): DayPlan {
  return { date, weekday: 1, type: "work", startTime: start, endTime: end };
}

describe("nightMealStatus 경계", () => {
  it("체류 10h59m 은 아무것도 아니다", () => {
    expect(nightMealStatus(workday("2026-12-07", "08:30", "19:29"), companyPolicy)).toBe("none");
  });

  it("체류 11h00m 부터 아깝다(near)", () => {
    expect(nightMealStatus(workday("2026-12-07", "08:30", "19:30"), companyPolicy)).toBe("near");
  });

  it("체류 11h29m 은 아직 near", () => {
    expect(nightMealStatus(workday("2026-12-07", "08:30", "19:59"), companyPolicy)).toBe("near");
  });

  it("체류 11h30m 부터 청구 가능(eligible)", () => {
    expect(nightMealStatus(workday("2026-12-07", "08:30", "20:00"), companyPolicy)).toBe(
      "eligible",
    );
  });
});

describe("nightMealStatus 대상 날", () => {
  it("반차도 체류시간이 기준을 넘으면 청구 가능하다", () => {
    const half: DayPlan = {
      date: "2026-12-07",
      weekday: 1,
      type: "half",
      startTime: "08:30",
      endTime: "20:00",
    };
    expect(nightMealStatus(half, companyPolicy)).toBe("eligible");
  });

  it("연차처럼 근무 블록이 없는 날은 none 이다", () => {
    const annual: DayPlan = { date: "2026-12-07", weekday: 1, type: "annual" };
    expect(nightMealStatus(annual, companyPolicy)).toBe("none");
  });

  it("공휴일에 출퇴근이 찍혀 있어도 근무일이 아니므로 none 이다", () => {
    const holiday: DayPlan = {
      date: "2026-12-25",
      weekday: 5,
      type: "holiday",
      startTime: "08:30",
      endTime: "20:00",
    };
    expect(nightMealStatus(holiday, companyPolicy)).toBe("none");
  });
});

describe("nightMealSummary", () => {
  it("청구 가능한 날만 세고 금액을 곱한다", () => {
    const days = [
      workday("2026-12-07", "08:30", "20:00"), // 11h30m → eligible
      workday("2026-12-08", "08:30", "19:59"), // 11h29m → near
      workday("2026-12-09", "08:30", "21:00"), // 12h30m → eligible
      workday("2026-12-10", "08:30", "17:30"), //  9h00m → none
    ];
    expect(nightMealSummary(days, companyPolicy)).toEqual({ count: 2, amount: 20000 });
  });

  it("청구 가능한 날이 없으면 0건 0원이다", () => {
    expect(nightMealSummary([workday("2026-12-07", "08:30", "17:30")], companyPolicy)).toEqual({
      count: 0,
      amount: 0,
    });
  });
});
