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

  /**
   * 월 기준근무시간을 "근무일수 기준"으로 산정하기 시작하는 달 ("YYYY-MM").
   * 이 달부터는 근무일수 × 1일 표준 근무시간, 그 전까지는 역일 기준.
   */
  workingDayBasisFrom: string;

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

  /**
   * 반차·반반차를 새로 지정할 때 채워 넣을 기본 시작 시각.
   * 휴가 시간대를 알아야 실제 출퇴근과 겹치는 부분을 두 번 세지 않는다.
   * 연차는 종일이라 시간대가 필요 없어서 생략한다.
   */
  defaultLeaveStart: Partial<Record<LeaveKind, TimeString>>;

  /** 공휴일 1일당 월 목표에서 차감할 시간 (예: 8) */
  holidayDeductHours: number;

  /**
   * 야근식대 규칙 — 하루 근무시간이 기준을 넘으면 청구 가능.
   * 근무시간 = 실근무(휴게 차감 후) + 휴가 인정시간(연차 8h/반차 4h/반반차 2h).
   * warnHours 는 "조금만 더 있으면 받을 수 있는" 구간의 시작이다(알림용).
   * 예) eligible=10.5, warn=10 → 근무 10h미만 none / 10h~10h30m미만 near / 10h30m이상 eligible
   */
  nightMeal: {
    /** 청구 가능 기준 근무시간(시간) */
    eligibleHours: number;
    /** 아깝다고 알려줄 구간의 시작 근무시간(시간) */
    warnHours: number;
    /** 1건당 청구 금액(원) */
    amount: number;
  };

  /**
   * 야근 택시비 규칙 — 늦게 퇴근하면서 그날 근무시간도 채웠을 때 실비 지원.
   * 근무시간 기준은 야근식대와 같다(실근무 + 휴가 인정시간).
   * 예) after="23:00", minWorkHours=8 → 23:00 이후 퇴근 + 근무 8h 이상이면 대상
   */
  nightTaxi: {
    /** 이 시각 이후(정각 포함) 퇴근해야 대상 */
    afterTime: TimeString;
    /** 대상이 되는 최소 근무시간(시간) */
    minWorkHours: number;
    /** 1건당 지원 한도(원). 실비 지원이므로 실제 금액은 영수증에 따른다 */
    maxAmount: number;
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
  /**
   * 반차·반반차를 신청한 시작 시각. 종료는 시작 + 휴가 길이(반차 4h / 반반차 2h).
   * 회사 근태는 이 구간과 실제 출퇴근 구간을 합집합으로 묶어 근무시간을 센다.
   * 비어 있으면 겹침을 알 수 없으므로 명목 시간을 그대로 더한다.
   */
  leaveStart?: TimeString;
}
