import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { QUERY } from "../../app/guam-watch/lib/config";
import { filterQuotes } from "../../app/guam-watch/lib/filter";
import { parseSkyscanner } from "../../app/guam-watch/lib/sources/skyscanner";

const raw: unknown = JSON.parse(readFileSync(join(__dirname, "fixtures/skyscanner.json"), "utf8"));

describe("parseSkyscanner — 캡처본", () => {
  const quotes = parseSkyscanner(raw, QUERY);

  it("캡처본 10건을 전부 읽어낸다", () => {
    expect(quotes).toHaveLength(10);
  });

  it("source 를 skyscanner 로 찍는다", () => {
    expect(quotes.every((q) => q.source === "skyscanner")).toBe(true);
  });

  it("총액은 1인당 가격(price.raw) 곱하기 3이다 — 1인당 값을 그대로 담는 실수를 잡는다", () => {
    // 조건 통과 조합(KE 09:50/16:50)의 1인당이 789,400 이면 총액은 2,368,200.
    // 가는 편 09:50 출발 조합이 여러 건이라 오는 편 시각까지 함께 봐서 특정한다
    const passed = quotes.find(
      (q) =>
        q.outbound.departAt === "2027-02-23T09:50:00+09:00" &&
        q.inbound.departAt === "2027-02-28T15:50:00+09:00",
    );
    expect(passed).toBeDefined();
    expect(passed!.totalPrice).toBe(2_368_200);
  });

  it("양쪽 편 시각이 KST ISO 모양이다", () => {
    for (const q of quotes) {
      expect(q.outbound.departAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+09:00$/);
      expect(q.outbound.arriveAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+09:00$/);
      expect(q.inbound.departAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+09:00$/);
      expect(q.inbound.arriveAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+09:00$/);
    }
  });

  it("괌 쪽 시각이 1시간 당겨진다 — 괌 현지 16:50 출발이 KST 15:50 으로 들어온다", () => {
    const passed = quotes.find((q) => q.totalPrice === 2_368_200);
    expect(passed).toBeDefined();
    expect(passed!.inbound.departAt).toBe("2027-02-28T15:50:00+09:00");
  });

  it("stopCount 가 stops 로 그대로 옮겨진다 — 경유 1회짜리도 거르지 않고 그대로 낸다", () => {
    const withLayover = quotes.find((q) => q.totalPrice === 1_083_700 * 3);
    expect(withLayover).toBeDefined();
    expect(withLayover!.outbound.stops).toBe(0);
    expect(withLayover!.inbound.stops).toBe(1);
  });

  it("다음날 도착은 arrival 날짜에 그대로 반영된다 (timeDeltaInDays 로 따로 계산하지 않는다)", () => {
    // KE 19:45 ICN 출발 → 다음날(02-24) 01:00 GUM 도착 조합
    const overnight = quotes.find((q) => q.totalPrice === 469_300 * 3);
    expect(overnight).toBeDefined();
    expect(overnight!.outbound.departAt).toBe("2027-02-23T19:45:00+09:00");
    expect(overnight!.outbound.arriveAt).toBe("2027-02-24T00:00:00+09:00");
  });

  it("filterQuotes 를 거치면 실측과 같은 조합 하나만 남는다", () => {
    const matched = filterQuotes(quotes);
    expect(matched).toHaveLength(1);
    const only = matched[0];
    expect(only.totalPrice).toBe(2_368_200);
    expect(only.outbound.departAt).toBe("2027-02-23T09:50:00+09:00");
    expect(only.outbound.arriveAt).toBe("2027-02-23T14:05:00+09:00");
    expect(only.inbound.departAt).toBe("2027-02-28T15:50:00+09:00");
    expect(only.inbound.arriveAt).toBe("2027-02-28T20:40:00+09:00");
  });
});
