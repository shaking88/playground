import type { BrowserContext, Page, Response } from "playwright";
import { humanPause, withBrowser } from "../browser";
import { EARLIEST_DEPART_MIN, LATEST_ARRIVE_MIN } from "../config";
import { gumToKst, kst, minuteOfDay } from "../time";
import type { Leg, Quote, SearchQuery, Source } from "../types";

/**
 * 트립닷컴은 선택자로 DOM 을 긁지 않는다 (trip-api-findings.md 실측). 대신 Playwright 로
 * 페이지를 열어 페이지 스스로가 보내는 요청의 응답을 가로챈다 — 요청 헤더에 페이지
 * 자바스크립트가 매 요청마다 계산하는 700자짜리 세션 토큰과 핑거프린트 3종
 * (x-ctx-wclient-req, w-payload-source, x-ctx-fvpc)이 붙는데, 이걸 바깥에서 직접
 * fetch 로 흉내 내려면 그들의 봇 차단 로직을 역산해야 하고 스크립트가 바뀌면 바로
 * 깨진다. 응답 가로채기는 페이지가 알아서 인증·핑거프린트를 들고 보낸 요청의 결과만
 * 읽으므로 그럴 일이 없다.
 *
 * 왕복은 2단계다 — 1단계(FlightListSearchSSE) 응답은 "가는 편" 목록이고, 각 항목의
 * 가격은 그 가는 편을 포함한 "최저 왕복가(1인당 평균)"라 우리 조건(양쪽 편 다 시각 통과)을
 * 그것만으로는 판정할 수 없다. 조건에 맞는 가는 편을 사이트에서 직접 클릭해야
 * 2단계(오는 편 목록 + 조합별 실제 가격) 응답이 나온다.
 */

// ── 트립닷컴 응답의 필요한 부분만 적은 타입. 전체 스펙이 아니라 우리가 쓰는 필드만이다 ──

interface TripSectionRaw {
  /** "YYYY-MM-DD HH:MM:SS" 공항 현지시각. 날짜가 같이 있어 다음날 도착도 그대로 읽힌다 */
  departDateTime: string;
  arriveDateTime: string;
  departPoint: { airportCode: string };
  arrivePoint: { airportCode: string };
  flightInfo: { airlineCode: string };
}

interface TripJourneyRaw {
  /** 1 = 가는 편, 2 = 오는 편 */
  journeyNo: number;
  transSectionList: TripSectionRaw[];
}

interface TripPolicyRaw {
  price: { totalPrice: number };
}

interface TripItineraryRaw {
  journeyList: TripJourneyRaw[];
  policies: TripPolicyRaw[];
}

interface TripAirlineRaw {
  code: string;
  name: string;
}

interface TripSearchResponseRaw {
  itineraryList: TripItineraryRaw[];
  airlineList?: TripAirlineRaw[];
}

// ── parseTrip 이 받는, 이미 추출이 끝난 모양. 순수 함수가 다루는 전부다 ──

/** 한 쪽 편(가는 편 또는 오는 편) 하나 분량 */
export interface TripLegRow {
  carrier: string;
  /** "YYYY-MM-DD HH:MM:SS" 공항 현지시각 */
  departDateTime: string;
  arriveDateTime: string;
  stops: number;
}

/** 가는 편(1단계에서 고른 것) + 오는 편(2단계 응답) 조합 하나와 그 총액 */
export interface TripRow {
  outbound: TripLegRow;
  inbound: TripLegRow;
  /** 3인 총액 KRW. 이미 총액이다 — 근거는 pairTripRows 주석 참고 */
  totalPrice: number;
}

function toRaw(json: unknown): TripSearchResponseRaw {
  return json as TripSearchResponseRaw;
}

function airlineMapOf(raw: TripSearchResponseRaw): Record<string, string> {
  const map: Record<string, string> = {};
  for (const a of raw.airlineList ?? []) map[a.code] = a.name;
  return map;
}

/** 여정(구간 1개 이상)을 한 줄짜리 TripLegRow 로 접는다. 경유는 첫 구간 출발~마지막 구간 도착 */
function journeyToLegRow(j: TripJourneyRaw, airlineMap: Record<string, string>): TripLegRow {
  const first = j.transSectionList[0];
  const last = j.transSectionList[j.transSectionList.length - 1];
  const code = first.flightInfo.airlineCode;
  return {
    carrier: airlineMap[code] ?? code,
    departDateTime: first.departDateTime,
    arriveDateTime: last.arriveDateTime,
    stops: j.transSectionList.length - 1,
  };
}

