import { EARLIEST_DEPART_MIN, LATEST_ARRIVE_MIN } from "./config";
import { minuteOfDay } from "./time";
import type { Leg, Quote, SourceName } from "./types";

const ALL_SOURCES: SourceName[] = ["naver", "skyscanner", "trip", "google"];

/**
 * 거르는 규칙은 여기 한 곳에만 둔다. 소스 어댑터는 거르지 않는다.
 * 시각은 전부 KST 라고 전제한다 (괌 환산은 어댑터가 이미 했다).
 */
function legOk(leg: Leg): boolean {
  if (leg.stops !== 0) return false;
  if (minuteOfDay(leg.departAt) < EARLIEST_DEPART_MIN) return false;
  // 다음날 도착은 시각만으로 판정하면 안 된다 — 01:30 도착이 "22:00 이전" 으로
  // 읽혀 야간편이 통과해 버린다. 출발과 같은 날 도착해야 한다
  if (leg.arriveAt.slice(0, 10) !== leg.departAt.slice(0, 10)) return false;
  if (minuteOfDay(leg.arriveAt) > LATEST_ARRIVE_MIN) return false;
  return true;
}

/** 조건에 맞는 것만 남기고 총액 오름차순으로 정렬한다 */
export function filterQuotes(quotes: Quote[]): Quote[] {
  return quotes
    .filter((q) => legOk(q.outbound) && legOk(q.inbound))
    .sort((a, b) => a.totalPrice - b.totalPrice);
}

/** 정렬 여부와 무관하게 최저가 한 건. 없으면 null */
export function cheapest(quotes: Quote[]): Quote | null {
  return quotes.reduce<Quote | null>(
    (best, q) => (best === null || q.totalPrice < best.totalPrice ? q : best),
    null,
  );
}

/** 소스별 최저가. 결과가 없는 소스는 null — 메일의 비교 표가 이걸 쓴다 */
export function cheapestBySource(quotes: Quote[]): Record<SourceName, number | null> {
  const out = {} as Record<SourceName, number | null>;
  for (const name of ALL_SOURCES) {
    out[name] = cheapest(quotes.filter((q) => q.source === name))?.totalPrice ?? null;
  }
  return out;
}
