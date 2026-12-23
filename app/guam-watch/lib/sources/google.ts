import type { BrowserContext, Page } from "playwright";
import { humanPause, withBrowser } from "../browser";
import { EARLIEST_DEPART_MIN, LATEST_ARRIVE_MIN } from "../config";
import { nextDay, parsePrice, parseStops } from "../parse";
import { gumToKst, kst, minuteOfDay } from "../time";
import type { Leg, Quote, SearchQuery, Source } from "../types";

/**
 * 구글 항공편은 다섯 소스 중 유일하게 JSON API 가 없다 — 요금이 화면(DOM)에 그려진다
 * (실측: google-findings.md). 그래서 화면에서 카드 텍스트를 긁어 파싱해야 한다.
 *
 * 조회 주소는 tfs 프로토버프가 아니라 자연어 `q=` 파라미터를 쓴다 — 실측 결과 조건이
 * 그대로 정확히 반영됐고(google-findings.md), 날짜·인원이 바뀌어도 문자열만 바뀌므로
 * tfs 를 화면에서 따다 박는 것보다 훨씬 질기다.
 *
 * 다만 이번 구현 중 실측해보니 `q=` 문자열에 "nonstop" 단어를 넣으면(네이버·findings
 * 문서 작성 시점엔 됐었다) 구글이 간헐적으로 "죄송합니다. 오류가 발생했습니다" 에러
 * 화면을 반환했다(재현됨, 같은 질의를 "nonstop" 만 빼면 바로 결과가 나왔다). 그래서
 * 날짜·공항·인원만 자연어로 묻고 직항 여부는 트립닷컴(trip.ts)과 똑같이 받아온 결과를
 * 코드에서 걸러 "클릭할 가는 편"을 고르는 방식으로 처리한다 — 어차피 최종 직항·시각
 * 판정은 filter.ts 가 하므로 결과 집합 자체는 거르지 않는다.
 *
 * 왕복은 2단계다(findings) — 출발 항공편 목록이 먼저 뜨고, 가는 편을 고르면 오는 편
 * 목록이 뜬다. 목록의 가격은 "그 가는 편을 포함한 최저 왕복가"라 우리 조건(양쪽 편
 * 다 시각 통과)을 그것만으로는 판정할 수 없다 — 조건에 맞는 가는 편을 직접 클릭해야
 * 오는 편별 실제 조합 가격을 알 수 있다. trip.ts 와 같은 구조다.
 */

/** 카드 하나에서 뽑아낸 원본 줄들. 순서·형식은 실측 그대로다 (예: tests/guam-watch/fixtures/google.json) */
export type GoogleRow = string[];