/**
 * 가는 편 하나가 "클릭해볼 가치가 있는지" 판단한다. filter.ts 의 최종 판정 규칙(시각)과
 * 같은 상수·같은 변환 함수를 쓰지만, 이건 필터링이 아니라 2단계로 넘어가기 위한
 * 사이트 조작용 선택이다 — 여기서 추린 가는 편의 오는 편 조합은 거르지 않고 그대로
 * Quote 로 내놓고, 최종 판정은 여전히 filter.ts 가 양쪽 편을 함께 보고 내린다.
 */
function isWithinTimeWindow(leg: TripLegRow): boolean {
  const dep = kst(leg.departDateTime.slice(0, 10), leg.departDateTime.slice(11, 16));
  const arr = gumToKst(leg.arriveDateTime.slice(0, 10), leg.arriveDateTime.slice(11, 16));
  if (minuteOfDay(dep) < EARLIEST_DEPART_MIN) return false;
  if (arr.slice(0, 10) !== dep.slice(0, 10)) return false;
  if (minuteOfDay(arr) > LATEST_ARRIVE_MIN) return false;
  return true;
}

/**
 * 1단계(가는 편 목록) 응답에서 클릭해 2단계로 넘어갈 후보를 추린다.
 * SEL 은 인천·김포를 모두 아우르는 도시 코드라, 공항 코드로 q.from(ICN)이 맞는지
 * 반드시 확인한다 — 이 확인이 없으면 김포발 항공편이 인천발로 섞여 들어간다.
 */
export function pickOutboundCandidates(raw: unknown, q: SearchQuery): TripLegRow[] {
  const data = toRaw(raw);
  const airlineMap = airlineMapOf(data);
  const out: TripLegRow[] = [];
  for (const it of data.itineraryList) {
    const journey = it.journeyList.find((j) => j.journeyNo === 1);
    if (!journey) continue;
    const first = journey.transSectionList[0];
    const last = journey.transSectionList[journey.transSectionList.length - 1];
    if (first.departPoint.airportCode !== q.from) continue;
    if (last.arrivePoint.airportCode !== q.to) continue;
    const leg = journeyToLegRow(journey, airlineMap);
    if (q.nonstopOnly && leg.stops !== 0) continue;
    if (!isWithinTimeWindow(leg)) continue;
    out.push(leg);
  }
  return out;
}

/**
 * 2단계(오는 편 목록) 응답에서 오는 편 조합을 전부 TripRow 로 만든다. 시각·경유
 * 조건은 여기서 거르지 않는다 — filter.ts 가 가는 편·오는 편을 함께 보고 최종
 * 판정한다. 다만 SEL 도시 코드 때문에 섞여 들어올 수 있는 김포 도착편은 애초에
 * 우리 조회 범위(인천↔괌)가 아니므로 제외한다.
 *
 * 가격 확인(Step 1에서 반드시 확인하라고 한 부분): policies[].price.totalPrice 는
 * 이미 "3인 총액"이지 1인당이 아니다. 실측(2027-02-23 KE415 → 2027-02-28 KE416 조합):
 * 화면에는 "801,467원 / 왕복(1인당)"이라고 뜨는데, policies[0].price.totalPrice 는
 * 2,404,400 — 정확히 801,467 × 3(반올림 오차 1원)이다. 즉 화면의 "1인당" 표기는
 * averagePrice 이고 totalPrice 가 바로 우리가 원하는 3인 합계다. policies[].price 안에는
 * adult/child 로 나뉜 금액도 있지만(성인 842,000 / 소아 714,300), adult×2 + child×1 을
 * 직접 더하면 2,398,300으로 totalPrice(2,404,400)와 수천 원 어긋난다 — 사이트가 수수료 등을
 * 인원별로 고르게 나누지 않고 총액 쪽에서 따로 반올림하기 때문이다. 그래서 adult/child를
 * 더하지 않고 totalPrice 를 그대로 쓴다.
 */
