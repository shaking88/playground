import { describe, expect, it } from "vitest";
import {
  nightMealGrossNeed,
  workCreditMinutes,
  nightMealStatus,
  nightMealSummary,
} from "../../app/flextime/lib/calc";
import { companyPolicy } from "../../app/flextime/policy";
import type { DayPlan } from "../../app/flextime/types";

/** 월요일 근무일 하나. 출근 08:30 기준으로 체류시간만 바꿔 쓴다. */
function workday(date: string, start: string, end: string): DayPlan {
  return { date, weekday: 1, type: "work", startTime: start, endTime: end };
}

/** 휴가(연차/반차/반반차) 하루. 출퇴근은 있을 수도 없을 수도 있다. */
function leaveDay(type: "annual" | "half" | "quarter", start?: string, end?: string): DayPlan {
  return { date: "2026-12-07", weekday: 1, type, startTime: start, endTime: end };
}

describe("nightMealStatus 경계 (휴가 없는 근무일)", () => {
  // 판정은 실근무(휴게 차감 후) 기준이라 체류 11h00m = 실근무 10h00m, 체류 11h30m = 실근무 10h30m
  it("실근무 9h59m(체류 10h59m) 은 아무것도 아니다", () => {
    expect(nightMealStatus(workday("2026-12-07", "08:30", "19:29"), companyPolicy)).toBe("none");
  });

  it("실근무 10h00m(체류 11h00m) 부터 아깝다(near)", () => {
    expect(nightMealStatus(workday("2026-12-07", "08:30", "19:30"), companyPolicy)).toBe("near");
  });

  it("실근무 10h29m(체류 11h29m) 은 아직 near", () => {
    expect(nightMealStatus(workday("2026-12-07", "08:30", "19:59"), companyPolicy)).toBe("near");
  });

  it("실근무 10h30m(체류 11h30m) 부터 청구 가능(eligible)", () => {
    expect(nightMealStatus(workday("2026-12-07", "08:30", "20:00"), companyPolicy)).toBe(
      "eligible",
    );
  });
});

describe("nightMealStatus 휴가 시간 합산", () => {
  it("반차는 4h 를 더해주므로 체류 7h00m(실근무 6h30m)부터 청구 가능하다", () => {
    expect(nightMealStatus(leaveDay("half", "08:30", "15:30"), companyPolicy)).toBe("eligible");
  });

  it("반차 체류 6h59m(실근무 6h29m)은 아직 near", () => {
    expect(nightMealStatus(leaveDay("half", "08:30", "15:29"), companyPolicy)).toBe("near");
  });

  it("반반차는 2h 를 더해주므로 체류 9h30m(실근무 8h30m)부터 청구 가능하다", () => {
    expect(nightMealStatus(leaveDay("quarter", "08:30", "18:00"), companyPolicy)).toBe("eligible");
  });

  it("연차 전일은 8h 뿐이라 해당 없음", () => {
    expect(nightMealStatus(leaveDay("annual"), companyPolicy)).toBe("none");
  });

  it("휴가가 아닌 근무일은 합산할 휴가가 없다", () => {
    expect(workCreditMinutes(workday("2026-12-07", "08:30", "15:30"), companyPolicy)).toBe(390);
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

describe("nightMealGrossNeed", () => {
  it("기준을 채웠으면 더 있을 필요가 없다", () => {
    expect(nightMealGrossNeed(workday("2026-12-07", "08:30", "20:00"), companyPolicy)).toBe(0);
  });

  it("근무일은 체류 11h30m 까지 남은 시간을 알려준다", () => {
    // 체류 11h00m → 30분 더
    expect(nightMealGrossNeed(workday("2026-12-07", "08:30", "19:30"), companyPolicy)).toBe(30);
  });

  it("반차는 휴가 4h 를 뺀 체류 7h00m 까지 남은 시간을 알려준다", () => {
    // 체류 6h30m → 30분 더
    expect(nightMealGrossNeed(leaveDay("half", "08:30", "15:00"), companyPolicy)).toBe(30);
  });
});

describe("nightMealSummary", () => {
  it("청구 가능한 날만 세고 금액을 곱한다", () => {
    const days = [
      workday("2026-12-07", "08:30", "20:00"), // 실근무 10h30m → eligible
      workday("2026-12-08", "08:30", "19:59"), // 실근무 10h29m → near
      workday("2026-12-09", "08:30", "21:00"), // 실근무 11h30m → eligible
      workday("2026-12-10", "08:30", "17:30"), // 실근무  8h00m → none
    ];
    expect(nightMealSummary(days, companyPolicy)).toEqual({
      count: 2,
      amount: 2 * companyPolicy.nightMeal.amount,
    });
  });

  it("반차에 늦게까지 있은 날도 센다", () => {
    const days = [workday("2026-12-07", "08:30", "17:30"), leaveDay("half", "08:30", "15:30")];
    expect(nightMealSummary(days, companyPolicy)).toEqual({
      count: 1,
      amount: companyPolicy.nightMeal.amount,
    });
  });

  it("청구 가능한 날이 없으면 0건 0원이다", () => {
    expect(nightMealSummary([workday("2026-12-07", "08:30", "17:30")], companyPolicy)).toEqual({
      count: 0,
      amount: 0,
    });
  });
});
