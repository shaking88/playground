import { gumToKst, kst } from "../time";
import type { Leg, Quote, SearchQuery, Source } from "../types";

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
  /** "가는편itineraryId-오는편itineraryId". 구간 구분자는 "+" 라서 "-" 분리가 안전하다 */
  itineraryIds: string;
  fares: NaverFare[];
}

interface NaverResponse {
  status?: {
    isCompleted?: boolean;
    /** 코드 → 표시 이름. 여기 없는 코드는 코드 그대로 쓴다 */
    airlinesCodeMap?: Record<string, string>;
  };
  itineraries: NaverItinerary[];
  fareMappings: NaverFareMapping[];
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
 * 응답(SSE 에서 골라낸 이벤트 하나)을 Quote[] 로 바꾼다. 거르지 않는다 —
 * 직항·시각 판정은 filter.ts 가 한다. 괌 쪽 시각만 여기서 KST 로 환산한다.
 * 어느 공항 시각인지 아는 건 여기뿐이기 때문이다.
 */
export function parseNaver(raw: unknown, q: SearchQuery): Quote[] {
  const data = raw as NaverResponse;
  const airlineMap = data.status?.airlinesCodeMap ?? {};
  const itineraryById = new Map(data.itineraries.map((it) => [it.itineraryId, it] as const));
  const deepLink = buildDeepLink(q);

  const quotes: Quote[] = [];
  for (const mapping of data.fareMappings) {
    const [outId, inId] = mapping.itineraryIds.split("-");
    const outItinerary = itineraryById.get(outId);
    const inItinerary = itineraryById.get(inId);
    if (!outItinerary || !inItinerary) continue;

    const totalPrice = cheapestTotal(mapping.fares, q);
    if (totalPrice === null) continue;

    quotes.push({
      source: "naver",
      structure: "roundtrip",
      totalPrice,
      outbound: toLeg(outItinerary, q, airlineMap),
      inbound: toLeg(inItinerary, q, airlineMap),
      deepLink,
    });
  }
  return quotes;
}

// ── SSE 처리. 파싱(parseNaver)과는 분리해서 각각 따로 이해할 수 있게 한다 ──

/**
 * 본문을 줄 단위로 쪼개 "data:" 로 시작하는 줄만 JSON 으로 파싱한다.
 * 파트너 20곳이 응답하는 대로 누적 이벤트가 쌓이기 때문에 줄이 여러 개일 수 있다(실측).
 */
function parseSseEvents(body: string): unknown[] {
  return body
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("data:"))
    .map((line) => JSON.parse(line.slice("data:".length).trim()));
}

function isCompletedEvent(event: unknown): boolean {
  if (typeof event !== "object" || event === null) return false;
  const status = (event as { status?: { isCompleted?: boolean } }).status;
  return status?.isCompleted === true;
}

/**
 * status.isCompleted === true 인 이벤트를 고른다. 없으면 마지막 것 —
 * 스트림이 중간에 끊겨도 조용히 빈 결과로 끝나는 것보다는 마지막 누적 결과를 쓰는 편이 낫다.
 * 이벤트가 하나도 없으면(빈 응답) 조회 실패로 본다.
 */
function pickCompletedEvent(events: unknown[]): unknown {
  if (events.length === 0) {
    throw new Error("네이버 조회 실패: 완료된 응답을 받지 못했다 (이벤트 없음)");
  }
  return events.find(isCompletedEvent) ?? events[events.length - 1];
}

function buildRequestBody(q: SearchQuery) {
  return {
    tripType: "RT",
    device: "pc",
    seatClass: "Y",
    adultCount: q.adults,
    childCount: q.children,
    infantCount: 0,
    isNonstop: q.nonstopOnly,
    openReturnDays: 0,
    initialRequest: true,
    itineraries: [
      {
        departureLocationCode: q.from,
        arrivalLocationCode: q.to,
        departureLocationType: "airport",
        arrivalLocationType: "airport",
        departureDate: q.departDate.replace(/-/g, ""),
      },
      {
        departureLocationCode: q.to,
        arrivalLocationCode: q.from,
        departureLocationType: "airport",
        arrivalLocationType: "airport",
        departureDate: q.returnDate.replace(/-/g, ""),
      },
    ],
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

export const naverSource: Source = {
  name: "naver",
  async fetchQuotes(q) {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        accept: "text/event-stream",
        "content-type": "application/json",
        "accept-language": "ko-KR",
        referer: buildDeepLink(q),
        "user-agent": USER_AGENT,
      },
      body: JSON.stringify(buildRequestBody(q)),
    });

    // 성공 시 201 이다(200 아님) — 실측. 혹시 바뀔 수 있으니 200 도 허용한다
    if (res.status !== 201 && res.status !== 200) {
      throw new Error(`네이버 조회 실패: HTTP ${res.status}`);
    }

    const events = parseSseEvents(await res.text());
    const chosen = pickCompletedEvent(events);
    return parseNaver(chosen, q);
  },
};