export function pairTripRows(outbound: TripLegRow, raw: unknown, q: SearchQuery): TripRow[] {
  const data = toRaw(raw);
  const airlineMap = airlineMapOf(data);
  const rows: TripRow[] = [];
  for (const it of data.itineraryList) {
    const journey = it.journeyList.find((j) => j.journeyNo === 2);
    if (!journey) continue;
    const first = journey.transSectionList[0];
    const last = journey.transSectionList[journey.transSectionList.length - 1];
    if (first.departPoint.airportCode !== q.to) continue;
    if (last.arrivePoint.airportCode !== q.from) continue;
    // policies[0] 고정: 실측 확인 결과 policies 는 늘 길이 1이었다 — 원본 캡처
    // hit-08.json(itineraryList 38건)과 이번 작업에서 직접 캡처한 1·2단계 응답
    // 전부 itinerary 하나당 policies 가 정확히 1개였다(길이별 분포 {"1":38}).
    // 여러 운임이 뜨는 날이 생기면(아직 관측된 적 없음) [0]이 최저가가 아닐 수
    // 있으니, 그런 응답을 다시 캡처하게 되면 최저가를 직접 골라야 한다.
    const totalPrice = it.policies[0]?.price?.totalPrice;
    if (totalPrice === undefined) continue;
    rows.push({ outbound, inbound: journeyToLegRow(journey, airlineMap), totalPrice });
  }
  return rows;
}

function splitLocal(dt: string): { date: string; time: string } {
  return { date: dt.slice(0, 10), time: dt.slice(11, 16) };
}

/** 가는 편: 출발은 인천(이미 KST), 도착은 괌(KST 환산 필요) */
function toOutboundLeg(row: TripLegRow): Leg {
  const dep = splitLocal(row.departDateTime);
  const arr = splitLocal(row.arriveDateTime);
  return {
    carrier: row.carrier,
    departAt: kst(dep.date, dep.time),
    arriveAt: gumToKst(arr.date, arr.time),
    stops: row.stops,
  };
}

/** 오는 편: 출발은 괌(KST 환산 필요), 도착은 인천(이미 KST) */
function toInboundLeg(row: TripLegRow): Leg {
  const dep = splitLocal(row.departDateTime);
  const arr = splitLocal(row.arriveDateTime);
  return {
    carrier: row.carrier,
    departAt: gumToKst(dep.date, dep.time),
    arriveAt: kst(arr.date, arr.time),
    stops: row.stops,
  };
}

/** 트립닷컴은 IATA 공항 코드가 아니라 자체 도시 코드를 쓴다 (SEL = 서울, 인천·김포 모두 포함) */
const TRIP_CITY_CODE: Record<string, string> = { ICN: "sel", GMP: "sel", GUM: "gum" };

function tripCityCode(airportCode: string): string {
  return TRIP_CITY_CODE[airportCode] ?? airportCode.toLowerCase();
}

function searchUrl(q: SearchQuery): string {
  const params = new URLSearchParams({
    dcity: tripCityCode(q.from),
    acity: tripCityCode(q.to),
    ddate: q.departDate,
    rdate: q.returnDate,
    triptype: "rt",
    class: "y",
    lowpricesource: "searchform",
    quantity: String(q.adults),
    childqty: String(q.children),
    locale: "ko-KR",
    curr: "KRW",
  });
  return `https://kr.trip.com/flights/showfarefirst?${params.toString()}`;
}

/**
 * 응답(raw, 캡처한 그대로)을 Quote[] 로 바꾼다. parsePrice·parseStops·nextDay(lib/parse.ts)를
 * 쓰지 않는다 — 트립닷컴 응답은 가격이 이미 숫자(policies[].price.totalPrice)이고 날짜가
 * 포함된 datetime 문자열이라, 화면 문자열을 긁어 파싱해야 하는 네이버·스카이스캐너류 소스와
 * 달리 다시 파싱할 대상이 없다. 거르지 않는다 — 직항·시각 최종 판정은 filter.ts 가 한다.
 */
export function parseTrip(rows: TripRow[], q: SearchQuery): Quote[] {
  const deepLink = searchUrl(q);
  return rows.map((r) => ({
    source: "trip" as const,
    structure: "roundtrip" as const,
    totalPrice: r.totalPrice,
    outbound: toOutboundLeg(r.outbound),
    inbound: toInboundLeg(r.inbound),
    deepLink,
  }));
}

// ── 브라우저 조작. 파싱(위)과는 분리한다 — 테스트는 전부 위 함수들을 픽스처로 돌린다 ──