/** 가는 편 후보 하나 — 클릭해서 2단계로 넘어갈 가치가 있는지 이미 판단이 끝난 상태 */
export interface OutboundCandidate {
  leg: Leg;
  /** 화면에서 이 카드를 다시 찾기 위한 원본 출발 시각 문자열 (예: "오전 9:50") */
  departTimeText: string;
  /**
   * 원본 도착 시각 문자열 (예: "오후 3:05"). 출발 시각만으로는 카드를 특정하지
   * 못한다 — 같은 분에 출발하는 다른 항공사·경유 조합이 있을 수 있다(코드셰어 등).
   * 그래서 클릭할 때 출발·도착 시각을 함께 본다(trip.ts 의 clickOutboundCard 와 같은 방식).
   */
  arriveTimeText: string;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

// "오전 9:50", "오후 3:05", "오전 1:00+1" 모양. +N 은 출발일 기준 며칠 뒤 도착인지다.
// N 은 한 자리로 제한한다 — 구글이 간혹 이 뒤에 "2월 24일" 같은 접근성 문구를 줄바꿈
// 없이 그대로 이어붙일 때(실측 재현됨) \d+ 로 하면 "+1" 의 1과 "2월"의 2가 붙어
// "+12"로 잘못 읽힌다. 실제 경유도 "+2"까지만 봤으므로 한 자리로도 충분하다.
const TIME_CORE = "(오전|오후)\\s*(\\d{1,2}):(\\d{2})(?:\\+(\\d))?";
const TIME_RE = new RegExp(`^${TIME_CORE}$`);
/** 카드 블록 안에서 시각 표기를 찾을 때 쓴다(전역 탐색용, 줄 단위로 앵커하지 않는다) */
const TIME_RE_SCAN = new RegExp(TIME_CORE, "g");

interface KoreanTime {
  /** "HH:MM" 24시간제 */
  hhmm: string;
  /** 기준일(그 구간이 속한 날짜)로부터 며칠 뒤인지. 보통 0 */
  dayOffset: number;
}

/**
 * "오전/오후 h:mm(+N)?" 을 24시간제로 바꾼다.
 * 경계는 "오전 12:xx" → "00:xx", "오후 12:xx" → "12:xx" 다 — 흔히 틀리는 지점이라
 * 12 를 나머지 연산으로 0 으로 접은 뒤 오후일 때만 12 를 더한다.
 */
export function parseKoreanTime(raw: string): KoreanTime {
  const m = TIME_RE.exec(raw.trim());
  if (!m) {
    throw new Error(`구글 시각 표기를 해석하지 못했습니다: "${raw}"`);
  }
  const period = m[1];
  const h = Number(m[2]);
  const mm = Number(m[3]);
  const dayOffset = m[4] ? Number(m[4]) : 0;
  let hh = h % 12; // 12 → 0 (오전 12시/오후 12시 둘 다 여기서 접힌다)
  if (period === "오후") hh += 12; // 오후 12시는 그대로 12시, 오전 12시는 0시 유지
  return { hhmm: `${pad(hh)}:${pad(mm)}`, dayOffset };
}

/** 날짜에 일수를 n 번 더한다 (nextDay 를 반복 적용 — "+2" 같은 경유편 대비) */
function applyOffset(date: string, n: number): string {
  let d = date;
  for (let i = 0; i < n; i += 1) d = nextDay(d);
  return d;
}

interface ParsedCard {
  departTimeText: string;
  arriveTimeText: string;
  depart: KoreanTime;
  arrive: KoreanTime;
  carrier: string;
  stops: number;
  /** 3인 총액 KRW. 곱하지 않는다 — 근거는 parseGoogle 주석 참고 */
  totalPrice: number;
}

/**
 * 카드 한 장(GoogleRow)을 구조화한다. 줄 단위 위치가 아니라 내용(시각 모양·"–"
 * 구분선·직항/경유 문구·₩ 로 시작하는 금액)으로 찾는다.
 *
 * 줄 수에 기대지 않는 이유: (1) 경유편은 "5시간 25분 MNL" 같은 경유지 줄이 끼어들어
 * 카드마다 줄 수가 다르고, (2) 실측 중 확인한 더 중요한 사실인데, 구글이 화면
 * 접근성용 상세 문구(예: "2월 23일 (화), 오후 7:45")를 시각·공항 코드 바로 뒤에
 * 줄바꿈 없이 그대로 이어 붙여 내려줄 때가 있다(세션에 따라 다름, 실측 재현됨) —
 * 그러면 한 "줄"처럼 보이던 것이 시각·공항명이 중복된 긴 문자열 하나가 된다.
 * 그래서 전체 텍스트를 한 덩어리로 보고, "–" 구분선 앞/뒤에서 각각 "첫 번째" 시각
 * 표기를 가는 편/오는 편 시각으로 쓴다 — 중복이 있어도 항상 압축형이 먼저 나온다.
 * 항공사명은 오는 편 쪽 마지막(중복 포함) 시각 표기 바로 다음부터, 소요시간
 * ("N시간 M분") 표기 전까지다.
 */
function parseCard(row: GoogleRow): ParsedCard {
  const blob = row.join("\n");
  const dashIdx = blob.indexOf("–");
  if (dashIdx === -1) {
    throw new Error(`구글 카드에서 출발·도착 시각 구분선("–")을 찾지 못했습니다: ${JSON.stringify(row)}`);
  }
  const before = blob.slice(0, dashIdx);
  const after = blob.slice(dashIdx + 1);

  const beforeMatches = Array.from(before.matchAll(TIME_RE_SCAN));
  const afterMatches = Array.from(after.matchAll(TIME_RE_SCAN));
  if (beforeMatches.length === 0 || afterMatches.length === 0) {
    throw new Error(`구글 카드에서 출발·도착 시각을 찾지 못했습니다: ${JSON.stringify(row)}`);
  }
  const departTimeText = beforeMatches[0][0];
  const arriveTimeText = afterMatches[0][0];
  // 중복 표기가 있다면 그 마지막 것 바로 다음부터가 항공사명 시작이다. 중복이
  // 없으면(일반적인 경우) 마지막 = 첫 번째라 그냥 그 뒤부터가 된다
  const lastArriveMatch = afterMatches[afterMatches.length - 1];
  const rest = after.slice((lastArriveMatch.index ?? 0) + lastArriveMatch[0].length);

  const durationMatch = /\d+시간\s*\d+분/.exec(rest);
  const carrier = (durationMatch ? rest.slice(0, durationMatch.index) : rest).replace(/\n/g, "").trim();

  const stopsMatch = /직항|경유\s*\d+회/.exec(rest);
  const priceMatch = /₩[\d,]+/.exec(rest);
  if (!priceMatch) {
    throw new Error(`구글 카드에서 가격을 찾지 못했습니다: ${JSON.stringify(row)}`);
  }

  return {
    departTimeText,
    arriveTimeText,
    depart: parseKoreanTime(departTimeText),
    arrive: parseKoreanTime(arriveTimeText),
    carrier,
    stops: parseStops(stopsMatch ? stopsMatch[0] : ""), // 못 찾으면 parseStops 가 안전하게 경유(1)로 본다
    totalPrice: parsePrice(priceMatch[0]),
  };
}

/** 가는 편: 출발 인천(이미 KST, q.departDate), 도착 괌(KST 환산, +N일 반영) */
function toOutboundLeg(card: ParsedCard, q: SearchQuery): Leg {
  const arriveDate = applyOffset(q.departDate, card.arrive.dayOffset);
  return {
    carrier: card.carrier,
    departAt: kst(q.departDate, card.depart.hhmm),
    arriveAt: gumToKst(arriveDate, card.arrive.hhmm),
    stops: card.stops,
  };
}

/** 오는 편: 출발 괌(KST 환산, q.returnDate), 도착 인천(이미 KST, +N일 반영) */
function toInboundLeg(card: ParsedCard, q: SearchQuery): Leg {
  const arriveDate = applyOffset(q.returnDate, card.arrive.dayOffset);
  return {
    carrier: card.carrier,
    departAt: gumToKst(q.returnDate, card.depart.hhmm),
    arriveAt: kst(arriveDate, card.arrive.hhmm),
    stops: card.stops,
  };
}

/**
 * 가는 편 하나가 "클릭해볼 가치가 있는지" 판단한다. trip.ts 의 isWithinTimeWindow 와
 * 같은 역할 — 필터링이 아니라 2단계로 넘어가기 위한 사이트 조작용 선택이다. 여기서
 * 추린 가는 편의 오는 편 조합은 거르지 않고 그대로 Quote 로 내놓고, 최종 판정은
 * 여전히 filter.ts 가 양쪽 편을 함께 보고 내린다.
 */
function isWithinTimeWindow(leg: Leg): boolean {
  if (minuteOfDay(leg.departAt) < EARLIEST_DEPART_MIN) return false;
  if (leg.arriveAt.slice(0, 10) !== leg.departAt.slice(0, 10)) return false;
  if (minuteOfDay(leg.arriveAt) > LATEST_ARRIVE_MIN) return false;
  return true;
}

/**
 * 1단계(출발 항공편) 카드 중 클릭해 2단계로 넘어갈 후보를 추린다.
 * q.nonstopOnly 는 사이트에 요청하지 않는다(위 파일 설명 주석 참고) — 받아온 전체
 * 목록에서 코드로 직항·시간대만 거른다.
 */
export function pickOutboundCandidates(rows: GoogleRow[], q: SearchQuery): OutboundCandidate[] {
  const out: OutboundCandidate[] = [];
  for (const row of rows) {
    const card = parseCard(row);
    const leg = toOutboundLeg(card, q);
    if (q.nonstopOnly && leg.stops !== 0) continue;
    if (!isWithinTimeWindow(leg)) continue;
    out.push({ leg, departTimeText: card.departTimeText, arriveTimeText: card.arriveTimeText });
  }
  return out;
}

/**
 * 2단계(오는 편) 카드들을 이미 고른 가는 편(outbound)과 묶어 Quote[] 로 만든다.
 * 거르지 않는다 — 직항·시각 최종 판정은 filter.ts 몫이다.
 *
 * 가격에 인원수(3명)를 곱하지 않는다 — 화면에 "가격에는 승객 3명의 필수 세금과
 * 수수료가 포함됩니다"라고 명시돼 있다(실측, .superpowers/sdd/2026-12-23-guam-flight-watch/
 * capture/google/q-param.txt). 네이버·트립닷컴은 1인당 표시라 ×3 이 필요하지만 구글은
 * 이미 3인 총액이라 여기서 곱하면 3배로 어긋난다. 나중에 "다른 소스랑 맞추겠다"며
 * 곱하는 식으로 고치지 말 것.
 */
export function parseGoogle(outbound: Leg, rows: GoogleRow[], q: SearchQuery): Quote[] {
  const deepLink = searchUrl(q);
  return rows.map((row) => {
    const card = parseCard(row);
    return {
      source: "google" as const,
      structure: "roundtrip" as const,
      totalPrice: card.totalPrice,
      outbound,
      inbound: toInboundLeg(card, q),
      deepLink,
    };
  });
}

// ── 브라우저 조작. 파싱(위)과는 분리한다 — 테스트는 전부 위 함수들을 픽스처로 돌린다 ──

/**
 * 조회 주소. QUERY 에서 그대로 조립한다 — 날짜·인원을 여기 다시 적지 않는다.
 * nonstop 은 넣지 않는다 (파일 상단 설명 주석 참고).
 */
function naturalLanguageQuery(q: SearchQuery): string {
  const adultsWord = q.adults === 1 ? "adult" : "adults";
  const childrenWord = q.children === 1 ? "child" : "children";
  return (
    `Flights to ${q.to} from ${q.from} on ${q.departDate} through ${q.returnDate} ` +
    `${q.adults} ${adultsWord} ${q.children} ${childrenWord}`
  );
}

function searchUrl(q: SearchQuery): string {
  const query = naturalLanguageQuery(q);
  return `https://www.google.com/travel/flights?hl=ko&gl=kr&curr=KRW&q=${encodeURIComponent(query)}`;
}

/**
 * 결과 화면이 "죄송합니다. 오류가 발생했습니다" 에러 상태인지 확인한다. 캡차나
 * 인터스티셜이 아니라 구글 쪽의 일반적인 조회 실패 화면이다 — 실측 중 간헐적으로
 * 재현됐다. 풀거나 우회하지 않고 바로 실패로 처리한다.
 */
async function assertNoSiteError(page: Page): Promise<void> {
  const text = await page.evaluate(() => document.body.innerText);
  if (text.includes("오류가 발생했습니다")) {
    throw new Error("구글 항공편 조회 실패: 사이트가 오류 응답을 반환했습니다");
  }
}

/**
 * 결과 카드를 읽는다. 클래스명이 난독화돼 있어(실측) role 기반으로 먼저 찾는다 —
 * findings 문서 실측 당시엔 role="list" 안의 role="listitem" 들이 카드였다. 다만 이번
 * 구현 중 재실측해보니(동일 조회) role="listitem" 이 전혀 안 잡히는 세션도 있었다 —
 * 구글이 계정/세션/실험군에 따라 다른 마크업을 내려주는 것으로 보인다. 그래서
 * role 기반이 0건이면 텍스트 패턴(시각 2개 + 가격)으로 카드 영역을 직접 찾는
 * readRowsByTextPattern 으로 다시 시도한다 — 이쪽은 role 이나 클래스명에 전혀
 * 기대지 않아 더 질기다.
 */
async function readRows(page: Page): Promise<GoogleRow[]> {
  const byRole = await readRowsByRole(page);
  if (byRole.length > 0) return byRole;
  return await readRowsByTextPattern(page);
}

async function readRowsByRole(page: Page): Promise<GoogleRow[]> {
  const cards = await page.locator('[role="list"] [role="listitem"]').all();
  const rows: GoogleRow[] = [];
  for (const card of cards) {
    const text = await card.innerText();
    const lines = text
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length > 0) rows.push(lines);
  }
  return rows;
}

