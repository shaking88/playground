import type { BrowserContext, Page } from "playwright";
import { withBrowser } from "../browser";
import { EARLIEST_DEPART_MIN, LATEST_ARRIVE_MIN } from "../config";
import { nextDay, parsePrice, parseStops } from "../parse";
import { gumToKst, kst, minuteOfDay } from "../time";
import type { Leg, ReferencePrice, ReferenceSource, SearchQuery } from "../types";

/**
 * 구글 항공편은 다섯 소스 중 유일하게 JSON API 가 없다 — 요금이 화면(DOM)에 그려진다
 * (실측: google-findings.md). 그래서 화면에서 카드 텍스트를 긁어 파싱해야 한다.
 *
 * ── 구글만 "참고가" 인 이유 (2026-12-29 실측, probe-google7~10) ──
 * 구글은 이 자동화 크롬에서 가는 편 목록 첫 화면까지만 열어준다. 확인한 경계는 이렇다.
 *   · 성인 1명 조회       → 결과 나옴
 *   · 인원 2명 이상       → "죄송합니다. 오류가 발생했습니다" (주소로 묻든 화면
 *                          드롭다운으로 올리든 같다. 노선·날짜를 바꿔도 같다)
 *   · 가는 편 클릭(2단계) → 1인이어도 오류. 새로고침해도, 다른 카드를 눌러도 같다
 *
 * 2단계가 막혔으니 "가는 편 A + 오는 편 B" 조합 가격을 받을 수 없다. 1단계 카드의
 * 가격은 "그 가는 편을 포함한 최저 왕복가"일 뿐이라, 그 최저가를 만든 오는 편이
 * 우리 시각 조건(07:00~22:00 도착)을 지키는지 알 수 없다. 조건을 검증하지 못한 값을
 * 최저가 판정에 넣으면 실제로는 살 수 없는 가격으로 메일이 나간다 — 이 프로젝트가
 * 가장 피해야 할 실패다. 그래서 구글은 Quote 를 내놓지 않고 ReferencePrice 만
 * 내놓으며, 그 값은 화면에만 "조건 미검증 참고가"로 표시된다.
 *
 * 인원이 1명으로 고정되므로 가격도 1인 총액이다. 3인 총액을 만들려면 인원수를
 * 곱해야 한다 — 네이버·트립닷컴·스카이스캐너와 같은 처리다. (예전 이 파일에는
 * "구글은 3인 총액이라 곱하지 말 것"이라는 주석이 있었는데, 그건 3인 조회가
 * 되던 시절 이야기다. 지금은 3인 조회 자체가 막혀 있다.)
 */

/** 카드 하나에서 뽑아낸 원본 줄들. 순서·형식은 실측 그대로다 (예: tests/guam-watch/fixtures/google-1pax-outbound.json) */
export type GoogleRow = string[];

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
  /** 카드에 적힌 금액 그대로. 1인 총액이다 (파일 상단 설명 참고) */
  price: number;
}

/**
 * 카드 한 장(GoogleRow)을 구조화한다. 줄 단위 위치가 아니라 내용(시각 모양·"–"
 * 구분선·직항/경유 문구·₩ 로 시작하는 금액)으로 찾는다.
 *
 * 줄 수에 기대지 않는 이유: (1) 경유편은 "5시간 25분 MNL" 같은 경유지 줄이 끼어들어
 * 카드마다 줄 수가 다르고, (2) 실측 중 확인한 더 중요한 사실인데, 구글이 같은
 * 항공편을 압축형 카드와 "접근성 설명형" 카드(시각·공항명이 줄바꿈 없이 길게
 * 이어붙은 한 줄짜리)로 두 벌씩 내려준다 — 픽스처에 두 모양이 다 들어 있다.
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
    price: parsePrice(priceMatch[0]),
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

/**
 * 가는 편이 우리 조건(07:00 이후 출발, 당일 22:00 이전 도착) 안인지 본다.
 * 오는 편은 구글이 알려주지 않으므로 여기서 보는 것은 절반뿐이다 — 그래서 결과가
 * Quote 가 아니라 ReferencePrice 다.
 */
function isWithinTimeWindow(leg: Leg): boolean {
  if (minuteOfDay(leg.departAt) < EARLIEST_DEPART_MIN) return false;
  if (leg.arriveAt.slice(0, 10) !== leg.departAt.slice(0, 10)) return false;
  if (minuteOfDay(leg.arriveAt) > LATEST_ARRIVE_MIN) return false;
  return true;
}

/** 같은 항공편이 압축형·접근성형으로 두 벌 실리므로, 내용이 같으면 한 건으로 본다 */
function cardKey(card: ParsedCard): string {
  return [card.departTimeText, card.arriveTimeText, card.carrier, card.stops, card.price].join("|");
}

/**
 * 참고가 후보를 싼 순서로 추린다. 중복 카드를 지우고, 가는 편이 직항·시간대 조건을
 * 지키는 것만 남긴다. 가격은 1인가에 인원수를 곱해 3인 총액으로 바꾼다.
 */
