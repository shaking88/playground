import type { BrowserContext, Page, Response } from "playwright";
import { humanPause, withBrowser } from "../browser";
import { gumToKst, kst } from "../time";
import type { Leg, Quote, SearchQuery, Source } from "../types";

/**
 * 스카이스캐너는 두 번 실측 모두 페이지가 PerimeterX 캡차로 리다이렉트됐다
 * (skyscanner-api-findings.md). 하지만 리다이렉트 **전에** 검색 API 가 완전한
 * 응답을 200 으로 돌려줬다 — 캡차는 화면 렌더링만 막았지 데이터 요청까지 막지는
 * 못했다. 그래서 트립닷컴과 같은 방식으로, 페이지가 스스로 보낸 요청의 응답만
 * 가로채 읽는다. 캡차를 풀거나 우회하지 않고, 최종 주소가 캡차여도 실패로 보지
 * 않는다 — 응답을 받았는지만으로 성공을 판단한다.
 *
 * 다섯 소스 중 파싱은 가장 쉽다 — results[] 한 항목에 왕복 양쪽 편이 다 들어 있어
 * 트립닷컴·구글처럼 가는 편을 클릭해 2단계로 넘어갈 필요가 없다.
 */

/** 요금 검색 응답 주소 조각. page.on("response") 로 이 주소가 들어간 응답만 줍는다 */
const SEARCH_API = "/g/radar/api/v2/web-unified-search/";

// ── 스카이스캐너 응답의 필요한 부분만 적은 타입. 전체 스펙이 아니라 우리가 쓰는 필드만이다 ──

interface SkyscannerPlace {
  /** IATA 공항 코드. 괌인지 인천인지 판별해 KST 환산 방향을 고른다 */
  displayCode: string;
}

interface SkyscannerCarrier {
  alternateId: string;
  /** 없을 수 있어 폴백으로 alternateId 를 쓴다 */
  name?: string;
}

export interface SkyscannerLeg {
  origin: SkyscannerPlace;
  destination: SkyscannerPlace;
  /** 공항 현지, 날짜 포함. 예: "2027-02-23T19:45:00" */
  departure: string;
  arrival: string;
  stopCount: number;
  carriers: { marketing: SkyscannerCarrier[] };
}

export interface SkyscannerResult {
  id: string;
  /** 1인당 금액. 총액이 아니다 — 근거는 toQuote 주석 참고 */
  price: { raw: number };
  /** [0] = 가는 편, [1] = 오는 편 */
  legs: SkyscannerLeg[];
}

interface SkyscannerResponse {
  itineraries: {
    context?: { status?: string; totalResults?: number };
    results: SkyscannerResult[];
  };
}

function toRaw(json: unknown): SkyscannerResponse {
  return json as SkyscannerResponse;
}

/** "2027-02-23T19:45:00" → { date: "2027-02-23", time: "19:45" } */
function splitLocal(dt: string): { date: string; time: string } {
  const [date, time] = dt.split("T");
  return { date, time: time.slice(0, 5) };
}

/** 공항 코드로 괌인지 판별해 KST 환산 방향을 고른다. 인천 쪽은 이미 KST, 괌 쪽은 1시간 당긴다 */
function toLocalKst(place: SkyscannerPlace, dt: string): string {
  const { date, time } = splitLocal(dt);
  return place.displayCode === "GUM" ? gumToKst(date, time) : kst(date, time);
}

function toLeg(leg: SkyscannerLeg): Leg {
  const carrier = leg.carriers.marketing[0];
  return {
    carrier: carrier?.name ?? carrier?.alternateId ?? "알 수 없음",
    departAt: toLocalKst(leg.origin, leg.departure),
    arriveAt: toLocalKst(leg.destination, leg.arrival),
    // stopCount 를 그대로 쓴다. timeDeltaInDays(다음날 도착 표시)는 따로 계산하지
    // 않는다 — arrival 에 이미 날짜가 포함돼 있어 중복이다
    stops: leg.stopCount,
  };
}

/**
 * 응답(raw, 캡처한 그대로)을 Quote[] 로 바꾼다. 거르지 않는다 — 직항·시각 최종
 * 판정은 filter.ts 가 한다(경유 1회짜리도 그대로 낸다. preferdirects=true 를 줘도
 * 실측상 경유가 섞여 왔다 — 서버 필터를 믿지 않는다).
 *
 * price.raw 는 1인당이다(실측 두 가지로 확인, findings 참고) — 이 소스는 그래서
 * (adults + children) 을 곱해 3인 총액을 만든다. 형제 소스 google.ts 는 반대로
 * 화면에 이미 3인 총액이 찍혀 있어 곱하지 않는다 — 두 소스를 "일관되게" 만들겠다고
 * 어느 한쪽의 곱셈을 건드리면 틀린다. 각자 실측한 그대로가 맞다.
 */