/**
 * role/클래스명에 기대지 않는 대안. 가격("₩..." 텍스트)을 가진 요소에서 출발해
 * 조상으로 거슬러 올라가며, 자기 텍스트 안에 시각(오전/오후 h:mm) 표기가 2개 이상
 * 보이는 첫 조상을 "카드 하나"로 본다 — 시각 2개(출발·도착) + 가격이 한 카드 안에
 * 함께 있다는 사실(실측, google-findings.md)만 이용하므로 구글이 class 든 role 이든
 * 마크업을 바꿔도 깨지지 않는다.
 */
async function readRowsByTextPattern(page: Page): Promise<GoogleRow[]> {
  const lines = await page.evaluate(() => {
    const PRICE_RE = /^₩[\d,]+$/;
    const TIME_RE = /(오전|오후)\s*\d{1,2}:\d{2}(\+\d+)?/g;

    const priceNodes = Array.from(document.querySelectorAll("body *")).filter((el) =>
      PRICE_RE.test((el.textContent ?? "").trim()),
    ) as HTMLElement[];

    const cardRoots = new Set<HTMLElement>();
    for (const leaf of priceNodes) {
      let cur: HTMLElement | null = leaf;
      for (let depth = 0; depth < 15 && cur; depth += 1) {
        const text = cur.innerText ?? cur.textContent ?? "";
        const matches = text.match(TIME_RE) ?? [];
        if (matches.length >= 2) {
          cardRoots.add(cur);
          break;
        }
        cur = cur.parentElement;
      }
    }
    return Array.from(cardRoots).map((el) => el.innerText ?? el.textContent ?? "");
  });

  return lines
    .map((text) =>
      text
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length > 0),
    )
    .filter((row) => row.length > 0);
}

