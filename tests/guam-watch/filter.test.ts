import { describe, expect, it } from "vitest";
import {
  cheapest,
  cheapestBySource,
  filterQuotes,
} from "../../app/guam-watch/lib/filter";
import type { Leg, Quote, SourceName } from "../../app/guam-watch/lib/types";

function leg(departAt: string, arriveAt: string, stops = 0): Leg {
  return { carrier: "대한항공", departAt, arriveAt, stops };
}

/** 조건을 만족하는 기준 편 — 스카이스캐너 2026-12-23 확인분(KST 환산) */
function baseQuote(over: Partial<Quote> = {}): Quote {
  return {
    source: "skyscanner",
    totalPrice: 2_338_900,
    outbound: leg("2027-02-23T09:50:00+09:00", "2027-02-23T14:05:00+09:00"),
    inbound: leg("2027-02-28T15:50:00+09:00", "2027-02-28T20:40:00+09:00"),
    ...over,
  };
}

describe("filterQuotes — 출발 시각 경계", () => {
  it("07:00 출발은 통과한다", () => {
    const q = baseQuote({
      outbound: leg("2027-02-23T07:00:00+09:00", "2027-02-23T11:15:00+09:00"),
    });
    expect(filterQuotes([q])).toHaveLength(1);
  });

  it("06:59 출발은 걸러진다", () => {
    const q = baseQuote({
      outbound: leg("2027-02-23T06:59:00+09:00", "2027-02-23T11:14:00+09:00"),
    });
    expect(filterQuotes([q])).toHaveLength(0);
  });
});

describe("filterQuotes — 도착 시각 경계", () => {
  it("22:00 도착은 통과한다", () => {
    const q = baseQuote({
      inbound: leg("2027-02-28T17:10:00+09:00", "2027-02-28T22:00:00+09:00"),
    });
    expect(filterQuotes([q])).toHaveLength(1);
  });

  it("22:01 도착은 걸러진다", () => {
    const q = baseQuote({
      inbound: leg("2027-02-28T17:11:00+09:00", "2027-02-28T22:01:00+09:00"),
    });
    expect(filterQuotes([q])).toHaveLength(0);
  });
});

describe("filterQuotes — 직항", () => {
  it("가는 편이 경유면 걸러진다", () => {
    const q = baseQuote({
      outbound: leg("2027-02-23T09:50:00+09:00", "2027-02-23T18:05:00+09:00", 1),
    });
    expect(filterQuotes([q])).toHaveLength(0);
  });

  it("오는 편이 경유면 걸러진다", () => {
    const q = baseQuote({
      inbound: leg("2027-02-28T10:50:00+09:00", "2027-02-28T20:40:00+09:00", 1),
    });
    expect(filterQuotes([q])).toHaveLength(0);
  });
});

describe("filterQuotes — 한쪽 편만 조건을 만족하면 탈락", () => {
  it("가는 편은 되는데 오는 편이 새벽 출발이면 걸러진다", () => {
    const q = baseQuote({
      inbound: leg("2027-02-28T02:00:00+09:00", "2027-02-28T06:50:00+09:00"),
    });
    expect(filterQuotes([q])).toHaveLength(0);
  });
});

describe("filterQuotes — 다음날 도착", () => {
  // 인천 21:00 출발편은 출발 조건(07:00 이후)을 통과하지만 괌에 다음날 새벽 도착한다.
  // 시각만 비교하면 01:30 이 "22:00 이전" 으로 읽혀 조건 밖 항공편이 통과해 버린다.
  it("다음날 도착이면 걸러진다", () => {
    const q = baseQuote({
      outbound: leg("2027-02-23T21:00:00+09:00", "2027-02-24T01:30:00+09:00"),
    });
    expect(filterQuotes([q])).toHaveLength(0);
  });

  it("오는 편이 다음날 도착이어도 걸러진다", () => {
    const q = baseQuote({
      inbound: leg("2027-02-28T20:00:00+09:00", "2027-03-01T00:50:00+09:00"),
    });
    expect(filterQuotes([q])).toHaveLength(0);
  });
});

describe("filterQuotes — 정렬", () => {
  it("총액 오름차순으로 내놓는다", () => {
    const cheap = baseQuote({ totalPrice: 2_100_000 });
    const mid = baseQuote({ totalPrice: 2_338_900 });
    const dear = baseQuote({ totalPrice: 2_500_000 });
    const out = filterQuotes([dear, cheap, mid]);
    expect(out.map((q) => q.totalPrice)).toEqual([2_100_000, 2_338_900, 2_500_000]);
  });

  it("빈 목록은 빈 목록", () => {
    expect(filterQuotes([])).toEqual([]);
  });
});

describe("cheapest", () => {
  it("정렬 안 된 목록에서도 최저가를 고른다", () => {
    const out = cheapest([
      baseQuote({ totalPrice: 2_500_000 }),
      baseQuote({ totalPrice: 2_100_000 }),
      baseQuote({ totalPrice: 2_338_900 }),
    ]);
    expect(out?.totalPrice).toBe(2_100_000);
  });

  it("빈 목록이면 null", () => {
    expect(cheapest([])).toBeNull();
  });
});

describe("cheapestBySource", () => {
  it("소스별 최저가를 뽑고, 없는 소스는 null 로 채운다", () => {
    const out = cheapestBySource([
      baseQuote({ source: "naver", totalPrice: 2_400_000 }),
      baseQuote({ source: "naver", totalPrice: 2_200_000 }),
      baseQuote({ source: "google", totalPrice: 2_350_000 }),
    ]);
    const expected: Record<SourceName, number | null> = {
      naver: 2_200_000,
      skyscanner: null,
      trip: null,
      google: 2_350_000,
    };
    expect(out).toEqual(expected);
  });
});
