import type { FlexTimePolicy } from "./types";

/** 우리 회사 유연근무제 규칙 */
export const companyPolicy: FlexTimePolicy = {
  // 선택적 근로시간제: 월 단위 총량 관리. 주 40시간 기준 / 주 52시간 최대
  weeklyHours: 40,
  maxWeeklyHours: 52,
  standardDailyHours: 8,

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

  // 휴게시간: 4시간당 30분, 상한 60분 (4h이하 0 / 4~8h 30분 / 8h초과 60분)
  breakRule: { intervalHours: 4, deductMinutes: 30, maxMinutes: 60 },

  // 출근 시각 미지정 시 기본 08:00
  defaultStartTime: "08:00",

  // 금요일은 항상 15:00 퇴근 (08:00 출근 시 6.5h)
  mandatoryLeave: { 5: "15:00" },

  // 공휴일 1일당 -8시간
  holidayDeductHours: 8,
};
