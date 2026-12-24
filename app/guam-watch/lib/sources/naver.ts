import { gumToKst, kst } from "../time";
import type { Leg, LegQuote, Quote, SearchQuery, Source } from "../types";

/**
 * 네이버 항공권 내부 API 를 그대로 부른다. 쿠키·로그인·브라우저 없이 순수 fetch 로 된다
 * (실측: .superpowers/.../naver-api-findings.md). 응답 모양은
 * tests/guam-watch/fixtures/naver.json 에 박제해 뒀다 — 네이버가 바꾸면 그 캡처본을
 * 다시 뜨고 여기를 고친다.
 */
const ENDPOINT = "https://flight-api.naver.com/flight/international/searchFlights";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";

// ── 네이버 응답의 필요한 부분만 적은 타입. 전체 스펙이 아니라 우리가 쓰는 필드만이다 ──

interface NaverEndpointInfo {
  airportCode: string;
  /** "YYYYMMDD" */
  date: string;
  /** "HHMM" */
  time: string;
}

interface NaverSegment {
  departure: NaverEndpointInfo;
  arrival: NaverEndpointInfo;
  marketingCarrier: { airlineCode: string; flightNumber: string };
}

interface NaverItinerary {
  itineraryId: string;
  segments: NaverSegment[];
}

interface NaverFareAmount {
  totalFare: number;
}

interface NaverFare {
  adult: NaverFareAmount;
  /** 없는 경우가 있다 — 그때는 성인 요금으로 대체한다 */
  child?: NaverFareAmount;
}

interface NaverFareMapping {
  /**
   * 왕복은 "가는편itineraryId-오는편itineraryId" (구간 구분자는 "-" 가 아니라 "+"
   * 라서 이 분리가 안전하다). 편도는 "-" 조인 없는 단일 id 다(실측,
   * naver-api-findings.md) — 같은 타입을 두 응답 모양에 같이 쓴다.
   */
  itineraryIds: string;
  fares: NaverFare[];
}

interface NaverResponse {
  status?: {
    isCompleted?: boolean;
    /** 코드 → 표시 이름. 여기 없는 코드는 코드 그대로 쓴다 */
    airlinesCodeMap?: Record<string, string>;
  };
  /**
   * optional — pickCompletedEvent 가 완료 이벤트를 못 찾으면 완료 전 초기 이벤트를
   * 대신 돌려주는데(실측), 그 이벤트엔 이 필드들이 아예 없을 수 있다. 소비하는
   * 쪽에서 ?? [] 로 기본값을 준다(Task 18 Fix 4) — 여기서 필수로 두면 "없을 수
   * 있다"는 사실 자체를 타입이 숨기게 된다.
   */
  itineraries?: NaverItinerary[];
  fareMappings?: NaverFareMapping[];
}

function toIsoDate(yyyymmdd: string): string {
  return `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
}

function toHHMM(hhmm: string): string {
  return `${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}`;
}

/**
 * 공항 코드로 어느 쪽 시각인지 판단해 KST 로 통일한다.
 * q.from(인천 쪽)이면 이미 KST, 아니면(괌 쪽) 환산이 필요하다.
 */
function localTime(q: SearchQuery, info: NaverEndpointInfo): string {
  const date = toIsoDate(info.date);
  const time = toHHMM(info.time);
  return info.airportCode === q.from ? kst(date, time) : gumToKst(date, time);
}

function toLeg(it: NaverItinerary, q: SearchQuery, airlineMap: Record<string, string>): Leg {
  const first = it.segments[0];
  const last = it.segments[it.segments.length - 1];
  const code = first.marketingCarrier.airlineCode;
  return {
    carrier: airlineMap[code] ?? code,
    // date + time 으로 조립한다. dateTime 필드는 캡처본에 따라 있다가도 없어서(실측)
    // 거기 의존하면 어느 날 조용히 깨진다.
    departAt: localTime(q, first.departure),
    arriveAt: localTime(q, last.arrival),
    stops: it.segments.length - 1,
  };
}

/**
 * fares 중 "3인 총액"이 가장 싼 것을 고른다.
 * 화면에 크게 보이는 가격은 성인 1인 기준이라 3배 하면 틀린다 — 반드시
 * adult.totalFare * 인원수(성인) + child.totalFare * 인원수(소아) 로 더한다.
 * child 운임이 없는 fare 는 성인 요금으로 대체한다.
 */
function cheapestTotal(fares: NaverFare[], q: SearchQuery): number | null {
  let best: number | null = null;
  for (const fare of fares) {
    const childFare = fare.child ?? fare.adult;
    const total = fare.adult.totalFare * q.adults + childFare.totalFare * q.children;
    if (best === null || total < best) best = total;
  }
  return best;
}

function buildDeepLink(q: SearchQuery): string {
  const dep = q.departDate.replace(/-/g, "");
  const ret = q.returnDate.replace(/-/g, "");
  return (
    `https://flight.naver.com/flights/international/${q.from}-${q.to}-${dep}/${q.to}-${q.from}-${ret}` +
    `?adult=${q.adults}&child=${q.children}&infant=0&fareType=Y`
  );
}