export function pickReferenceCandidates(rows: GoogleRow[], q: SearchQuery): ReferencePrice[] {
  const people = q.adults + q.children;
  const deepLink = searchUrl(q);
  const seen = new Set<string>();
  const out: ReferencePrice[] = [];

  for (const row of rows) {
    const card = parseCard(row);
    const key = cardKey(card);
    if (seen.has(key)) continue;
    seen.add(key);

    const outbound = toOutboundLeg(card, q);
    if (q.nonstopOnly && outbound.stops !== 0) continue;
    if (!isWithinTimeWindow(outbound)) continue;

    out.push({ source: "google", totalPrice: card.price * people, outbound, deepLink });
  }

  return out.sort((a, b) => a.totalPrice - b.totalPrice);
}

/** 참고가 한 건. 조건을 통과한 가는 편이 없으면 null — 없는 값을 지어내지 않는다 */
export function pickReferencePrice(rows: GoogleRow[], q: SearchQuery): ReferencePrice | null {
  return pickReferenceCandidates(rows, q)[0] ?? null;
}

// ── 브라우저 조작. 파싱(위)과는 분리한다 — 테스트는 전부 위 함수들을 픽스처로 돌린다 ──

/**
 * 조회 주소. 인원을 적지 않는다 — 적는 순간 구글이 오류 화면을 준다(파일 상단 설명).
 * 인원을 빼면 구글 기본값인 성인 1명으로 조회된다.
 */
function naturalLanguageQuery(q: SearchQuery): string {
  return `Flights to ${q.to} from ${q.from} on ${q.departDate} through ${q.returnDate}`;
}

function searchUrl(q: SearchQuery): string {
  const query = naturalLanguageQuery(q);
  return `https://www.google.com/travel/flights?hl=ko&gl=kr&curr=KRW&q=${encodeURIComponent(query)}`;
}

/**
 * 결과 화면이 "죄송합니다. 오류가 발생했습니다" 에러 상태인지 확인한다. 캡차나
 * 인터스티셜이 아니라 구글 쪽의 일반적인 조회 실패 화면이다. 풀거나 우회하지 않고
 * 바로 실패로 처리한다.
 */
async function assertNoSiteError(page: Page): Promise<void> {
  const text = await page.evaluate(() => document.body.innerText);
  if (text.includes("오류가 발생했습니다")) {
    throw new Error("구글 항공편 조회 실패: 사이트가 오류 응답을 반환했습니다");
  }
}

/**
 * 결과 카드를 읽는다. 클래스명이 난독화돼 있어(실측) role 기반으로 먼저 찾는다 —
 * findings 문서 실측 당시엔 role="list" 안의 role="listitem" 들이 카드였다. 다만
 * role="listitem" 이 전혀 안 잡히는 세션도 있었다 — 구글이 계정/세션/실험군에 따라
 * 다른 마크업을 내려준다. 그래서 role 기반이 0건이면 텍스트 패턴(시각 2개 + 가격)
 * 으로 카드 영역을 직접 찾는 readRowsByTextPattern 으로 다시 시도한다.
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

    // 한 카드가 가격 표기를 여러 번 담고 있으면(펼침 상세·접근성 문구) 가격마다
    // 조상 탐색이 돌아 "카드 하나"와 "그 카드를 품은 더 큰 묶음"이 둘 다 잡힌다.
    // 묶음 쪽은 같은 항공편 정보가 여러 벌 섞여 있어 항공사명이 엉뚱하게 읽힌다
    // (실측: "GUM₩717,300왕복직항직항"). 다른 후보를 품은 요소는 버리고 가장
    // 안쪽 것만 남긴다 — 그게 카드 한 장이다.
    const roots = Array.from(cardRoots);
    const innermost = roots.filter((r) => !roots.some((other) => other !== r && r.contains(other)));
    return innermost.map((el) => el.innerText ?? el.textContent ?? "");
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

async function scrapeReference(ctx: BrowserContext, q: SearchQuery): Promise<ReferencePrice[]> {
  const page = await ctx.newPage();
  try {
    await page.goto(searchUrl(q), { waitUntil: "domcontentloaded", timeout: 60_000 });
    // 자연어 질의 결과가 그려지는 데 시간이 걸린다(실측, 7~9초)
    await page.waitForTimeout(9_000);
    await assertNoSiteError(page);

    const rows = await readRows(page);
    if (rows.length === 0) {
      throw new Error("구글 항공편 결과를 하나도 읽지 못했습니다 (가는 편 목록)");
    }
    const reference = pickReferencePrice(rows, q);
    // 조건에 맞는 가는 편이 없는 것은 조회 실패가 아니다 — 오늘은 참고가가 없을 뿐이다
    return reference === null ? [] : [reference];
  } finally {
    await page.close();
  }
}

export const googleReferenceSource: ReferenceSource = {
  name: "google",
  fetchReference: (q) => withBrowser((ctx) => scrapeReference(ctx, q)),
};
