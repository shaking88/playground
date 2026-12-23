import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { QUERY } from "../../app/guam-watch/lib/config";
import { filterQuotes } from "../../app/guam-watch/lib/filter";
import {
  parseGoogle,
  parseKoreanTime,
  pickOutboundCandidates,
  type GoogleRow,
} from "../../app/guam-watch/lib/sources/google";
import type { Leg } from "../../app/guam-watch/lib/types";

// 2027-02-23 09:50 ICN 출발 대한항공 직항(실측, fixtures/google-outbound.json 두 번째 카드)을
// 이미 고른 가는 편으로 가정한다. 다른 소스(네이버·트립닷컴)와 같은 조합이다.
const outbound: Leg = {
  carrier: "대한항공",
  departAt: "2027-02-23T09:50:00+09:00",
  arriveAt: "2027-02-23T14:05:00+09:00",
  stops: 0,
};

const rows = JSON.parse(readFileSync(join(__dirname, "fixtures/google.json"), "utf8")) as GoogleRow[];

describe("parseGoogle — 캡처본(google.json, 오는 편 카드로 간주)", () => {
  const quotes = parseGoogle(outbound, rows, QUERY);

  it("캡처한 건수만큼 내놓는다", () => {
    expect(quotes).toHaveLength(rows.length);
  });

  it("source 를 google 로 찍는다", () => {
    expect(quotes.every((q) => q.source === "google")).toBe(true);
  });

  it("총액이 3인 기준으로 그럴듯한 범위다 — 1인당 금액을 그대로 담는 실수를 잡는다", () => {
    // 구글은 애초에 3인 총액이라 곱하지 않는다. 실측 최저가 ₩1,748,700 근방부터
    // 경유 포함 최고가 ₩7,324,700 까지 모두 이 범위 안이다
    for (const q of quotes) {
      expect(q.totalPrice).toBeGreaterThan(1_500_000);
      expect(q.totalPrice).toBeLessThan(8_000_000);
    }
  });

  it("시각이 KST ISO 모양이다", () => {
    for (const q of quotes) {
      expect(q.outbound.departAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+09:00$/);
      expect(q.inbound.arriveAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+09:00$/);
    }
  });

  it("괌 쪽 시각 환산(gumToKst)이 적용된다 — 빼먹으면 1시간 어긋난다", () => {
    // google.json 은 실제로는 출발 항공편(ICN→GUM) 캡처본이지만, 여기서는 카드 하나를
    // "오는 편(GUM→ICN)"으로 간주해 파싱 로직만 검증한다. 그래서 실제 비행시간이
    // 아니라 괌 09:50 → KST 08:50(출발, gumToKst) / 15:05 는 이미 KST(도착, kst)
    // 라는 정확한 변환값을 직접 확인한다 — 방향을 뒤집어 썼으므로 "직항=4시간대"
    // 같은 실제 비행시간 범위 검사는 여기선 의미가 없다(별도로 pickOutboundCandidates
    // 쪽에서 실제 방향으로 된 데이터로 그 검사를 한다).
    const nonstop = quotes.find((q) => q.inbound.stops === 0);
    expect(nonstop).toBeDefined();
    expect(nonstop!.inbound.departAt).toBe("2027-02-28T08:50:00+09:00");
    expect(nonstop!.inbound.arriveAt).toBe("2027-02-28T15:05:00+09:00");
  });

  it("가격에 인원수를 곱하지 않는다 — 카드의 ₩ 표기를 그대로 쓴다", () => {
    const first = quotes[0];
    expect(first.totalPrice).toBe(1_748_700); // google.json 첫 카드 그대로
  });

  it("filterQuotes 를 거치면 직항·시간대 조건을 만족하는 조합만 남는다", () => {
    const matched = filterQuotes(quotes);
    // google.json 에는 직항(경유 0회) 카드가 하나뿐이고, 그 카드의 괌 환산 도착
    // 시각(14:05 KST)이 조건(07:00~22:00) 안이라 통과한다
    expect(matched.length).toBeGreaterThanOrEqual(1);
    expect(matched[0].inbound.stops).toBe(0);
  });
});

