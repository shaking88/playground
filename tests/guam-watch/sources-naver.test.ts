import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { QUERY } from "../../app/guam-watch/lib/config";
import { filterLegQuotes, filterQuotes } from "../../app/guam-watch/lib/filter";
import {
  parseNaver,
  parseNaverLegs,
  parseSseEvents,
  pickCompletedEvent,
} from "../../app/guam-watch/lib/sources/naver";

const raw: unknown = JSON.parse(
  readFileSync(join(__dirname, "fixtures/naver.json"), "utf8"),
);

const rawOut: unknown = JSON.parse(
  readFileSync(join(__dirname, "fixtures/naver-oneway-out.json"), "utf8"),
);
const rawIn: unknown = JSON.parse(
  readFileSync(join(__dirname, "fixtures/naver-oneway-in.json"), "utf8"),
);

// 캡처본(naver-api-findings.md 실측)에서 계산한 직항 왕복 9개 조합의 총액.
// 오름차순. 이 값이 바뀌면 파서가 아니라 픽스처가 바뀐 것인지부터 의심한다.
const EXPECTED_TOTALS = [
  1_370_200, 1_628_700, 2_119_400, 2_213_200, 2_289_100, 2_316_900, 2_449_700,
  2_551_100, 2_646_500,
];

describe("parseNaver", () => {
  const quotes = parseNaver(raw, QUERY);

  it("캡처본에서 요금을 하나 이상 읽어낸다", () => {
    expect(quotes.length).toBeGreaterThan(0);
  });

  it("source 를 naver 로 찍는다", () => {
    expect(quotes.every((q) => q.source === "naver")).toBe(true);
  });

  it("총액이 양수 정수다", () => {
    for (const q of quotes) {
      expect(Number.isInteger(q.totalPrice)).toBe(true);
      expect(q.totalPrice).toBeGreaterThan(0);
    }
  });

  it("직항 왕복 9개 조합 전부를 읽어 총액이 실측과 정확히 일치한다", () => {
    const totals = quotes.map((q) => q.totalPrice).sort((a, b) => a - b);
    expect(totals).toEqual(EXPECTED_TOTALS);
  });

  // 가장 위험한 지점: adult.totalFare 를 3배 하면 안 되고
  // adult.totalFare * 2(성인) + child.totalFare * 1(소아) 이어야 한다.
  // 2,316,900 짜리 조합(KE0415-KE0416)의 가장 싼 fare 는 adult 808000 / child 700900 —
  // adult 를 3배 하면 2,424,000 이 나와 다른 값이 된다.
  it("총액은 adult×2 + child×1 이지 adult×3 이 아니다", () => {
    const winner = quotes.find((q) => q.totalPrice === 2_316_900);
    expect(winner).toBeDefined();
    expect(winner!.totalPrice).toBe(808_000 * 2 + 700_900);
    expect(winner!.totalPrice).not.toBe(808_000 * 3);
  });

  it("가는 편은 조회한 날짜에 인천에서 떠난다", () => {
    for (const q of quotes) {
      expect(q.outbound.departAt.slice(0, 10)).toBe(QUERY.departDate);
    }
  });

  it("시각이 KST ISO 모양이다", () => {
    for (const q of quotes) {
      for (const iso of [
        q.outbound.departAt,
        q.outbound.arriveAt,
        q.inbound.departAt,
        q.inbound.arriveAt,
      ]) {
        expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+09:00$/);
      }
    }
  });

  it("괌 쪽 시각이 KST 로 환산돼 있다 — 비행시간이 말이 되는지로 검증한다", () => {
    // ICN→GUM 직항은 4시간 안팎. 환산을 빼먹으면 5시간 넘게 나온다
    for (const q of quotes.filter((x) => x.outbound.stops === 0)) {
      const hours =
        (Date.parse(q.outbound.arriveAt) - Date.parse(q.outbound.departAt)) / 3_600_000;
      expect(hours).toBeGreaterThan(3.5);
      expect(hours).toBeLessThan(5);
    }
  });

  it("항공사 이름이 비어 있지 않다", () => {
    expect(quotes.every((q) => q.outbound.carrier.length > 0)).toBe(true);
  });

  it("경유 횟수는 segments.length - 1 이다 (이 픽스처는 전부 직항)", () => {
    expect(quotes.every((q) => q.outbound.stops === 0 && q.inbound.stops === 0)).toBe(
      true,
    );
  });

  it("filterQuotes 를 거치면 단 한 건만 남고, 조건이 실측과 일치한다", () => {
    const matched = filterQuotes(quotes);
    expect(matched).toHaveLength(1);
    const only = matched[0];
    expect(only.totalPrice).toBe(2_316_900);
    expect(only.outbound.carrier).toBe("대한항공");
    expect(only.outbound.departAt).toBe("2027-02-23T09:50:00+09:00");
    expect(only.outbound.arriveAt).toBe("2027-02-23T14:05:00+09:00");
    expect(only.inbound.departAt).toBe("2027-02-28T15:50:00+09:00");
    expect(only.inbound.arriveAt).toBe("2027-02-28T20:40:00+09:00");
  });
});

