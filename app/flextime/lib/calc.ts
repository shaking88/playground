// 유연근무제 계획 계산 로직 (순수 함수 모음)
import type { DayPlan, FlexTimePolicy, LeaveKind, TimeString, Weekday } from "../types";

/** 휴가 단위별 차감 시간(시간) */
export const LEAVE_HOURS: Record<LeaveKind, number> = { annual: 8, half: 4, quarter: 2 };

// ───────────────────────── 시간 변환 ─────────────────────────

/** "HH:mm" → 자정 기준 분 (예: "09:30" → 570) */
export function toMinutes(time: TimeString): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/** 분 → "HH:mm" (예: 570 → "09:30") */
export function toTime(minutes: number): TimeString {
  const m = Math.round(minutes);
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

/** 분 → "Hh Mm" 사람이 읽는 형식 (예: 510 → "8h 30m", 40 → "40m", 0 → "0h") */
export function formatDuration(minutes: number): string {
  const m = Math.round(minutes);
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  if (mm === 0) return `${hh}h`;
  return hh === 0 ? `${mm}m` : `${hh}h ${mm}m`;
}

// ───────────────────────── 휴게시간 ─────────────────────────

/**
 * 총 체류시간(gross, 분)에 대한 휴게 차감(분).
 * 회사 근태 시스템과 동일한 "블록을 넘어서 일할 때 차감" 방식.
 * intervalHours 짜리 근무 블록을 넘겨서 일하면 그때 deductMinutes 를 통째로 차감하고,
 * 다음 블록은 그 휴게가 끝난 뒤부터 다시 센다. 상한은 없다.
 *
 * 경계는 배타적이다 — 블록을 딱 맞게 채우고 퇴근하면 중간에 쉴 일이 없으므로 차감하지 않는다.
 * (체류 4h00m → 실근무 4h00m, 차감 0. 4h01m 부터 30분 차감)
 *   블록 k 를 넘기는 시점(gross) = work + (k-1) × (work + deduct) + 1
 * 예) interval=4h, deduct=30m → 경계 240 / 510 / 780 / 1050 ...
 *   ~240→0 / 241~510→30 / 511~780→60 / 781~1050→90
 * 검증: 회사 2026-08 실적 15일 전건 일치 (예 8h46m→60m, 13h02m→90m)
 */
export function breakForGross(grossMinutes: number, policy: FlexTimePolicy): number {
  const work = policy.breakRule.intervalHours * 60;
  const brk = policy.breakRule.deductMinutes;
  if (grossMinutes <= work) return 0;
  const blocks = Math.ceil((grossMinutes - work) / (work + brk));
  return blocks * brk;
}

/** 출근~퇴근(gross)에서 휴게를 뺀 실근무(net, 분) */
export function netFromGross(grossMinutes: number, policy: FlexTimePolicy): number {
  return grossMinutes - breakForGross(grossMinutes, policy);
}

/**
 * 목표 실근무(net, 분)를 채우려면 몇 시간 체류(gross)해야 하는지.
 * 휴게가 계단식이라 (gross, break)가 서로 모순되지 않는 최소 gross를 찾는다.
 */
export function grossFromNet(netMinutes: number, policy: FlexTimePolicy): number {
  if (netMinutes <= 0) return 0;
  const step = policy.breakRule.deductMinutes;
  for (let brk = 0; brk <= 24 * 60; brk += step) {
    const gross = netMinutes + brk;
    if (breakForGross(gross, policy) === brk) return gross;
  }
  return netMinutes; // 도달 불가 시 안전값
}

// ───────────────────────── 하루 계산 ─────────────────────────

/** 출근/퇴근 시각이 정해진 하루의 실근무(net, 분) */
export function netForDay(start: TimeString, end: TimeString, policy: FlexTimePolicy): number {
  return netFromGross(toMinutes(end) - toMinutes(start), policy);
}

/** 출근 시각 + 목표 net 으로 퇴근 시각 계산 */
export function endFromNet(
  start: TimeString,
  netMinutes: number,
  policy: FlexTimePolicy,
): TimeString {
  return toTime(toMinutes(start) + grossFromNet(netMinutes, policy));
}

// ───────────────────────── 월 목표 ─────────────────────────

/** 그 달의 평일 수 (월~금) */
export function countWeekdays(year: number, month1to12: number): number {
  let count = 0;
  const month = month1to12 - 1;
  for (let d = 1; d <= daysInMonth(year, month1to12); d++) {
    const wd = new Date(year, month, d).getDay();
    if (wd >= 1 && wd <= 5) count++;
  }
  return count;
}

export function daysInMonth(year: number, month1to12: number): number {
  return new Date(year, month1to12, 0).getDate();
}

/** 해당 월에 평일(월~금)에 걸린 공휴일 수 */
export function countWeekdayHolidays(
  year: number,
  month1to12: number,
  holidayDates: Set<string>,
): number {
  let count = 0;
  for (const date of holidayDates) {
    const [y, m, d] = date.split("-").map(Number);
    if (y !== year || m !== month1to12) continue;
    const wd = new Date(y, m - 1, d).getDay();
    if (wd >= 1 && wd <= 5) count++;
  }
  return count;
}

/** 그 달이 "근무일수 기준" 산정 대상인지 (policy.workingDayBasisFrom 이후인지) */
export function usesWorkingDayBasis(
  year: number,
  month1to12: number,
  policy: FlexTimePolicy,
): boolean {
  return `${year}-${String(month1to12).padStart(2, "0")}` >= policy.workingDayBasisFrom;
}

/** 그 달의 근무일수 — 평일 중 공휴일을 뺀 날 수 */
export function countWorkingDays(
  year: number,
  month1to12: number,
  holidayDates: Set<string>,
): number {
  return countWeekdays(year, month1to12) - countWeekdayHolidays(year, month1to12, holidayDates);
}

/**
 * 기준 근무시간(시간 단위). 선택적 근로시간제 = 정산기간(1개월) 총량 관리.
 *
 * 2027-01 부터 (policy.workingDayBasisFrom) — 근무일수 기준:
 *   근무일수 × 1일 표준 근무시간
 *   예) 2027-01: 20일 × 8 = 160h
 *
 * 그 전까지 — 역일 기준:
 *   ⌊ 그 달의 역일수 ÷ 7 × 주기준시간 ⌋ − 평일공휴일수 × 공휴일차감
 *   예) 2026-06: ⌊30÷7×40⌋ − 1×8 = 171 − 8 = 163h
 */
export function monthlyBaseHours(
  year: number,
  month1to12: number,
  holidayDates: Set<string>,
  policy: FlexTimePolicy,
): number {
  if (usesWorkingDayBasis(year, month1to12, policy)) {
    const workingDays = countWorkingDays(year, month1to12, holidayDates);
    return Math.max(0, workingDays * policy.standardDailyHours);
  }
  const base = Math.floor((daysInMonth(year, month1to12) / 7) * policy.weeklyHours);
  const deduct = countWeekdayHolidays(year, month1to12, holidayDates) * policy.holidayDeductHours;
  return Math.max(0, base - deduct);
}

/**
 * 최대 근무시간(시간 단위, 휴일근무 포함). 정산기간 평균 주 52시간.
 *   ⌊ 역일수 ÷ 7 × 주최대시간 ⌋
 * 예) 2026-06: ⌊30÷7×52⌋ = 222h
 */
export function monthlyMaxHours(year: number, month1to12: number, policy: FlexTimePolicy): number {
  return Math.floor((daysInMonth(year, month1to12) / 7) * policy.maxWeeklyHours);
}

/** 기준 근무시간(분) — 자동 분배·집계용 */
export function monthlyTargetMinutes(
  year: number,
  month1to12: number,
  holidayDates: Set<string>,
  policy: FlexTimePolicy,
): number {
  return monthlyBaseHours(year, month1to12, holidayDates, policy) * 60;
}

/**
 * 휴가로 기준 근무시간에서 차감되는 시간(분).
 * 해당 월의 평일이면서 공휴일이 아닌 휴가만 집계.
 */
export function leaveDeductMinutes(
  year: number,
  month1to12: number,
  holidayDates: Set<string>,
  leaveByDate: Record<string, LeaveKind>,
): number {
  let sum = 0;
  for (const [date, kind] of Object.entries(leaveByDate)) {
    const [y, m, d] = date.split("-").map(Number);
    if (y !== year || m !== month1to12) continue;
    const wd = new Date(y, m - 1, d).getDay();
    if (wd < 1 || wd > 5 || holidayDates.has(date)) continue;
    sum += LEAVE_HOURS[kind] * 60;
  }
  return sum;
}

/** 휴가 차감을 반영한 실제 채워야 할 기준 근무시간(분) */
export function adjustedTargetMinutes(
  year: number,
  month1to12: number,
  holidayDates: Set<string>,
  leaveByDate: Record<string, LeaveKind>,
  policy: FlexTimePolicy,
): number {
  return Math.max(
    0,
    monthlyTargetMinutes(year, month1to12, holidayDates, policy) -
      leaveDeductMinutes(year, month1to12, holidayDates, leaveByDate),
  );
}

// ───────────────────────── 자동 균등 분배 ─────────────────────────

/**
 * 한 달의 계획표를 생성한다.
 * - 주말/공휴일/연차: 근무 없음
 * - policy.mandatoryLeave 요일: 강제 퇴근(고정) — 현재 지정된 요일 없음
 * - 사용자가 직접 수정(override)한 날: 그 시각으로 고정
 * - 나머지 근무/반차/반반차: 남은 목표를 30분 블록으로 자동 분배
 *   → override가 늘거나 줄면 나머지 날이 30분 단위로 자동 증차감됨
 */
export function buildMonthlyPlan(
  year: number,
  month1to12: number,
  holidayDates: Set<string>, // "YYYY-MM-DD"
  leaveByDate: Record<string, LeaveKind>,
  offDates: Set<string>, // 근무 미편성(셋째 주 금요일 자율 휴무) "YYYY-MM-DD"
  overrides: Record<string, { start?: TimeString; end?: TimeString }>,
  policy: FlexTimePolicy,
  leaveStarts: Record<string, TimeString> = {}, // 반차·반반차 신청 시간대의 시작 시각
): DayPlan[] {
  const month = month1to12 - 1;
  const total = daysInMonth(year, month1to12);
  const baseMin = monthlyTargetMinutes(year, month1to12, holidayDates, policy);

  const days: DayPlan[] = [];
  const flexIdx: number[] = []; // 자동 분배 대상(override 없는 근무/반차/반반차)
  let fixedNetSum = 0; // 강제 퇴근일 + 사용자가 고정한 날의 net 합
  let leaveDeductMin = 0; // 휴가(연차 8h/반차 4h/반반차 2h)로 분배 목표에서 뺄 시간

  for (let d = 1; d <= total; d++) {
    const wd = new Date(year, month, d).getDay() as Weekday;
    const date = isoDate(year, month1to12, d);

    let type: DayPlan["type"] = "work";
    if (wd === 0 || wd === 6) type = "weekend";
    else if (holidayDates.has(date)) type = "holiday";
    else if (leaveByDate[date]) type = leaveByDate[date];
    else if (offDates.has(date)) type = "off"; // 미출근: 근무 없음, 기준시간 차감 없음(재분배)

    const plan: DayPlan = { date, weekday: wd, type };
    if (type === "half" || type === "quarter") plan.leaveStart = leaveStarts[date];
    const ov = overrides[date];
    const fixed = ov && ov.start && ov.end ? { start: ov.start, end: ov.end } : null;

    // 휴가는 종류를 불문하고(직접 수정한 날 포함) 분배 목표에서 뺀다.
    // 요약의 필요 근무시간(leaveCreditMinutes)과 같은 기준이어야 연장이 부풀지 않는다.
    // 시간이 고정된 휴가일은 겹침을 뺀 실제 인정분으로, 그 외에는 명목 시간으로 뺀다.
    if (type === "annual" || type === "half" || type === "quarter") {
      leaveDeductMin += fixed
        ? leaveCreditForDay({ ...plan, startTime: fixed.start, endTime: fixed.end }, policy)
        : LEAVE_HOURS[type] * 60;
    }

    if (type === "work" && policy.mandatoryLeave[wd]) {
      // 강제 퇴근일(금): override 있으면 그 값, 없으면 기본 출근 → 강제 퇴근
      plan.startTime = fixed?.start ?? policy.defaultStartTime;
      plan.endTime = fixed?.end ?? policy.mandatoryLeave[wd];
      fixedNetSum += netForDay(plan.startTime, plan.endTime, policy);
    } else if (type === "work" || type === "half" || type === "quarter") {
      if (fixed) {
        // 사용자가 직접 수정한 날 → 고정
        plan.startTime = fixed.start;
        plan.endTime = fixed.end;
        fixedNetSum += netForDay(plan.startTime, plan.endTime, policy);
      } else {
        flexIdx.push(days.length);
      }
    }
    days.push(plan);
  }

  // (기준 − 휴가분 − 고정분)을 override 없는 날에 30분 블록으로 균등 분배
  const distTarget = Math.max(0, baseMin - leaveDeductMin);
  const remaining = Math.max(0, distTarget - fixedNetSum);
  if (flexIdx.length > 0) {
    const unit = 30;
    // 반차/반반차 날은 남들보다 4h/2h 적게 일한다. 그만큼 되더해 균등 분배(share)한 뒤
    // 각 날에서 다시 빼면 "하루 몫은 같고 휴가만큼만 덜 일하는" 배분이 된다.
    // 빼기는 반드시 net(실근무) 기준 — 퇴근시각에서 빼면 휴게 경계를 넘을 때 감소분이 어긋난다.
    const cuts = flexIdx.map((dayIdx) => {
      const t = days[dayIdx].type;
      return t === "half" || t === "quarter" ? LEAVE_HOURS[t] * 60 : 0;
    });
    const cutSum = cuts.reduce((a, b) => a + b, 0);
    const totalBlocks = Math.round((remaining + cutSum) / unit);
    const n = flexIdx.length;
    const base = Math.floor(totalBlocks / n);
    const extra = totalBlocks % n; // 남는 블록은 일부 날에 +30분씩
    flexIdx.forEach((dayIdx, k) => {
      const share = (base + (k < extra ? 1 : 0)) * unit;
      const net = Math.max(0, share - cuts[k]);
      // 휴가 시간대를 넣은 날은 그 구간이 끝난 뒤부터 일하는 것으로 둔다.
      // 겹치면 합집합에서 겹친 만큼이 빠져 그 날 몫(share)을 못 채우기 때문이다.
      const window = leaveWindow(days[dayIdx], policy);
      const start = window ? toTime(window.end) : policy.defaultStartTime;
      days[dayIdx].startTime = start;
      days[dayIdx].endTime = endFromNet(start, net, policy);
    });
  }

  return days;
}

// ───────────────────────── 검증 ─────────────────────────

export interface ValidationIssue {
  date: string;
  message: string;
}

/** 계획표가 회사 규칙을 지키는지 검사 */
export function validatePlan(
  days: DayPlan[],
  policy: FlexTimePolicy,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const winStart = toMinutes(policy.workingWindow.start);
  const winEnd = toMinutes(policy.workingWindow.end);

  for (const day of days) {
    if (day.type !== "work" || !day.startTime || !day.endTime) continue;
    const s = toMinutes(day.startTime);
    const e = toMinutes(day.endTime);

    // 근무 인정 시간대
    if (s < winStart || e > winEnd) {
      issues.push({
        date: day.date,
        message: `근무 인정 시간(${policy.workingWindow.start}~${policy.workingWindow.end})을 벗어났어요.`,
      });
    }
    // 출근 < 퇴근
    if (e <= s) {
      issues.push({ date: day.date, message: "퇴근 시각이 출근 시각보다 빨라요." });
      continue;
    }
    // 코어타임 포함
    const core = policy.coreTime[day.weekday];
    if (core && (s > toMinutes(core.start) || e < toMinutes(core.end))) {
      issues.push({
        date: day.date,
        message: `코어타임(${core.start}/${core.end})을 포함해야 해요.`,
      });
    }
    // 강제 퇴근
    const leave = policy.mandatoryLeave[day.weekday];
    if (leave && e > toMinutes(leave)) {
      issues.push({ date: day.date, message: `이 요일은 ${leave}에 퇴근해야 해요.` });
    }
  }
  return issues;
}

// ───────────────────────── 집계 ─────────────────────────

/** 계획표 전체 실근무 합계(분). 근무 + 반차 + 반반차의 근무 블록 합산 */
export function totalNetMinutes(days: DayPlan[], policy: FlexTimePolicy): number {
  return days.reduce((sum, day) => {
    const hasBlock = day.type === "work" || day.type === "half" || day.type === "quarter";
    if (!hasBlock || !day.startTime || !day.endTime) return sum;
    return sum + netForDay(day.startTime, day.endTime, policy);
  }, 0);
}

/**
 * 지금까지 실제로 채운 근무(분) — "현재까지 총근무".
 * - 지난 날: 계획된 출근~퇴근 그대로 집계
 * - 오늘: 출근 시각 ~ 지금 시각까지만 집계 (출근 전이면 0, 계획 퇴근을 넘기면 계획 퇴근까지)
 * - 앞으로 올 날: 집계하지 않음
 * 휴게 차감은 각 날의 체류시간 기준으로 동일하게 적용한다.
 */
export function elapsedNetMinutes(
  days: DayPlan[],
  todayIso: string,
  nowMinutes: number,
  policy: FlexTimePolicy,
): number {
  return days.reduce((sum, day) => {
    const hasBlock = day.type === "work" || day.type === "half" || day.type === "quarter";
    if (!hasBlock || !day.startTime || !day.endTime || day.date > todayIso) return sum;
    if (day.date < todayIso) return sum + netForDay(day.startTime, day.endTime, policy);
    const start = toMinutes(day.startTime);
    const until = Math.min(toMinutes(day.endTime), Math.max(start, nowMinutes));
    return sum + netFromGross(until - start, policy);
  }, 0);
}

/**
 * 휴가로 면제되는 근무(분) — 필요 근무시간에서 빼는 값.
 * 그 날 근무시간(workCreditMinutes)에서 실근무를 뺀 몫, 즉 "휴가가 실제로 채워준 시간"이다.
 * 보통은 명목 시간(연차 8h / 반차 4h / 반반차 2h)과 같지만,
 * 휴가 시간대가 실제 출퇴근과 겹치면 겹친 만큼 줄어든다(회사 근태와 동일).
 * 예) 반차 10:00~14:00 인데 13:20 출근 → 40분 겹침 → 4h 가 아니라 3h20m.
 *
 * 이렇게 두면 "실근무 ≥ 기준 − 휴가" 와 회사의 "실근무+휴가 ≥ 기준" 이 같은 판정이 된다.
 */
export function leaveCreditMinutes(days: DayPlan[], policy: FlexTimePolicy): number {
  let sum = 0;
  for (const day of days) {
    if (day.type !== "annual" && day.type !== "half" && day.type !== "quarter") continue;
    sum += leaveCreditForDay(day, policy);
  }
  return sum;
}

/** 하루치 휴가 인정분(분) — 근무시간에서 실근무를 뺀 몫 */
export function leaveCreditForDay(day: DayPlan, policy: FlexTimePolicy): number {
  return workCreditMinutes(day, policy) - netOfWorkBlock(day, policy);
}

// ───────────────────── 야근식대 · 야근 택시비 ─────────────────────

/** 휴가(연차/반차/반반차)로 인정되는 명목 근무시간(분). 휴가가 아니면 0 */
function leaveMinutes(type: DayPlan["type"]): number {
  return type === "annual" || type === "half" || type === "quarter" ? LEAVE_HOURS[type] * 60 : 0;
}

/** 그 날에 출퇴근을 찍는 근무 블록이 있는지 (근무·반차·반반차) */
function hasWorkBlock(day: DayPlan): boolean {
  return day.type === "work" || day.type === "half" || day.type === "quarter";
}

/** 출퇴근이 찍힌 근무 블록의 실근무(분). 블록이 없으면 0 */
function netOfWorkBlock(day: DayPlan, policy: FlexTimePolicy): number {
  return hasWorkBlock(day) && day.startTime && day.endTime
    ? netForDay(day.startTime, day.endTime, policy)
    : 0;
}

/**
 * 반차·반반차로 신청한 휴가 구간(자정 기준 분). 없으면 null.
 * 종료는 시작 + 휴가 길이(반차 4h / 반반차 2h)다.
 * 연차는 종일이라 구간을 따질 일이 없고, 시작 시각이 비어 있으면 겹침을 알 수 없으므로 null.
 */
export function leaveWindow(
  day: DayPlan,
  policy: FlexTimePolicy,
): { start: number; end: number } | null {
  void policy;
  if (day.type !== "half" && day.type !== "quarter") return null;
  if (!day.leaveStart) return null;
  const start = toMinutes(day.leaveStart);
  return { start, end: start + LEAVE_HOURS[day.type] * 60 };
}

/** 야근식대 판정 — none(해당 없음) / near(조금 더 있으면 가능) / eligible(청구 가능) */
export type NightMealStatus = "none" | "near" | "eligible";

/**
 * 하루치 근무시간(분) — 회사 근태 시스템의 "근로시간" 칸과 같은 값.
 * 휴가도 근무로 인정되므로 실근무에 휴가시간을 더하되, 겹치는 부분은 두 번 세지 않는다.
 *
 *   근무시간 = |휴가 구간 ∪ 출퇴근 구간| − 휴게(실제 체류 기준)
 *
 * 휴게를 합집합이 아니라 **실제 체류** 기준으로 빼는 게 핵심이다.
 * 회사 2026-12 실적으로 검증 — 12/08 반차 10:00~14:00 + 근무 13:20~23:00 은
 * 합집합 13h 지만 휴게는 체류 9h40m 기준인 60분만 빠져서 12h 다(90분이 아니다).
 *
 * 휴가 시간대를 모르면(leaveStart 없음) 겹침을 알 수 없으므로 명목 시간을 그대로 더한다.
 * 근무 블록이 없는 날(공휴일·주말·미출근)은 0, 연차는 8h.
 *
 * 야근식대·야근 택시비 판정도 이 값을 쓴다.
 * 예) 반차 + 08:30~15:30 체류 → 실근무 6h30m + 휴가 4h = 10h30m
 */
export function workCreditMinutes(day: DayPlan, policy: FlexTimePolicy): number {
  const worked = netOfWorkBlock(day, policy);
  const nominal = leaveMinutes(day.type);

  const window = leaveWindow(day, policy);
  if (!window || !hasWorkBlock(day) || !day.startTime || !day.endTime) return worked + nominal;

  const s = toMinutes(day.startTime);
  const e = toMinutes(day.endTime);
  // 떨어져 있으면 겹칠 게 없으니 그냥 더한다
  if (window.end < s || window.start > e) return worked + nominal;

  const union = Math.max(e, window.end) - Math.min(s, window.start);
  return union - breakForGross(e - s, policy);
}

/**
 * 하루의 야근식대 판정. 기준은 근무인정시간(workCreditMinutes)이다.
 * 휴가 날도 대상이며(휴가시간이 합산된다), 공휴일·주말·미출근은 근무시간이 0이라 none.
 */
export function nightMealStatus(day: DayPlan, policy: FlexTimePolicy): NightMealStatus {
  const base = workCreditMinutes(day, policy);
  if (base >= policy.nightMeal.eligibleHours * 60) return "eligible";
  if (base >= policy.nightMeal.warnHours * 60) return "near";
  return "none";
}

/**
 * 야근식대 기준을 채우려면 앞으로 얼마나 더 있어야 하는지(체류 분). 이미 채웠으면 0.
 * 휴가시간은 이미 인정된 몫이므로 기준에서 빼고, 남은 실근무를 체류로 환산해 비교한다.
 */
export function nightMealGrossNeed(day: DayPlan, policy: FlexTimePolicy): number {
  if (!hasWorkBlock(day) || !day.startTime || !day.endTime) return 0;
  // 휴가 인정분은 겹침을 뺀 실제 몫으로 — 그래야 "얼마나 더" 가 근무시간 판정과 어긋나지 않는다
  const needNet = policy.nightMeal.eligibleHours * 60 - leaveCreditForDay(day, policy);
  const needGross = grossFromNet(needNet, policy);
  const gross = toMinutes(day.endTime) - toMinutes(day.startTime);
  return Math.max(0, needGross - gross);
}

/** 계획표에서 야근식대를 청구할 수 있는 날의 수와 총 금액 */
export function nightMealSummary(
  days: DayPlan[],
  policy: FlexTimePolicy,
): { count: number; amount: number } {
  const count = days.filter((day) => nightMealStatus(day, policy) === "eligible").length;
  return { count, amount: count * policy.nightMeal.amount };
}

/**
 * 야근 택시비 지원 대상인지. 두 조건을 모두 만족해야 한다.
 *  - policy.nightTaxi.afterTime 이후(정각 포함) 퇴근
 *  - 그날 근무인정시간(실근무 + 휴가)이 minWorkHours 이상
 * 실비 지원이라 금액은 한도(maxAmount)일 뿐 확정 금액이 아니다.
 */
export function nightTaxiEligible(day: DayPlan, policy: FlexTimePolicy): boolean {
  if (!hasWorkBlock(day) || !day.startTime || !day.endTime) return false;
  if (toMinutes(day.endTime) < toMinutes(policy.nightTaxi.afterTime)) return false;
  return workCreditMinutes(day, policy) >= policy.nightTaxi.minWorkHours * 60;
}

/** 계획표에서 야근 택시비를 지원받을 수 있는 날의 수와 한도 합계 */
export function nightTaxiSummary(
  days: DayPlan[],
  policy: FlexTimePolicy,
): { count: number; maxAmount: number } {
  const count = days.filter((day) => nightTaxiEligible(day, policy)).length;
  return { count, maxAmount: count * policy.nightTaxi.maxAmount };
}

// ───────────────────────── 유틸 ─────────────────────────

function isoDate(year: number, month1to12: number, day: number): string {
  return `${year}-${String(month1to12).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * 그 날이 "매월 셋째 주 금요일"인지. (자율 휴무 선택 가능일)
 *
 * 정책 정의: 주는 월~일이고, 그 달에 통째로 들어가는 첫 주(= 첫 월요일이 시작하는 주)를
 * 첫째 주로 센다. 그로부터 2주 뒤가 셋째 주이고, 그 주의 금요일이 자율 휴무일이다.
 * → 자율 휴무일 = (그 달 첫 월요일) + 18일
 *
 * 주의: 금요일을 순서대로 세는 "세 번째 금요일"과는 다르다.
 * (예: 2026-10 첫 월요일 5일 → 셋째 주 19~25 → 23일. 금요일로는 4번째)
 * (예: 2026-11 첫 월요일 2일 → 셋째 주 16~22 → 20일 / 2026-12 첫 월요일 7일 → 25일)
 */
export function isThirdWeekFriday(date: string): boolean {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return false;
  if (new Date(y, m - 1, d).getDay() !== 5) return false; // 금요일?

  // 그 달의 첫 월요일 (1일의 요일로 역산: 월=1 → 1일, 그 외는 다음 월요일)
  const firstWeekday = new Date(y, m - 1, 1).getDay(); // 0=일 … 6=토
  const firstMonday = firstWeekday === 1 ? 1 : firstWeekday === 0 ? 2 : 9 - firstWeekday;

  return d === firstMonday + 18;
}
