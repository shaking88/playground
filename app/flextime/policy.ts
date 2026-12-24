import type { FlexTimePolicy } from "./types";

/** 우리 회사 유연근무제 규칙 */
export const companyPolicy: FlexTimePolicy = {
  // 선택적 근로시간제: 월 단위 총량 관리. 주 40시간 기준 / 주 52시간 최대
  weeklyHours: 40,
  maxWeeklyHours: 52,
  standardDailyHours: 8,

  // 월 기준근무시간 산정 기준 변경 (People팀 공지): 2027-01 부터 역일 → 근무일수 기준
  workingDayBasisFrom: "2027-01",

  // 근무 인정 시간: 07:30 ~ 23:00
  workingWindow: { start: "07:30", end: "23:00" },

  // 코어타임: 월~목 10:00~15:00, 금 10:00~12:00
  coreTime: {
    1: { start: "10:00", end: "15:00" }, // 월
    2: { start: "10:00", end: "15:00" }, // 화
    3: { start: "10:00", end: "15:00" }, // 수
    4: { start: "10:00", end: "15:00" }, // 목
    5: { start: "10:00", end: "12:00" }, // 금
  },

  // 휴게시간: 근무 4시간을 넘겨서 일할 때마다 30분 차감 (상한 없음)
  // → 체류 4h까지 0 / 4h초과~8h30m 30분 / 8h30m초과~13h 60분 / 13h 초과 90분
  breakRule: { intervalHours: 4, deductMinutes: 30 },

  // 출근 시각 미지정 시 기본 08:30
  defaultStartTime: "08:30",

  // 강제 퇴근 요일 없음 (금요일도 다른 평일과 동일하게 시간 제한 없이 근무)
  mandatoryLeave: {},

  // 반차·반반차 기본 시간대 — 반차 10:00~14:00 (코어타임 시작부터), 반반차 13:00~15:00 (코어타임 끝 2시간)
  defaultLeaveStart: { half: "10:00", quarter: "13:00" },

  // 공휴일 1일당 -8시간
  holidayDeductHours: 8,

  // 야근식대: 하루 근무시간(실근무 + 휴가 인정시간)이 10시간 30분 이상이면 12,000원 청구 가능
  // (10시간부터 미리 알려준다). 휴가 없는 날이면 체류 11시간 30분 = 실근무 10시간 30분.
  nightMeal: { eligibleHours: 10.5, warnHours: 10, amount: 12000 },

  // 야근 택시비: 23시 이후 퇴근 + 근무인정시간 8시간 이상이면 최대 7만원 한도 내 실비 지원
  // (부서별 예산 내 사용)
  nightTaxi: { afterTime: "23:00", minWorkHours: 8, maxAmount: 70000 },
};
