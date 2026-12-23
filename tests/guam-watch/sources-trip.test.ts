import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { QUERY } from "../../app/guam-watch/lib/config";
import { filterQuotes } from "../../app/guam-watch/lib/filter";
import {
  pairTripRows,
  parseTrip,
  pickOutboundCandidates,
  type TripRow,
} from "../../app/guam-watch/lib/sources/trip";

const rows = JSON.parse(readFileSync(join(__dirname, "fixtures/trip.json"), "utf8")) as TripRow[];

const step1: unknown = JSON.parse(readFileSync(join(__dirname, "fixtures/trip-step1.json"), "utf8"));
const step2: unknown = JSON.parse(readFileSync(join(__dirname, "fixtures/trip-step2.json"), "utf8"));

describe("parseTrip — 캡처본", () => {
  const quotes = parseTrip(rows, QUERY);

  it("캡처한 건수만큼 내놓는다", () => {
    expect(quotes).toHaveLength(rows.length);
  });

  it("source 를 trip 으로 찍는다", () => {
    expect(quotes.every((q) => q.source === "trip")).toBe(true);
  });

  it("총액이 3인 기준으로 그럴듯한 범위다", () => {
    // 1인당 금액을 그대로 담는 실수를 잡는다. 2027-02 성수기 3인 왕복은 200만원대 안팎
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

  it("직항 비행시간이 말이 된다 — 괌 환산을 빼먹으면 5시간을 넘는다", () => {
    for (const q of quotes.filter((x) => x.outbound.stops === 0)) {
      const hours = (Date.parse(q.outbound.arriveAt) - Date.parse(q.outbound.departAt)) / 3_600_000;
      expect(hours).toBeGreaterThan(3.5);
      expect(hours).toBeLessThan(5);
    }
  });

  it("filterQuotes 를 거치면 실측과 같은 조합 하나만 남는다", () => {
    const matched = filterQuotes(quotes);
    expect(matched).toHaveLength(1);
    const only = matched[0];
    expect(only.totalPrice).toBe(2_404_400);
    expect(only.outbound.departAt).toBe("2027-02-23T09:50:00+09:00");
    expect(only.outbound.arriveAt).toBe("2027-02-23T14:05:00+09:00");
    expect(only.inbound.departAt).toBe("2027-02-28T15:50:00+09:00");
    expect(only.inbound.arriveAt).toBe("2027-02-28T20:40:00+09:00");
  });
});

describe("pickOutboundCandidates — 1단계 캡처본(trip-step1.json)", () => {
  // 담긴 4건: KE415(인천 직항 09:50, 합격) · KE417(인천 직항 19:45, 익일도착이라 탈락)
  // · KE1835(김포 출발, 공항 탈락) · KE729(인천 경유, 경유라 탈락)
  const candidates = pickOutboundCandidates(step1, QUERY);

  it("조건에 맞는 가는 편만 남긴다 — 실측상 KE415 하나뿐이다", () => {
    expect(candidates).toHaveLength(1);
    expect(candidates[0].departDateTime).toBe("2027-02-23 09:50:00");
    expect(candidates[0].arriveDateTime).toBe("2027-02-23 15:05:00");
    expect(candidates[0].carrier).toBe("대한항공");
    expect(candidates[0].stops).toBe(0);
  });

  it("김포 출발편은 SEL 도시 코드에 섞여 있어도 제외된다", () => {
    // KE1835 는 07:40(KST, 익일 01:40 도착 GUM)이 아니라 GMP 출발이라 애초에 후보가 아니다
    expect(candidates.some((c) => c.departDateTime.startsWith("2027-02-23 17:40"))).toBe(false);
  });
});

describe("pairTripRows — 2단계 캡처본(trip-step2.json)", () => {
  const outbound: TripRow["outbound"] = {
    carrier: "대한항공",
    departDateTime: "2027-02-23 09:50:00",
    arriveDateTime: "2027-02-23 15:05:00",
    stops: 0,
  };
  // 담긴 4건: KE416(인천 직항 16:50, 합격) · KE418(인천 직항 02:40, 시각 탈락)
  // · KE5778(김포 도착, 공항 탈락) · TW510(경유+익일도착, 경유라 탈락 — 다만 여기서는 거르지 않는다)
  const result = pairTripRows(outbound, step2, QUERY);

  it("김포 도착편(KE5778)을 뺀 나머지를 그대로 TripRow 로 만든다 — 시각·경유는 거르지 않는다", () => {
    expect(result).toHaveLength(3);
    expect(result.every((r) => r.outbound === outbound)).toBe(true);
  });

  it("3인 총액을 policies[].price.totalPrice 그대로 쓴다 — 1인당 평균가의 3배가 아니라", () => {
    const ke416 = result.find((r) => r.inbound.departDateTime === "2027-02-28 16:50:00");
    expect(ke416).toBeDefined();
    expect(ke416!.totalPrice).toBe(2_404_400);
  });

  it("경유(TW510)도 걸러내지 않고 그대로 담는다 — 최종 판정은 filter.ts 몫이다", () => {
    const tw = result.find((r) => r.inbound.departDateTime === "2027-02-28 16:15:00");
    expect(tw).toBeDefined();
    expect(tw!.inbound.stops).toBe(1);
  });
});