/**
 * 편도 한 방향의 딥링크. 왕복과 경로 모양만 다르다("/{도착}-{출발}-{날짜}" 구간이
 * 없다) — 실측(naver-api-findings.md 갱신분): 이 모양이 편도 조회 요청의
 * referer 와도 정확히 같다. "out" 은 ICN→GUM(가는 날짜), "in" 은 GUM→ICN(오는 날짜).
 */
function buildOneWayDeepLink(q: SearchQuery, direction: "out" | "in"): string {
  const from = direction === "out" ? q.from : q.to;
  const to = direction === "out" ? q.to : q.from;
  const date = (direction === "out" ? q.departDate : q.returnDate).replace(/-/g, "");
  return (
    `https://flight.naver.com/flights/international/${from}-${to}-${date}` +
    `?adult=${q.adults}&child=${q.children}&infant=0&fareType=Y`
  );
}

/**
 * itineraryId 로 여정을 찾아 Leg 로 바꾼다. 못 찾으면 null — 응답이 깨졌거나
 * fareMappings 가 존재하지 않는 itineraryId 를 가리키는 경우(실측상 없었지만
 * 방어적으로 둔다)를 호출부가 조용히 건너뛸 수 있게 한다.
 */
function resolveLeg(
  itineraryById: Map<string, NaverItinerary>,
  id: string,
  q: SearchQuery,
  airlineMap: Record<string, string>,
): Leg | null {
  const it = itineraryById.get(id);
  return it ? toLeg(it, q, airlineMap) : null;
}

/**
 * 응답(SSE 에서 골라낸 이벤트 하나)을 Quote[] 로 바꾼다. 거르지 않는다 —
 * 직항·시각 판정은 filter.ts 가 한다. 괌 쪽 시각만 여기서 KST 로 환산한다.
 * 어느 공항 시각인지 아는 건 여기뿐이기 때문이다.
 */
export function parseNaver(raw: unknown, q: SearchQuery): Quote[] {
  const data = raw as NaverResponse;
  const airlineMap = data.status?.airlinesCodeMap ?? {};
  const itineraryById = new Map((data.itineraries ?? []).map((it) => [it.itineraryId, it] as const));
  const deepLink = buildDeepLink(q);

  const quotes: Quote[] = [];
  for (const mapping of data.fareMappings ?? []) {
    // 왕복만 "가는편id-오는편id" 로 조인돼 있다. 구간 구분자는 "-" 가 아니라 "+" 라서
    // 이 분리는 안전하다(실측, naver-api-findings.md).
    const [outId, inId] = mapping.itineraryIds.split("-");
    const outLeg = resolveLeg(itineraryById, outId, q, airlineMap);
    const inLeg = resolveLeg(itineraryById, inId, q, airlineMap);
    if (!outLeg || !inLeg) continue;

    const totalPrice = cheapestTotal(mapping.fares, q);
    if (totalPrice === null) continue;

    quotes.push({
      source: "naver",
      structure: "roundtrip",
      totalPrice,
      outbound: outLeg,
      inbound: inLeg,
      deepLink,
    });
  }
  return quotes;
}

/**
 * 편도 응답을 LegQuote[] 로 바꾼다. parseNaver 와 거의 전부 같다 — 세그먼트→Leg
 * 변환(toLeg), 요금 중 3인 총액 최저 고르기(cheapestTotal), 항공사 이름 조회가
 * 전부 공유된다. 다른 점은 단 하나, fareMappings[].itineraryIds 가 "-" 조인 없는
 * 단일 id 라는 것뿐이다(실측, naver-api-findings.md). 거르지 않는다 — filter.ts 가 한다.
 */
