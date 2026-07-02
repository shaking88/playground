import type { Weekend } from "./types";

const WEEKDAY_LABEL = ["일", "월", "화", "수", "목", "금", "토"];

/** Date → "YYYYMMDD" (API 파라미터용) */
export function fmt(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}${m}${dd}`;
}

/** Date → "M/D(요일)" (화면 표시용) */
export function fmtDisplay(d: Date): string {
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAY_LABEL[d.getDay()]})`;
}

/**
 * "YYYY-MM" 안의 조회 가능한 주말 목록을 만든다.
 * - 금요일마다 2박3일(금~일)·1박2일(토~일) 두 옵션을 생성
 * - 오늘 이전 날짜와 다음 달로 넘어가는 일요일은 제외
 */
export function getWeekends(yearMonth: string): Weekend[] {
  const [year, month] = yearMonth.split("-").map(Number);
  const weekends: Weekend[] = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const daysInMonth = new Date(year, month, 0).getDate();

  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(year, month - 1, d);
    if (date.getDay() !== 5) continue; // 금요일만

    const fri = new Date(year, month - 1, d);
    const sat = new Date(year, month - 1, d + 1);
    const sun = new Date(year, month - 1, d + 2);

    // 2박3일: 금~일
    if (fri >= today && sun.getMonth() === month - 1) {
      weekends.push({
        label: `${fmtDisplay(fri)} ~ ${fmtDisplay(sun)} (2박3일)`,
        arrDate: fmt(fri),
        depDate: fmt(sun),
        type: "2박3일",
      });
    }
    // 1박2일: 토~일
    if (sat >= today && sun.getMonth() === month - 1) {
      weekends.push({
        label: `${fmtDisplay(sat)} ~ ${fmtDisplay(sun)} (1박2일)`,
        arrDate: fmt(sat),
        depDate: fmt(sun),
        type: "1박2일",
      });
    }
  }
  return weekends;
}