// Task 16: 네이버 편도 조회. 픽스처는 naver-oneway-out.json(ICN→GUM 02-23),
// naver-oneway-in.json(GUM→ICN 02-28) — 둘 다 직항 3건씩, naver-api-findings.md
// 실측 그대로 깎았다. 왕복과 유일하게 다른 점은 fareMappings[].itineraryIds 가
// "-" 조인 없는 단일 id 라는 것뿐이다.
describe("parseNaverLegs", () => {
  describe("가는 편 (ICN→GUM, out)", () => {
    const legs = parseNaverLegs(rawOut, QUERY, "out");

    it("직항 3건의 총액을 읽어낸다", () => {
      const totals = legs.map((l) => l.totalPrice).sort((a, b) => a - b);
      expect(totals).toEqual([1_047_300, 1_121_600, 1_464_000]);
    });

    it("source 와 direction 을 찍는다", () => {
      expect(legs.every((l) => l.source === "naver")).toBe(true);
      expect(legs.every((l) => l.direction === "out")).toBe(true);
    });

    it("경유 0회, 인천 쪽은 그대로 KST, 괌 쪽은 환산돼 있다", () => {
      const cheapest = legs.find((l) => l.totalPrice === 1_121_600);
      expect(cheapest).toBeDefined();
      expect(cheapest!.leg.stops).toBe(0);
      expect(cheapest!.leg.carrier).toBe("대한항공");
      expect(cheapest!.leg.departAt).toBe("2027-02-23T09:50:00+09:00");
      // 괌 도착 15:05 현지 → 14:05 KST (1시간 환산)
      expect(cheapest!.leg.arriveAt).toBe("2027-02-23T14:05:00+09:00");
    });

    it("filterLegQuotes 를 거치면 통과 조건대로 한 건만 남는다", () => {
      const matched = filterLegQuotes(legs);
      expect(matched).toHaveLength(1);
      expect(matched[0].totalPrice).toBe(1_121_600);
    });
  });

  describe("오는 편 (GUM→ICN, in)", () => {
    const legs = parseNaverLegs(rawIn, QUERY, "in");

    it("직항 3건의 총액을 읽어낸다", () => {
      const totals = legs.map((l) => l.totalPrice).sort((a, b) => a - b);
      expect(totals).toEqual([1_034_600, 1_123_500, 1_130_300]);
    });

    it("source 와 direction 을 찍는다", () => {
      expect(legs.every((l) => l.source === "naver")).toBe(true);
      expect(legs.every((l) => l.direction === "in")).toBe(true);
    });

    it("경유 0회, 괌 쪽 출발은 환산되고 인천 쪽 도착은 그대로 KST 다", () => {
      const cheapest = legs.find((l) => l.totalPrice === 1_123_500);
      expect(cheapest).toBeDefined();
      expect(cheapest!.leg.stops).toBe(0);
      expect(cheapest!.leg.carrier).toBe("대한항공");
      // 괌 출발 16:50 현지 → 15:50 KST (1시간 환산)
      expect(cheapest!.leg.departAt).toBe("2027-02-28T15:50:00+09:00");
      expect(cheapest!.leg.arriveAt).toBe("2027-02-28T20:40:00+09:00");
    });

    it("filterLegQuotes 를 거치면 통과 조건대로 한 건만 남는다", () => {
      const matched = filterLegQuotes(legs);
      expect(matched).toHaveLength(1);
      expect(matched[0].totalPrice).toBe(1_123_500);
    });
  });

  it("편도 2장 합계가 왕복 최저가(필터 통과)보다 싸다 — 이 기능이 존재하는 이유", () => {
    const outCheapest = filterLegQuotes(parseNaverLegs(rawOut, QUERY, "out"))[0];
    const inCheapest = filterLegQuotes(parseNaverLegs(rawIn, QUERY, "in"))[0];
    const roundtripBest = filterQuotes(parseNaver(raw, QUERY))[0];

    const onewaySum = outCheapest.totalPrice + inCheapest.totalPrice;
    expect(onewaySum).toBeLessThan(roundtripBest.totalPrice);
  });
});

