// 사이트 화면에서 읽은 문자열을 숫자·날짜로 바꾸는 헬퍼.
// 세 브라우저 소스가 같은 형식을 쓰므로 여기 한곳에 둔다.

/** "₩779,634" → 779634 */
export function parsePrice(text: string): number {
  return Number(text.replace(/[^0-9]/g, ""));
}

/**
 * "직항" → 0, "경유 1회" → 1. 알 수 없으면 경유로 친다.
 * 불명시 경유로 보는 게 안전하다 — 필터가 그 항공편을 떨어뜨리고,
 * 반대로 직항으로 가정하면 조건 위반 항공편이 통과한다.
 */
export function parseStops(text: string): number {
  if (text.includes("직항")) return 0;
  const n = text.match(/(\d+)/);
  return n ? Number(n[1]) : 1;
}

/** "2027-02-23" 에 하루를 더한다. 다음날 도착 표기를 날짜로 바꿀 때 쓴다 */
export function nextDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + 1));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`;
}
