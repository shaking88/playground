import { describe, expect, it } from "vitest";
import {
  buildMonthlyPlan,
  formatDuration,
  leaveCreditMinutes,
  leaveWindow,
  monthlyTargetMinutes,
  netForDay,
  toMinutes,
  workCreditMinutes,
} from "../../app/flextime/lib/calc";
import { companyPolicy } from "../../app/flextime/policy";
import type { DayPlan } from "../../app/flextime/types";

/**
 * 회사 근태 시스템(근무현황(웹).xlsx, 2026-12) 실적 전건.
 * 회사의 "근로시간" 칸이 정답이다 — 앱의 workCreditMinutes 가 이 값을 그대로 내야 한다.
 * work: 확인 출근~퇴근 / credit: 회사 근로시간(분) / leave: 휴가 종류와 신청 시간대
 */
const DEC_2026: {
  date: string;
  weekday: DayPlan["weekday"];
  work?: [string, string];
  leave?: { type: "annual" | "half" | "quarter"; start?: string };
  credit: number;
}[] = [
  { date: "2026-12-01", weekday: 2, work: ["08:18", "18:42"], credit: 9 * 60 + 24 },
  { date: "2026-12-02", weekday: 3, work: ["08:19", "18:13"], credit: 8 * 60 + 54 },
  { date: "2026-12-03", weekday: 4, work: ["08:35", "21:42"], credit: 11 * 60 + 37 },
  { date: "2026-12-04", weekday: 5, work: ["08:28", "17:28"], credit: 8 * 60 },
  { date: "2026-12-07", weekday: 1, work: ["08:31", "23:00"], credit: 12 * 60 + 59 },
  // 반차 10:00~14:00 인데 13:20 에 출근 → 40분 겹침. 겹친 만큼은 두 번 세지 않는다.
  {
    date: "2026-12-08",
    weekday: 2,
    work: ["13:20", "23:00"],
    leave: { type: "half", start: "10:00" },
    credit: 12 * 60,
  },
  { date: "2026-12-09", weekday: 3, work: ["08:17", "19:42"], credit: 10 * 60 + 25 },
  // 연차 1일 — 출퇴근 없음
  { date: "2026-12-10", weekday: 4, leave: { type: "annual" }, credit: 8 * 60 },
  { date: "2026-12-11", weekday: 5, work: ["08:22", "13:45"], credit: 4 * 60 + 53 },
  { date: "2026-12-14", weekday: 1, work: ["08:54", "15:06"], credit: 5 * 60 + 42 },
  { date: "2026-12-15", weekday: 2, work: ["08:22", "15:02"], credit: 6 * 60 + 10 },
  // 반반차 13:00~15:00 인데 13:03 에 퇴근 → 3분 겹침
  {
    date: "2026-12-16",
    weekday: 3,
    work: ["08:29", "13:03"],
    leave: { type: "quarter", start: "13:00" },
    credit: 6 * 60 + 1,
  },
  { date: "2026-12-17", weekday: 4, work: ["08:28", "16:36"], credit: 7 * 60 + 38 },
  { date: "2026-12-18", weekday: 5, work: ["08:14", "12:13"], credit: 3 * 60 + 59 },
  { date: "2026-12-21", weekday: 1, work: ["08:29", "17:11"], credit: 7 * 60 + 42 },
  { date: "2026-12-22", weekday: 2, work: ["08:58", "23:00"], credit: 12 * 60 + 32 },
  { date: "2026-12-23", weekday: 3, work: ["08:50", "15:03"], credit: 5 * 60 + 43 },
  { date: "2026-12-31", weekday: 4, leave: { type: "annual" }, credit: 8 * 60 },
];

function toDayPlan(row: (typeof DEC_2026)[number]): DayPlan {
  return {
    date: row.date,
    weekday: row.weekday,
    type: row.leave?.type ?? "work",
    startTime: row.work?.[0],
    endTime: row.work?.[1],
    leaveStart: row.leave?.start,
  };
}