export function parseNaverLegs(
  raw: unknown,
  q: SearchQuery,
  direction: "out" | "in",
): LegQuote[] {
  const data = raw as NaverResponse;
  const airlineMap = data.status?.airlinesCodeMap ?? {};
  const itineraryById = new Map((data.itineraries ?? []).map((it) => [it.itineraryId, it] as const));
  const deepLink = buildOneWayDeepLink(q, direction);

  const legs: LegQuote[] = [];
  for (const mapping of data.fareMappings ?? []) {
    const leg = resolveLeg(itineraryById, mapping.itineraryIds, q, airlineMap);
    if (!leg) continue;

    const totalPrice = cheapestTotal(mapping.fares, q);
    if (totalPrice === null) continue;

    legs.push({ source: "naver", direction, totalPrice, leg, deepLink });
  }
  return legs;
}

// ── SSE 처리. 파싱(parseNaver)과는 분리해서 각각 따로 이해할 수 있게 한다 ──

/** parseSseEvents 의 결과. 이벤트 목록과, 파싱하다 버린(손상된) 이벤트 수를 함께 담는다. */
export interface SseParseResult {
  events: unknown[];
  /**
   * 내용이 있었는데 JSON 파싱에 실패해 버린 이벤트 수. 하트비트(빈 "data:" 줄)는
   * 애초에 내용이 없어 파싱을 시도조차 안 하므로 여기 안 들어간다 — "하트비트라서
   * 건너뜀"과 "내용이 있었는데 깨짐"은 pickCompletedEvent 가 구분해야 하는 서로
   * 다른 상황이다(Task 18 Finding 2 — 2차 리뷰).
   */
  droppedMalformed: number;
}

/**
 * 본문을 줄 단위로 쪼개 "data:" 로 시작하는 줄만 JSON 으로 파싱한다.
 * 파트너 20곳이 응답하는 대로 누적 이벤트가 쌓이기 때문에 줄이 여러 개일 수 있다(실측).
 *
 * 장수명 SSE 의 표준 관행대로, 내용 없는 "data:" 하트비트 줄이 실제 이벤트 사이에
 * 섞여 온다(실측 — isNonstop:true 응답에서도 나온다). JSON.parse("") 는 던지므로
 * 빈 줄은 건너뛴다. 또한 이벤트 하나가 깨져 있어도(payload 자체가 깨진 JSON)
 * try/catch 로 그 줄만 버리고 나머지는 살린다 — 응답 하나가 줄 하나 때문에
 * 통째로 사라지면, 가장 싸고 유일하게 편도를 주는 네이버가 하트비트 한 줄에 죽는다
 * (Task 18 Fix 3). 다만 "버렸다"는 사실 자체는 droppedMalformed 로 남겨 호출자에게
 * 알린다 — 그래야 pickCompletedEvent 가 "하트비트라 건너뛴 것"과 "완료 이벤트가
 * 손상돼서 버려진 것"을 구분할 수 있다(Finding 2).
 */
export function parseSseEvents(body: string): SseParseResult {
  const events: unknown[] = [];
  let droppedMalformed = 0;
  for (const rawLine of body.split("\n")) {
    const line = rawLine.trim();
    if (!line.startsWith("data:")) continue;
    const payload = line.slice("data:".length).trim();
    if (payload === "") continue; // 하트비트 — 내용 없음, 손상이 아니다
    try {
      events.push(JSON.parse(payload));
    } catch {
      // 이 이벤트 하나만 버리고 계속한다 — 응답 전체를 버리지 않는다.
      // 다만 버렸다는 사실은 기록해 둔다(아래 pickCompletedEvent 참고).
      droppedMalformed++;
    }
  }
  return { events, droppedMalformed };
}

function isCompletedEvent(event: unknown): boolean {
  if (typeof event !== "object" || event === null) return false;
  const status = (event as { status?: { isCompleted?: boolean } }).status;
  return status?.isCompleted === true;
}

/**
 * status.isCompleted === true 인 이벤트를 고른다.
 *
 * 완료 이벤트가 없고, 파싱 손상도 전혀 없었다면 마지막 이벤트로 폴백한다 —
 * 스트림이 중간에 끊겨도 조용히 빈 결과로 끝나는 것보다는 마지막 누적 결과를
 * 쓰는 편이 낫다(Task 16 이래 기존 동작, 유지한다).
 *
 * 하지만 완료 이벤트가 없는데 파싱 중 버린(손상된) 이벤트가 하나라도 있었다면
 * 얘기가 다르다 — 연결이 끊기면 응답 "끝부분"이 잘리는 게 가장 흔한 실패
 * 모양이고, 끝부분에 오는 건 보통 완료 이벤트 자신이다. 즉 그 손상된 줄이 바로
 * 완료 이벤트였을 가능성이 가장 크다. 이 경우 폴백(완료 전 이벤트)을 "정상"인
 * 것처럼 조용히 쓰면, itineraries/fareMappings 가 없는 이벤트가 그대로 Fix 4 의
 * `?? []` 를 거쳐 "조건에 맞는 편이 0건" 이라는 — 사실과 다른 — 정상 결과로
 * 둔갑한다. 편도의 유일한 공급원인 네이버가 이렇게 조용히 죽으면 Fix 2 가 없애려던
 * 바로 그 모호함("왕복이 진짜 이겼다" vs "조회를 못 했다")이 다시 생긴다
 * (Task 18 Finding 2 — 2차 리뷰). 그래서 이땐 폴백하지 않고 명확한 한국어
 * 에러를 던진다 — collect()/collectLegs() 가 이미 예외를 실패로 처리하는
 * 경로를 그대로 타게 된다.
 *
 * 이벤트가 하나도 없으면(빈 응답) 그 자체로 조회 실패로 본다 — 기존 동작.
 */
