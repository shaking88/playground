// 유연근무제 계획표 도메인 타입

/** 요일 (0=일, 1=월, ... 6=토) — JS Date.getDay()와 동일 */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** "HH:mm" 형식의 시각 문자열 (예: "09:30") */
export type TimeString = string;

/** 시각 구간 */
export interface TimeRange {
  start: TimeString;
  end: TimeString;
}

/** 유연근무제에서 지켜야 할 회사 규칙 (고정 정책) */
export interface FlexTimePolicy {
  /** 주 기준근무시간 — 기준 근무시간 산정에 사용 (예: 40) */
  weeklyHours: number;

  /** 주 최대근무시간 — 최대 근무시간(연장 포함) 산정에 사용 (예: 52) */
  maxWeeklyHours: number;

  /** 1일 표준 근무시간 — 자동 분배·참고용 (예: 8) */
  standardDailyHours: number;

  /** 근무로 인정되는 시간대 (이 범위 안에서만 출퇴근, 예: 08:00~23:00) */
  workingWindow: TimeRange;

  /** 요일별 코어타임(반드시 회사에 있어야 하는 시간). 없는 요일은 생략 */
  coreTime: Partial<Record<Weekday, TimeRange>>;

  /**
   * 휴게시간 규칙 (블록을 넘겨서 일할 때 차감, 상한 없음).
   * intervalHours 짜리 근무 블록을 넘겨서 일하면 deductMinutes 를 통째로 차감하고,
   * 다음 블록은 그 휴게가 끝난 뒤부터 다시 센다.
   * 경계는 배타적 — 블록을 딱 맞게 채우고 퇴근하면 차감 없음.
   * 예) interval=4, deduct=30 → 체류 4h까지 0 / ~8h30m 30분 / ~13h 60분 / 그 이상 90분
   */
  breakRule: {
    intervalHours: number;
    deductMinutes: number;
  };

  /** 사용자가 출근 시각을 지정하지 않았을 때의 기본 출근 시각 (예: "08:00") */
  defaultStartTime: TimeString;

  /** 요일별 강제 퇴근 시각 (예: 금요일 15:00). 없는 요일은 생략 */
  mandatoryLeave: Partial<Record<Weekday, TimeString>>;

  /** 공휴일 1일당 월 목표에서 차감할 시간 (예: 8) */
  holidayDeductHours: number;

  /**
   * 야근식대 규칙 — 하루 체류시간(출근~퇴근, 휴게 차감 전)이 기준을 넘으면 청구 가능.
   * warnHours 는 "조금만 더 있으면 받을 수 있는" 구간의 시작이다(알림용).
   * 예) eligible=11.5, warn=11 → 체류 11h미만 none / 11h~11h30m미만 near / 11h30m이상 eligible
   */
  nightMeal: {
    /** 청구 가능 기준 체류시간(시간) */
    eligibleHours: number;
    /** 아깝다고 알려줄 구간의 시작 체류시간(시간) */
    warnHours: number;
    /** 1건당 청구 금액(원) */
    amount: number;
  };
}

/** 휴가 단위 (기준 근무시간에서 차감) */
export type LeaveKind =
  | "annual" // 연차 (1일, 8h)
  | "half" // 반차 (0.5일, 4h)
  | "quarter"; // 반반차 (2h)

/** 사용자가 직접 지정하는 구분 (근무/공휴일/미출근/휴가) */
export type ManualDayType = "work" | "holiday" | "off" | LeaveKind;

/** 하루의 종류 */
export type DayType =
  | "work" // 근무일
  | "holiday" // 공휴일 (기준시간 차감)
  | "weekend" // 주말
  | "off" // 근무 미편성(셋째 주 금요일 자율 휴무) — 기준시간 차감 없음, 나머지 평일로 재분배
  | LeaveKind; // 연차/반차/반반차 (기준시간 차감)

/** 사용자가 매달 채우는 하루치 근무 계획 */
export interface DayPlan {
  /** "YYYY-MM-DD" */
  date: string;
  weekday: Weekday;
  type: DayType;
  /** 출근 시각 (사용자 지정 또는 기본값) */
  startTime?: TimeString;
  /** 퇴근 시각 (계산 결과 또는 사용자 지정) */
  endTime?: TimeString;
}