async function captureOutboundRows(page: Page, q: SearchQuery): Promise<GoogleRow[]> {
  await page.goto(searchUrl(q), { waitUntil: "domcontentloaded", timeout: 60_000 });
  // 자연어 질의 결과가 그려지는 데 시간이 걸린다(실측, 7~9초)
  await page.waitForTimeout(9_000);
  await assertNoSiteError(page);
  const rows = await readRows(page);
  if (rows.length === 0) {
    throw new Error("구글 항공편 결과를 하나도 읽지 못했습니다 (출발 항공편 목록)");
  }
  return rows;
}

/**
 * 가는 편 카드를 찾아 클릭한다. Playwright 의 getByText(exact: true) 를 쓰지 않는다 —
 * 실측 중 확인했듯 접근성 중복 문구 때문에 카드의 "자기 텍스트"가 압축 시각 하나로
 * 정확히 떨어지지 않는 세션이 있어(readRowsByTextPattern 주석 참고) exact 매칭이
 * 카드를 못 찾고 실패했다. 대신 readRowsByTextPattern 과 같은 방식(가격→조상 탐색)
 * 으로 카드 루트를 찾고, DOM 에서 직접 클릭한다 — role·exact 텍스트 어느 쪽에도
 * 기대지 않는다.
 *
 * 출발 시각만으로 카드를 고르지 않는다 — 같은 분에 출발하는 다른 항공사·경유
 * 조합이 있을 수 있어(코드셰어 등) 출발 시각 하나만 보면 엉뚱한 카드를 조용히
 * 클릭하고, 그 카드의 가는 편 정보와 뒤이어 읽은 오는 편 결과를 잘못 묶어버릴 수
 * 있다 — 숫자는 그럴듯해 보이는데 실제로는 틀린, 가장 무서운 실패 모드다.
 * trip.ts 의 clickOutboundCard 처럼 출발·도착 시각을 함께 봐서 카드를 특정한다.
 * 그래도 둘 다 같은 카드가 여럿이면(진짜 동시간대 중복) 추측하지 않고 바로
 * 실패시킨다 — 애매하면 멈춘다.
 */