describe("workCreditMinutes — 회사 근태 2026-12 실적 대조", () => {
  for (const row of DEC_2026) {
    it(`${row.date.slice(5)} → ${row.credit}분`, () => {
      expect(workCreditMinutes(toDayPlan(row), companyPolicy)).toBe(row.credit);
    });
  }

  it("월 합계가 회사 누적(149h 39m)과 일치한다", () => {
    const sum = DEC_2026.reduce((s, r) => s + workCreditMinutes(toDayPlan(r), companyPolicy), 0);
    expect(sum).toBe(149 * 60 + 39);
  });
});

describe("휴게는 합집합이 아니라 실제 체류 기준으로 뺀다", () => {
  // 12/08: 근무 체류 9h40m → 휴게 60분. 합집합 13h(10:00~23:00) 기준이면 90분이 되어 틀린다.
  const day = toDayPlan(DEC_2026.find((r) => r.date === "2026-12-08")!);

  it("실근무는 체류 9h40m 에서 휴게 60분을 뺀 8h40m", () => {
    expect(netForDay(day.startTime!, day.endTime!, companyPolicy)).toBe(8 * 60 + 40);
  });

  it("근무시간은 합집합 13h 에서 체류 기준 휴게 60분만 뺀 12h", () => {
    expect(workCreditMinutes(day, companyPolicy)).toBe(12 * 60);
  });
});

describe("휴가 시간대와 근무 구간의 위치 관계", () => {
  const half = (work: [string, string], leaveStart?: string): DayPlan => ({
    date: "2026-12-08",
    weekday: 2,
    type: "half",
    startTime: work[0],
    endTime: work[1],
    leaveStart,
  });

  it("맞붙어 있으면 그냥 더한 값 (반차 10:00~14:00 + 근무 14:00~18:00 = 8h)", () => {
    expect(workCreditMinutes(half(["14:00", "18:00"], "10:00"), companyPolicy)).toBe(8 * 60);
  });

  it("떨어져 있어도 그냥 더한 값 (반차 10:00~14:00 + 근무 15:00~19:00 = 8h)", () => {
    expect(workCreditMinutes(half(["15:00", "19:00"], "10:00"), companyPolicy)).toBe(8 * 60);
  });

  it("휴가가 근무 구간에 완전히 잠기면 휴가분은 더해지지 않는다", () => {
    // 반차 10:00~14:00 이 근무 09:00~19:00 안에 통째로 들어감
    // → 합집합 10h, 체류 10h 기준 휴게 60분 → 9h
    expect(workCreditMinutes(half(["09:00", "19:00"], "10:00"), companyPolicy)).toBe(9 * 60);
  });

  it("휴가 시간대가 없으면 예전처럼 명목 4h 를 그대로 더한다", () => {
    // 근무 13:20~23:00 → 실근무 8h40m. 겹침을 알 수 없으니 + 4h = 12h40m
    expect(workCreditMinutes(half(["13:20", "23:00"]), companyPolicy)).toBe(12 * 60 + 40);
  });

  it("근무 블록이 없는 반차는 명목 4h", () => {
    const noPunch: DayPlan = {
      date: "2026-12-08",
      weekday: 2,
      type: "half",
      leaveStart: "10:00",
    };
    expect(workCreditMinutes(noPunch, companyPolicy)).toBe(4 * 60);
  });
});

describe("leaveWindow", () => {
  it("반차는 시작 시각부터 4시간", () => {
    const w = leaveWindow(
      { date: "2026-12-08", weekday: 2, type: "half", leaveStart: "10:00" },
      companyPolicy,
    );
    expect(w).toEqual({ start: toMinutes("10:00"), end: toMinutes("14:00") });
  });

  it("반반차는 시작 시각부터 2시간", () => {
    const w = leaveWindow(
      { date: "2026-12-16", weekday: 3, type: "quarter", leaveStart: "13:00" },
      companyPolicy,
    );
    expect(w).toEqual({ start: toMinutes("13:00"), end: toMinutes("15:00") });
  });

  it("휴가가 아니거나 시작 시각이 없으면 null", () => {
    expect(leaveWindow({ date: "2026-12-07", weekday: 1, type: "work" }, companyPolicy)).toBeNull();
    expect(leaveWindow({ date: "2026-12-08", weekday: 2, type: "half" }, companyPolicy)).toBeNull();
  });
});

