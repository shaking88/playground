import { EARLIEST_DEPART_MIN, LATEST_ARRIVE_MIN } from "./config";
import { minuteOfDay } from "./time";
import type { Leg, LegQuote, Quote, SourceName } from "./types";

/**
 * 왕복·편도 Quote 를 내놓는 소스들. 구글은 여기 없다 — 가는 편 목록 첫 화면까지만
 * 열려서 왕복 조합을 만들 수 없고, 조건 미검증 참고가(ReferencePrice)만 내놓는다
 * (sources/google.ts 상단 설명). 칸을 만들어 두면 비교표에 영원히 비어 있는 줄이
 * 하나 남아 "조회 실패"처럼 읽힌다.
 */
const QUOTE_SOURCES: SourceName[] = ["naver", "skyscanner", "trip"];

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

/**
 * 편도 목록에서 조건을 만족하는 것만 남긴다. 왕복과 규칙이 갈라지면 언젠가
 * 어긋나므로 legOk 하나만 재사용한다 — 편도용 규칙을 따로 만들지 않는다.
 */
export function filterLegQuotes(legs: LegQuote[]): LegQuote[] {
  return legs.filter((l) => legOk(l.leg)).sort((a, b) => a.totalPrice - b.totalPrice);
}

/** 정렬 여부와 무관하게 최저가 편도 한 건. 없으면 null */
export function cheapestLegQuote(legs: LegQuote[]): LegQuote | null {
  return legs.reduce<LegQuote | null>(
    (best, l) => (best === null || l.totalPrice < best.totalPrice ? l : best),
    null,
  );
}

/** 소스별 최저가. 결과가 없는 소스는 null — 메일의 비교 표가 이걸 쓴다 */
export function cheapestBySource(quotes: Quote[]): Partial<Record<SourceName, number | null>> {
  const out: Partial<Record<SourceName, number | null>> = {};
  for (const name of QUOTE_SOURCES) {
    out[name] = cheapest(quotes.filter((q) => q.source === name))?.totalPrice ?? null;
  }
  return out;
}