export function pickCompletedEvent(result: SseParseResult): unknown {
  const { events, droppedMalformed } = result;
  if (events.length === 0) {
    throw new Error("네이버 조회 실패: 완료된 응답을 받지 못했다 (이벤트 없음)");
  }
  const completed = events.find(isCompletedEvent);
  if (completed !== undefined) return completed;
  if (droppedMalformed > 0) {
    throw new Error(
      `네이버 조회 실패: 완료된 응답이 손상돼 읽지 못했다 (손상된 이벤트 ${droppedMalformed}건)`,
    );
  }
  return events[events.length - 1];
}

function oneItinerary(from: string, to: string, date: string) {
  return {
    departureLocationCode: from,
    arrivalLocationCode: to,
    departureLocationType: "airport",
    arrivalLocationType: "airport",
    departureDate: date.replace(/-/g, ""),
  };
}

/** 왕복/편도 공통 요청 몸체. 다른 건 tripType 과 itineraries 뿐이다(실측) */
function buildRequestBody(q: SearchQuery, tripType: "RT" | "OW", itineraries: unknown[]) {
  return {
    tripType,
    device: "pc",
    seatClass: "Y",
    adultCount: q.adults,
    childCount: q.children,
    infantCount: 0,
    isNonstop: q.nonstopOnly,
    openReturnDays: 0,
    initialRequest: true,
    itineraries,
    flightFilter: {
      filter: {
        airlines: [],
        departureAirports: [],
        arrivalAirports: [],
        departureTime: [],
        fareTypes: [],
        flightDurationSeconds: [],
        hasCardBenefit: true,
        isIndividual: false,
        isLowCarbonEmission: false,
        isSameAirlines: false,
        isSameDepArrAirport: true,
        isTravelClub: false,
        minFare: {},
        viaCount: [],
        selectedItineraries: [],
      },
      limit: 200,
      skip: 0,
      sort: { adultMinFare: 1 },
    },
  };
}

/** 네이버 호출의 공통부: 요청을 보내고 SSE 를 걷어 완료 이벤트 하나를 돌려준다 */
async function searchNaver(body: unknown, referer: string): Promise<unknown> {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      accept: "text/event-stream",
      "content-type": "application/json",
      "accept-language": "ko-KR",
      referer,
      "user-agent": USER_AGENT,
    },
    body: JSON.stringify(body),
  });

  // 성공 시 201 이다(200 아님) — 실측. 혹시 바뀔 수 있으니 200 도 허용한다
  if (res.status !== 201 && res.status !== 200) {
    throw new Error(`네이버 조회 실패: HTTP ${res.status}`);
  }

  const parsed = parseSseEvents(await res.text());
  return pickCompletedEvent(parsed);
}

export const naverSource: Source = {
  name: "naver",
  async fetchQuotes(q) {
    const itineraries = [
      oneItinerary(q.from, q.to, q.departDate),
      oneItinerary(q.to, q.from, q.returnDate),
    ];
    const chosen = await searchNaver(buildRequestBody(q, "RT", itineraries), buildDeepLink(q));
    return parseNaver(chosen, q);
  },

  /**
   * 편도 한 방향 조회. 요청은 왕복과 같은 엔드포인트·헤더에 tripType: "OW",
   * itineraries 1개만 다르다(실측). referer 도 왕복과 다른 편도 전용 모양이다.
   */
  async fetchLegQuotes(q, direction) {
    const itinerary =
      direction === "out"
        ? oneItinerary(q.from, q.to, q.departDate)
        : oneItinerary(q.to, q.from, q.returnDate);
    const chosen = await searchNaver(
      buildRequestBody(q, "OW", [itinerary]),
      buildOneWayDeepLink(q, direction),
    );
    return parseNaverLegs(chosen, q, direction);
  },
};