// Task 18 Fix 3: SSE 는 "isNonstop:true" 응답이라도 중간에 빈 "data:" 하트비트
// 줄이 섞여 온다(실측, 장수명 SSE 의 표준 관행). 하트비트에 JSON.parse 를 그대로
// 걸면 JSON.parse("") 가 던져서, 그 줄 하나 때문에 응답 전체(완료 이벤트 포함)가
// 사라져 조회 실패로 처리된다 — 가장 싸고 유일하게 편도를 주는 네이버가 이 결함으로
// 죽는다.
describe("parseSseEvents", () => {
  it("하트비트(빈 data: 줄)를 건너뛴다", () => {
    const body = ["data:", `data: ${JSON.stringify({ status: { isCompleted: true }, a: 1 })}`].join(
      "\n",
    );
    const result = parseSseEvents(body);
    expect(result.events).toEqual([{ status: { isCompleted: true }, a: 1 }]);
    expect(result.droppedMalformed).toBe(0);
  });

  it("실제 이벤트 사이에 하트비트가 여러 번 섞여도 나머지 이벤트는 그대로 읽는다", () => {
    const body = [
      `data: ${JSON.stringify({ n: 1 })}`,
      "data:",
      "data: ",
      `data: ${JSON.stringify({ n: 2 })}`,
      "data:",
    ].join("\n");
    const result = parseSseEvents(body);
    expect(result.events).toEqual([{ n: 1 }, { n: 2 }]);
    expect(result.droppedMalformed).toBe(0);
  });

  it("깨진 JSON 이벤트 하나가 있어도 나머지 이벤트는 살아남고, 버렸다는 사실이 남는다", () => {
    const body = [
      `data: ${JSON.stringify({ n: 1 })}`,
      "data: { 이건 깨진 JSON",
      `data: ${JSON.stringify({ n: 2 })}`,
    ].join("\n");
    const result = parseSseEvents(body);
    expect(result.events).toEqual([{ n: 1 }, { n: 2 }]);
    // Task 18 Finding 2: 하트비트(내용 없음)와 손상된 이벤트(내용이 있었는데 깨짐)는
    // 다르다 — 후자는 pickCompletedEvent 가 "폴백해도 되는지" 판단할 때 써야 한다
    expect(result.droppedMalformed).toBe(1);
  });
});

// Task 18 Finding 2 (2차 리뷰): Fix 3(하트비트 허용)과 Fix 4(필드 없는 이벤트 폴백)가
// 합쳐지면서 새 결함이 생겼다 — "완료" 이벤트 자체가 깨진 줄이면(연결이 끊겨 응답
// 끝부분이 잘리는 게 실제로 가장 흔한 실패 모양이다) 그 줄만 조용히 버려지고,
// pickCompletedEvent 는 "완료 이벤트가 없다"고 보고 완료 전 이벤트로 폴백한다.
// 그 폴백 이벤트는 Fix 4 덕분에 던지지 않고 빈 배열을 내놓으므로, 네이버가
// "조건에 맞는 편이 0건"이라는 — 사실과 다른 — 정상 결과를 보고하게 된다.
describe("pickCompletedEvent", () => {
  it("완료 이벤트가 파싱 중 깨져서 버려졌으면, 완료 전 이벤트로 조용히 폴백하지 않고 한국어 에러를 던진다", () => {
    const body = [
      `data: ${JSON.stringify({ status: { isCompleted: false }, n: 1 })}`,
      // 이 줄이 실제로는 완료 이벤트였는데 연결이 끊겨 잘렸다고 가정한다
      'data: { "status": { "isCompleted": true }, 이건 깨진 JSON',
    ].join("\n");
    const result = parseSseEvents(body);
    expect(() => pickCompletedEvent(result)).toThrow(/손상/);
    // 던지는 메시지가 한국어여야 한다 — 운영자가 메일로 읽는 실패 사유다
    expect(() => pickCompletedEvent(result)).toThrow(/네이버/);
  });

  it("완료 이벤트가 없어도 파싱 손상이 전혀 없으면 마지막 이벤트로 폴백한다 (기존 동작 유지)", () => {
    const body = [`data: ${JSON.stringify({ n: 1 })}`, `data: ${JSON.stringify({ n: 2 })}`].join("\n");
    const result = parseSseEvents(body);
    expect(pickCompletedEvent(result)).toEqual({ n: 2 });
  });

  it("완료 이벤트를 찾으면 손상된 이벤트가 섞여 있어도 그걸 쓴다", () => {
    const body = [
      "data: { 깨진 이벤트",
      `data: ${JSON.stringify({ status: { isCompleted: true }, n: 2 })}`,
    ].join("\n");
    const result = parseSseEvents(body);
    expect(pickCompletedEvent(result)).toEqual({ status: { isCompleted: true }, n: 2 });
  });

  it("이벤트가 하나도 없으면 여전히 던진다", () => {
    expect(() => pickCompletedEvent(parseSseEvents(""))).toThrow();
  });
});

// Task 18 Fix 4: pickCompletedEvent 는 완료 이벤트가 없으면 "마지막 이벤트" 를
// 대신 돌려준다 — 그 이벤트는 완료되지 않은 초기 이벤트라서 itineraries/fareMappings
// 가 아예 없을 수 있다(실측). 그런 이벤트를 parseNaver/parseNaverLegs 에 그대로
// 넘기면 "Cannot read properties of undefined (reading 'map')" 라는 생 TypeError 가
// 운영자가 메일로 읽는 실패 사유가 돼 버린다 — 한국어 메시지가 아니라.
describe("itineraries/fareMappings 가 없는 이벤트 (완료 전 이벤트 폴백)", () => {
  it("parseNaver 는 던지지 않고 빈 배열을 돌려준다", () => {
    expect(parseNaver({ status: { isCompleted: false } }, QUERY)).toEqual([]);
  });

  it("parseNaverLegs 도 던지지 않고 빈 배열을 돌려준다", () => {
    expect(parseNaverLegs({ status: { isCompleted: false } }, QUERY, "out")).toEqual([]);
  });
});