export function parseSkyscanner(raw: unknown, q: SearchQuery): Quote[] {
  const data = toRaw(raw);
  const deepLink = searchUrl(q);
  const passengers = q.adults + q.children;
  return data.itineraries.results.map((r) => ({
    source: "skyscanner" as const,
    structure: "roundtrip" as const,
    totalPrice: r.price.raw * passengers,
    outbound: toLeg(r.legs[0]),
    inbound: toLeg(r.legs[1]),
    deepLink,
  }));
}

// ── 브라우저 조작. 파싱(위)과는 분리한다 — 테스트는 전부 parseSkyscanner 를 픽스처로 돌린다 ──

/** 조회 주소. 날짜는 YYMMDD, 공항은 소문자 */
function searchUrl(q: SearchQuery): string {
  const d = (s: string) => s.slice(2).replace(/-/g, "");
  return (
    `https://www.skyscanner.co.kr/transport/flights/` +
    `${q.from.toLowerCase()}/${q.to.toLowerCase()}/${d(q.departDate)}/${d(q.returnDate)}/` +
    `?adults=${q.adults}&children=${q.children}&preferdirects=${q.nonstopOnly}&cabinclass=economy`
  );
}

function resultCount(json: unknown): number {
  const data = toRaw(json);
  return data.itineraries?.results?.length ?? 0;
}

/**
 * page.on("response") 로 SEARCH_API 응답을 전부 모은다. 스카이스캐너는 폴링하므로
 * (context.status: "incomplete") 같은 주소로 여러 번 응답이 온다 — 그중 results 가
 * 가장 많은 것을 쓴다. 최종 화면이 캡차로 리다이렉트돼도 상관하지 않는다, 우리가
 * 보는 건 네트워크 응답뿐이다.
 */
async function collectResponses(page: Page, timeoutMs: number): Promise<unknown[]> {
  const collected: unknown[] = [];

  async function handler(res: Response): Promise<void> {
    if (!res.url().includes(SEARCH_API)) return;
    try {
      const json = await res.json();
      collected.push(json);
    } catch {
      // 캡차 리다이렉트로 인해 본문이 JSON 이 아닌 응답이 섞여 올 수 있다 — 무시하고 계속 모은다
    }
  }

  page.on("response", handler);
  await new Promise((r) => setTimeout(r, timeoutMs));
  page.off("response", handler);
  return collected;
}

/**
 * 모은 응답 중 results 가 가장 많은 것을 고른다. 하나도 못 모았으면(캡차가 API
 * 응답까지 막은 경우) 실패로 본다 — 한국어 에러를 던진다.
 */
function pickBestResponse(responses: unknown[]): unknown {
  if (responses.length === 0) {
    throw new Error("스카이스캐너 조회 실패: 검색 응답을 하나도 받지 못했습니다");
  }
  return responses.reduce((best, cur) => (resultCount(cur) > resultCount(best) ? cur : best));
}

async function scrape(ctx: BrowserContext, q: SearchQuery): Promise<Quote[]> {
  const page = await ctx.newPage();
  try {
    // 응답 수집을 먼저 걸어 둔다 — 페이지 이동(goto) 직후부터 바로 응답이 올 수 있다
    const waitResponses = collectResponses(page, 40_000);
    await humanPause();
    // 캡차로 리다이렉트될 수 있어 goto 자체가 타임아웃·내비게이션 에러를 던질 수
    // 있다. 그래도 그 전에 보낸 요청의 응답은 이미 collectResponses 가 받는다
    try {
      await page.goto(searchUrl(q), { waitUntil: "domcontentloaded", timeout: 60_000 });
    } catch {
      // 캡차 리다이렉트로 인한 내비게이션 실패는 무시한다 — 응답을 받았는지만 본다
    }
    const responses = await waitResponses;
    const chosen = pickBestResponse(responses);
    return parseSkyscanner(chosen, q);
  } finally {
    await page.close();
  }
}

export const skyscannerSource: Source = {
  name: "skyscanner",
  fetchQuotes: (q) => withBrowser((ctx) => scrape(ctx, q)),
};