describe("parseGoogle — 접근성 중복 텍스트가 줄바꿈 없이 이어붙은 실측 사례", () => {
  // 실측 중(2026-12-23 npm run guam:now) 구글이 세션에 따라 시각·공항명을 압축형과
  // 전체 설명형(접근성용)으로 중복해서 줄바꿈 없이 이어 붙여 내려준 적이 있었다
  // ("오후 7:452월 23일 (화), 오후 7:45 – 오전 1:00+1...") — 그 실제 응답을 그대로
  // 박제한 픽스처다. 줄 단위로 찾으면 이 카드를 못 읽는다.
  const dupRows = JSON.parse(
    readFileSync(join(__dirname, "fixtures/google-accessible-duplicate.json"), "utf8"),
  ) as GoogleRow[];
  const quotes = parseGoogle(outbound, dupRows, QUERY);

  it("중복 텍스트 안에서도 압축형 시각·항공사·가격을 정확히 뽑는다", () => {
    expect(quotes).toHaveLength(1);
    const [q] = quotes;
    expect(q.totalPrice).toBe(1_487_400);
    expect(q.inbound.carrier).toBe("대한항공");
    expect(q.inbound.stops).toBe(0);
    // 오후 7:45(괌 현지, gumToKst) / 오전 1:00+1(인천, 다음날, kst)
    expect(q.inbound.departAt).toBe("2027-02-28T18:45:00+09:00");
    expect(q.inbound.arriveAt).toBe("2027-03-01T01:00:00+09:00");
  });
});

describe("pickOutboundCandidates — 1단계 캡처본(google-outbound.json, 9건)", () => {
  const outboundRows = JSON.parse(
    readFileSync(join(__dirname, "fixtures/google-outbound.json"), "utf8"),
  ) as GoogleRow[];
  const candidates = pickOutboundCandidates(outboundRows, QUERY);

  it("조건에 맞는 가는 편만 남긴다 — 실측상 09:50 대한항공 직항 하나뿐이다", () => {
    expect(candidates).toHaveLength(1);
    expect(candidates[0].departTimeText).toBe("오전 9:50");
    expect(candidates[0].arriveTimeText).toBe("오후 3:05");
    expect(candidates[0].leg.carrier).toBe("대한항공");
    expect(candidates[0].leg.stops).toBe(0);
    expect(candidates[0].leg.departAt).toBe("2027-02-23T09:50:00+09:00");
    expect(candidates[0].leg.arriveAt).toBe("2027-02-23T14:05:00+09:00");
  });

  it("다음날 괌 도착(오후 7:45 → 오전 1:00+1)은 탈락한다", () => {
    expect(candidates.some((c) => c.departTimeText === "오후 7:45")).toBe(false);
  });

  it("경유편은 직항만 보는 조건(nonstopOnly)에 의해 모두 탈락한다", () => {
    expect(candidates.every((c) => c.leg.stops === 0)).toBe(true);
  });
});

describe("parseKoreanTime — 오전/오후 12시간제 경계", () => {
  it("오전 9:50 → 09:50 (평이한 오전)", () => {
    expect(parseKoreanTime("오전 9:50")).toEqual({ hhmm: "09:50", dayOffset: 0 });
  });

  it("오후 3:05 → 15:05 (평이한 오후)", () => {
    expect(parseKoreanTime("오후 3:05")).toEqual({ hhmm: "15:05", dayOffset: 0 });
  });

  it("오전 12:00 → 00:00 (자정 경계)", () => {
    expect(parseKoreanTime("오전 12:00")).toEqual({ hhmm: "00:00", dayOffset: 0 });
  });

  it("오후 12:00 → 12:00 (정오 경계)", () => {
    expect(parseKoreanTime("오후 12:00")).toEqual({ hhmm: "12:00", dayOffset: 0 });
  });

  it("오전 1:00+1 → 다음날 01:00 (+1 접미사)", () => {
    expect(parseKoreanTime("오전 1:00+1")).toEqual({ hhmm: "01:00", dayOffset: 1 });
  });

  it("오전 4:00+2 → 이틀 뒤 04:00 (+2 접미사)", () => {
    expect(parseKoreanTime("오전 4:00+2")).toEqual({ hhmm: "04:00", dayOffset: 2 });
  });
});
