// 시각은 전부 KST 로 통일한다. 괌은 UTC+10 이고 서머타임이 없어서
// 한국(UTC+9)과 늘 정확히 1시간 차이다.

/** 괌의 UTC 오프셋 (시간) */
const GUM_OFFSET_H = 10;
/** 한국의 UTC 오프셋 (시간) */
const KST_OFFSET_H = 9;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** UTC 밀리초를 KST ISO 문자열로 찍는다. 머신 시간대에 영향받지 않게 UTC 게터만 쓴다 */
function formatKst(utcMs: number): string {
  const k = new Date(utcMs + KST_OFFSET_H * 3_600_000);
  return (
    `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}` +
    `T${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}:00+09:00`
  );
}

function toUtcMs(date: string, hhmm: string, offsetH: number): number {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  return Date.UTC(y, m - 1, d, hh - offsetH, mm);
}

/**
 * 인천 쪽 시각. 이미 KST 라 환산 없이 ISO 모양만 맞춘다.
 * @param date "YYYY-MM-DD"
 * @param hhmm "HH:MM" (사이트 표기 그대로)
 */
export function kst(date: string, hhmm: string): string {
  return formatKst(toUtcMs(date, hhmm, KST_OFFSET_H));
}

/**
 * 괌 쪽 시각을 KST 로 환산한다. 결과는 1시간 이르다.
 * 00:00~00:59 는 전날로 넘어간다.
 * @param date 괌 현지 기준 "YYYY-MM-DD"
 * @param hhmm 괌 현지 기준 "HH:MM" (사이트 표기 그대로)
 */
export function gumToKst(date: string, hhmm: string): string {
  return formatKst(toUtcMs(date, hhmm, GUM_OFFSET_H));
}

/** KST ISO 문자열에서 자정부터의 분을 뽑는다. 필터의 시각 비교용 */
export function minuteOfDay(iso: string): number {
  const hh = Number(iso.slice(11, 13));
  const mm = Number(iso.slice(14, 16));
  return hh * 60 + mm;
}