async function clickOutboundCard(page: Page, departTimeText: string, arriveTimeText: string): Promise<void> {
  const result = await page.evaluate(
    ({ depart, arrive }) => {
      const PRICE_RE = /^₩[\d,]+$/;
      const TIME_RE = /(오전|오후)\s*\d{1,2}:\d{2}(\+\d)?/g;

      const priceNodes = Array.from(document.querySelectorAll("body *")).filter((el) =>
        PRICE_RE.test((el.textContent ?? "").trim()),
      ) as HTMLElement[];

      const seen = new Set<HTMLElement>();
      const matches: HTMLElement[] = [];
      for (const leaf of priceNodes) {
        let cur: HTMLElement | null = leaf;
        for (let depth = 0; depth < 15 && cur; depth += 1) {
          const text = cur.innerText ?? cur.textContent ?? "";
          const timeMatches = text.match(TIME_RE) ?? [];
          if (timeMatches.length >= 2) {
            if (!seen.has(cur)) {
              seen.add(cur);
              const dashIdx = text.indexOf("–");
              const before = dashIdx === -1 ? text : text.slice(0, dashIdx);
              const after = dashIdx === -1 ? "" : text.slice(dashIdx + 1);
              const firstDepart = (before.match(TIME_RE) ?? [])[0];
              const firstArrive = (after.match(TIME_RE) ?? [])[0];
              if (firstDepart === depart && firstArrive === arrive) {
                matches.push(cur);
              }
            }
            break;
          }
          cur = cur.parentElement;
        }
      }

      if (matches.length === 1) {
        matches[0].scrollIntoView({ block: "center" });
        matches[0].click();
        return "clicked";
      }
      if (matches.length === 0) return "not-found";
      return "ambiguous";
    },
    { depart: departTimeText, arrive: arriveTimeText },
  );

  if (result === "not-found") {
    throw new Error(`구글 화면에서 가는 편(${departTimeText} – ${arriveTimeText}) 카드를 찾지 못했습니다`);
  }
  if (result === "ambiguous") {
    throw new Error(
      `구글 화면에서 가는 편(${departTimeText} – ${arriveTimeText}) 카드가 여러 개 잡혀 특정할 수 없습니다`,
    );
  }
}