/** SSE("data: {...}") 모양과 평범한 JSON 모양을 둘 다 받는다 — 1단계는 SSE, 2단계는 평문 JSON 이었다(실측) */
function parseSearchBody(text: string): unknown {
  const dataLines = text.split("\n").filter((l) => l.trim().startsWith("data:"));
  try {
    if (dataLines.length > 0) {
      return JSON.parse(dataLines[dataLines.length - 1].trim().slice(5).trim());
    }
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function hasJourneyNo(json: unknown, journeyNo: number): boolean {
  const data = json as TripSearchResponseRaw;
  return (data.itineraryList ?? []).some((it) => it.journeyList.some((j) => j.journeyNo === journeyNo));
}

/**
 * url 이 맞고 journeyNo 가 원하는 값인 응답이 올 때까지 기다린다. 헤더를 위조해 직접
 * fetch 하지 않고, 페이지가 스스로 보낸 요청의 응답을 가로챈다(trip-api-findings.md).
 */
function waitForSearchResponse(
  page: Page,
  matchesUrl: (url: string) => boolean,
  journeyNo: number,
  timeoutMessage: string,
  timeoutMs = 30_000,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      page.off("response", handler);
      reject(new Error(timeoutMessage));
    }, timeoutMs);

    async function handler(res: Response): Promise<void> {
      if (settled || !matchesUrl(res.url())) return;
      let text: string;
      try {
        text = await res.text();
      } catch {
        return; // 스트리밍 응답 등 본문을 못 읽으면 다음 응답을 기다린다
      }
      const json = parseSearchBody(text);
      if (json === null || !hasJourneyNo(json, journeyNo)) return;
      settled = true;
      clearTimeout(timer);
      page.off("response", handler);
      resolve(json);
    }

    page.on("response", handler);
  });
}

async function captureStep1(page: Page, q: SearchQuery): Promise<unknown> {
  const waitStep1 = waitForSearchResponse(
    page,
    (u) => u.includes("FlightListSearchSSE"),
    1,
    "트립닷컴 1단계(가는 편) 응답을 받지 못했습니다",
  );
  await page.goto(searchUrl(q), { waitUntil: "domcontentloaded", timeout: 60_000 });
  return await waitStep1;
}

/** 가는 편 카드를 찾아 "선택" 버튼을 누른다. 출발·도착 시각이 둘 다 들어간 카드로 특정한다 */
async function clickOutboundCard(page: Page, leg: TripLegRow): Promise<void> {
  const depTime = leg.departDateTime.slice(11, 16);
  const arrTime = leg.arriveDateTime.slice(11, 16);
  const card = page
    .locator(".result-item.J_FlightItem")
    .filter({ hasText: depTime })
    .filter({ hasText: arrTime })
    .first();
  if ((await card.count()) === 0) {
    throw new Error(`트립닷컴 화면에서 가는 편(${depTime}→${arrTime}) 카드를 찾지 못했습니다`);
  }
  await card.scrollIntoViewIfNeeded();
  await card.getByText("선택", { exact: true }).first().click();
}

/** 가는 편 목록으로 되돌아간다. 가는 편 후보가 여러 건일 때만 쓴다(실측상 거의 없음) */
async function goBackToOutboundList(page: Page): Promise<void> {
  const link = page.getByText("항공편 변경", { exact: true }).first();
  if ((await link.count()) === 0) {
    throw new Error("트립닷컴 화면에서 '항공편 변경' 링크를 찾지 못했습니다 (가는 편 재선택 단계)");
  }
  await link.click();
}

async function captureStep2(page: Page, leg: TripLegRow): Promise<unknown> {
  const waitStep2 = waitForSearchResponse(
    page,
    (u) => /FlightListSearch(?:[?#]|$)/.test(u),
    2,
    "트립닷컴 2단계(오는 편) 응답을 받지 못했습니다",
  );
  await clickOutboundCard(page, leg);
  return await waitStep2;
}

async function scrape(ctx: BrowserContext, q: SearchQuery): Promise<Quote[]> {
  const page = await ctx.newPage();
  try {
    const step1 = await captureStep1(page, q);
    const candidates = pickOutboundCandidates(step1, q);
    // 조건에 맞는 가는 편이 하나도 없으면 클릭할 대상이 없다 — 조회 실패가 아니라
    // "오늘은 조건 통과 조합이 없다"는 정상적인 결과다
    if (candidates.length === 0) return [];

    const rows: TripRow[] = [];
    for (let i = 0; i < candidates.length; i += 1) {
      if (i > 0) {
        await humanPause();
        await goBackToOutboundList(page);
      }
      await humanPause();
      const step2 = await captureStep2(page, candidates[i]);
      rows.push(...pairTripRows(candidates[i], step2, q));
    }
    return parseTrip(rows, q);
  } finally {
    await page.close();
  }
}

export const tripSource: Source = {
  name: "trip",
  fetchQuotes: (q) => withBrowser((ctx) => scrape(ctx, q)),
};