describe("leaveCreditMinutes — 기준시간에서 빼줄 휴가분", () => {
  it("겹친 만큼은 빼주지 않는다 (12/08 은 4h 가 아니라 3h20m)", () => {
    const day = toDayPlan(DEC_2026.find((r) => r.date === "2026-12-08")!);
    expect(leaveCreditMinutes([day], companyPolicy)).toBe(3 * 60 + 20);
  });

  it("12월 전체 휴가분은 연차 16h + 반차 3h20m + 반반차 1h57m", () => {
    const days = DEC_2026.map(toDayPlan);
    expect(leaveCreditMinutes(days, companyPolicy)).toBe(16 * 60 + (3 * 60 + 20) + (60 + 57));
  });
});

describe("buildMonthlyPlan — 휴가 시간대를 넣어도 월 배분이 기준시간을 맞춘다", () => {
  const holidays = new Set(["2026-12-25"]);
  const target = monthlyTargetMinutes(2026, 12, holidays, companyPolicy);

  /** 계획표 전체의 근무시간(실근무 + 휴가, 겹침 제거) 합 */
  const credited = (days: DayPlan[]) =>
    days.reduce((sum, d) => sum + workCreditMinutes(d, companyPolicy), 0);

  it("휴가가 없으면 기준시간(169h)을 채운다", () => {
    const days = buildMonthlyPlan(2026, 12, holidays, {}, new Set(), {}, companyPolicy);
    expect(target).toBe(169 * 60);
    expect(credited(days)).toBe(target);
  });

  it("반차에 시간대를 넣어도 기준시간을 채운다 (자동 분배가 휴가 구간 뒤로 붙음)", () => {
    const days = buildMonthlyPlan(
      2026,
      12,
      holidays,
      { "2026-12-08": "half" },
      new Set(),
      {},
      companyPolicy,
      { "2026-12-08": "10:00" },
    );
    const dec8 = days.find((d) => d.date === "2026-12-08")!;
    expect(dec8.startTime).toBe("14:00"); // 반차 10:00~14:00 이 끝난 뒤부터
    expect(credited(days)).toBe(target);
  });

  it("반반차에 시간대를 넣어도 기준시간을 채운다", () => {
    const days = buildMonthlyPlan(
      2026,
      12,
      holidays,
      { "2026-12-16": "quarter" },
      new Set(),
      {},
      companyPolicy,
      { "2026-12-16": "13:00" },
    );
    expect(days.find((d) => d.date === "2026-12-16")!.startTime).toBe("15:00");
    expect(credited(days)).toBe(target);
  });

  it("휴가 시간대와 겹치는 출퇴근을 직접 넣으면 그 날은 겹친 만큼만 줄어든다", () => {
    const days = buildMonthlyPlan(
      2026,
      12,
      holidays,
      { "2026-12-08": "half" },
      new Set(),
      { "2026-12-08": { start: "13:20", end: "23:00" } },
      companyPolicy,
      { "2026-12-08": "10:00" },
    );
    const dec8 = days.find((d) => d.date === "2026-12-08")!;
    expect(workCreditMinutes(dec8, companyPolicy)).toBe(12 * 60); // 회사 근태와 동일
    // 그 날이 몫보다 더 채운 만큼 나머지 평일이 줄어 월 합계는 여전히 기준시간
    expect(credited(days)).toBe(target);
  });
});

describe("formatDuration", () => {
  it("한 시간이 안 되면 분만 쓴다", () => {
    expect(formatDuration(40)).toBe("40m");
    expect(formatDuration(3)).toBe("3m");
  });

  it("0 은 0h", () => {
    expect(formatDuration(0)).toBe("0h");
  });

  it("정각이면 시간만, 아니면 시간+분", () => {
    expect(formatDuration(480)).toBe("8h");
    expect(formatDuration(520)).toBe("8h 40m");
  });
});