async function captureInboundRows(page: Page): Promise<GoogleRow[]> {
  await page.waitForTimeout(6_000);
  await assertNoSiteError(page);
  const rows = await readRows(page);
  if (rows.length === 0) {
    throw new Error("구글 항공편 결과를 하나도 읽지 못했습니다 (오는 편 목록)");
  }
  return rows;
}

/** 가는 편 목록으로 되돌아간다. 가는 편 후보가 여러 건일 때만 쓴다 */
async function goBackToOutboundList(page: Page): Promise<void> {
  await page.goBack({ waitUntil: "domcontentloaded", timeout: 30_000 });
}

async function scrape(ctx: BrowserContext, q: SearchQuery): Promise<Quote[]> {
  const page = await ctx.newPage();
  try {
    const outboundRows = await captureOutboundRows(page, q);
    const candidates = pickOutboundCandidates(outboundRows, q);
    // 조건에 맞는 가는 편이 하나도 없으면 클릭할 대상이 없다 — 조회 실패가 아니라
    // "오늘은 조건 통과 조합이 없다"는 정상적인 결과다
    if (candidates.length === 0) return [];

    const quotes: Quote[] = [];
    for (let i = 0; i < candidates.length; i += 1) {
      if (i > 0) {
        await humanPause();
        await goBackToOutboundList(page);
        await page.waitForTimeout(9_000);
      }
      await humanPause();
      await clickOutboundCard(page, candidates[i].departTimeText, candidates[i].arriveTimeText);
      const inboundRows = await captureInboundRows(page);
      quotes.push(...parseGoogle(candidates[i].leg, inboundRows, q));
    }
    return quotes;
  } finally {
    await page.close();
  }
}

export const googleSource: Source = {
  name: "google",
  fetchQuotes: (q) => withBrowser((ctx) => scrape(ctx, q)),
};
