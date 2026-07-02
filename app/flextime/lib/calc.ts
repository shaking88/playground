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

/** 분 → "Hh Mm" 사람이 읽는 형식 (예: 510 → "8h 30m") */
export function formatDuration(minutes: number): string {
  const m = Math.round(minutes);
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return mm === 0 ? `${hh}h` : `${hh}h ${mm}m`;
}

// ───────────────────────── 휴게시간 ─────────────────────────

/**
 * 총 체류시간(gross, 분)에 대한 휴게 차감(분).
 * "근무 intervalHours 채움 → 휴게 deductMinutes 채움"을 반복하는 점진 충전식.
 * 근무가 한 구간(intervalHours)에 도달하기 전까지는 휴게 0, 도달 후 초과 체류분이
 * 먼저 휴게(최대 deductMinutes)를 채우고, 휴게가 다 차면 다시 근무로 잡힌다. maxMinutes 상한.
 * 예) interval=4, deduct=30, max=60
 *   240(4h)→0 / 241→1 / 270→30 / 271→30 / 540(8h+휴게1h)→60
 */
export function breakForGross(grossMinutes: number, policy: FlexTimePolicy): number {
  if (grossMinutes <= 0) return 0;
  const work = policy.breakRule.intervalHours * 60;
  const brk = policy.breakRule.deductMinutes;
  const cycle = work + brk;
  const full = Math.floor(grossMinutes / cycle);
  const rem = grossMinutes % cycle;
  const deduct = full * brk + Math.max(0, rem - work); // 근무 먼저 채우고 초과분이 휴게
  return Math.min(deduct, policy.breakRule.maxMinutes);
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

/**
 * 기준 근무시간(시간 단위). 선택적 근로시간제 = 정산기간(1개월) 평균 주 40시간.
 *   ⌊ 그 달의 역일수 ÷ 7 × 주기준시간 ⌋ − 평일공휴일수 × 공휴일차감
 * 예) 2026-06: ⌊30÷7×40⌋ − 1×8 = 171 − 8 = 163h
 */
export function monthlyBaseHours(
  year: number,
  month1to12: number,
  holidayDates: Set<string>,
  policy: FlexTimePolicy,
): number {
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
 * - 금요일: 강제 퇴근(고정)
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
): DayPlan[] {
  const month = month1to12 - 1;
  const total = daysInMonth(year, month1to12);
  const baseMin = monthlyTargetMinutes(year, month1to12, holidayDates, policy);

  const days: DayPlan[] = [];
  const flexIdx: number[] = []; // 자동 분배 대상(override 없는 근무/반차/반반차)
  let fixedNetSum = 0; // 금요일 + 사용자가 고정한 날의 net 합
  let annualDeductMin = 0; // 연차(종일)로 분배 목표에서 뺄 시간

  for (let d = 1; d <= total; d++) {
    const wd = new Date(year, month, d).getDay() as Weekday;
    const date = isoDate(year, month1to12, d);

    let type: DayPlan["type"] = "work";
    if (wd === 0 || wd === 6) type = "weekend";
    else if (holidayDates.has(date)) type = "holiday";
    else if (leaveByDate[date]) type = leaveByDate[date];
    else if (offDates.has(date)) type = "off"; // 미출근: 근무 없음, 기준시간 차감 없음(재분배)

    const plan: DayPlan = { date, weekday: wd, type };
    const ov = overrides[date];
    const fixed = ov && ov.start && ov.end ? { start: ov.start, end: ov.end } : null;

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
    } else if (type === "annual") {
      annualDeductMin += LEAVE_HOURS.annual * 60;
    }
    days.push(plan);
  }

  // (기준 − 연차분 − 고정분)을 override 없는 날에 30분 블록으로 균등 분배
  const distTarget = Math.max(0, baseMin - annualDeductMin);
  const remaining = Math.max(0, distTarget - fixedNetSum);
  if (flexIdx.length > 0) {
    const unit = 30;
    const totalBlocks = Math.round(remaining / unit);
    const n = flexIdx.length;
    const base = Math.floor(totalBlocks / n);
    const extra = totalBlocks % n; // 남는 블록은 일부 날에 +30분씩
    flexIdx.forEach((dayIdx, k) => {
      const net = (base + (k < extra ? 1 : 0)) * unit;
      days[dayIdx].startTime = policy.defaultStartTime;
      days[dayIdx].endTime = endFromNet(policy.defaultStartTime, net, policy);
    });
  }

  // 반차/반반차(override 없는 것)는 분배된 퇴근시각에서 휴가시간(4h/2h)만큼 당겨 퇴근
  for (const idx of flexIdx) {
    const dt = days[idx];
    if ((dt.type === "half" || dt.type === "quarter") && dt.startTime && dt.endTime) {
      const cut = LEAVE_HOURS[dt.type] * 60;
      const end = Math.max(toMinutes(dt.startTime), toMinutes(dt.endTime) - cut);
      dt.endTime = toTime(end);
    }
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
 * 휴가로 면제되는 근무(분) — 필요 근무시간에서 빼는 값.
 * 연차 종일 8h, 반차 4h, 반반차 2h 를 정액으로 차감한다(휴게 경계와 무관).
 * 그 날 실제 근무 블록은 totalNetMinutes 가 별도로 휴게 규칙에 따라 집계하므로,
 * 휴가는 명목 시간만큼만 더해야 이중 계산 없이 정확하다.
 * 예) 08:00~12:00 + 반차 → 근무 4h + 반차 4h = 8h 차감.
 */
export function leaveCreditMinutes(days: DayPlan[], policy: FlexTimePolicy): number {
  void policy;
  let sum = 0;
  for (const day of days) {
    if (day.type === "annual" || day.type === "half" || day.type === "quarter") {
      sum += LEAVE_HOURS[day.type] * 60;
    }
  }
  return sum;
}

// ───────────────────────── 유틸 ─────────────────────────

function isoDate(year: number, month1to12: number, day: number): string {
  return `${year}-${String(month1to12).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * 그 날이 "매월 셋째 주 금요일"인지. (자율 휴무 선택 가능일)
 * 정책 정의: 월요일 기준으로 주차를 계산해 "세 번째 월요일이 있는 주의 금요일".
 * 셋째 월요일은 항상 그 달 15~21일이고, 같은 주 금요일은 +4일 → 19~25일에 떨어진다.
 * (예: 2026-07 셋째 월요일 20일 → 그 주 금요일 24일)
 */
export function isThirdFriday(date: string): boolean {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return false;
  if (new Date(y, m - 1, d).getDay() !== 5) return false; // 금요일?
  return d >= 19 && d <= 25; // d-4(같은 주 월요일)가 셋째 월요일 범위(15~21)에 듦
}
