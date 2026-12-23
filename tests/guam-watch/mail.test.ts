import { describe, expect, it } from "vitest";
import {
  buildBody,
  buildBrokenBody,
  buildBrokenSubject,
  buildSubject,
} from "../../app/guam-watch/lib/mail";
import type { Quote } from "../../app/guam-watch/lib/types";

const best: Quote = {
  source: "skyscanner",
  totalPrice: 2_338_900,
  outbound: {
    carrier: "대한항공",
    departAt: "2027-02-23T09:50:00+09:00",
    arriveAt: "2027-02-23T14:05:00+09:00",
    stops: 0,
  },
  inbound: {
    carrier: "대한항공",
    departAt: "2027-02-28T15:50:00+09:00",
    arriveAt: "2027-02-28T20:40:00+09:00",
    stops: 0,
  },
  deepLink: "https://www.skyscanner.co.kr/transport/flights/icn/gum/270223/270228/",
};

describe("buildSubject", () => {
  it("이전 최저가가 있으면 같이 적는다", () => {
    expect(buildSubject(2_338_900, 2_410_000)).toBe(
      "[괌 항공권] 최저가 갱신 ₩2,338,900 (이전 ₩2,410,000)",
    );
  });

  it("첫 실행은 기준점임을 밝힌다", () => {
    expect(buildSubject(2_338_900, null)).toBe("[괌 항공권] 감시 시작 ₩2,338,900");
  });
});

describe("buildBody", () => {
  it("총액과 차액을 적는다", () => {
    const body = buildBody({
      best,
      prev: 2_410_000,
      perSource: { naver: 2_350_000, skyscanner: 2_338_900, trip: null, google: 2_400_000 },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("₩2,338,900");
    expect(body).toContain("71,100원 내렸습니다");
  });

  it("양쪽 편 항공사와 시각을 적는다", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: null, skyscanner: 2_338_900, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("02-23(화) 09:50 ICN → 14:05 GUM");
    expect(body).toContain("02-28(일) 15:50 GUM → 20:40 ICN");
    expect(body).toContain("대한항공");
  });

  it("시각이 KST 기준임을 밝힌다 — 괌 표기와 1시간 달라서 혼동하기 쉽다", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: null, skyscanner: 2_338_900, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("한국 시간");
  });

  it("찾은 사이트와 링크를 적는다", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: null, skyscanner: 2_338_900, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("스카이스캐너");
    expect(body).toContain(best.deepLink);
  });

  it("결과가 없는 소스는 표에 '없음' 으로 적는다", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: 2_350_000, skyscanner: 2_338_900, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("트립닷컴");
    expect(body).toContain("없음");
  });

  it("실패한 소스가 있으면 알린다", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: null, skyscanner: 2_338_900, trip: null, google: null },
      failures: ["trip", "google"],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("조회 실패");
    expect(body).toContain("트립닷컴");
    expect(body).toContain("구글 항공권");
  });

  it("실패가 없으면 실패 문구를 넣지 않는다", () => {
    const body = buildBody({
      best,
      prev: 2_410_000,
      perSource: { naver: 2_350_000, skyscanner: 2_338_900, trip: 2_500_000, google: 2_400_000 },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).not.toContain("조회 실패");
  });

  it("조회되지 않은 소스와 실패한 소스를 구분한다", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: 2_350_000, skyscanner: 2_338_900, trip: null, google: null },
      failures: ["google"],
      at: "2026-12-23T21:30:00+09:00",
    });
    // 트립닷컴은 조회됐지만 결과가 없음
    expect(body).toContain("트립닷컴: 없음");
    // 구글은 조회 실패
    expect(body).toContain("구글 항공권: 조회 실패");
  });

  it("경유가 있는 편은 직항이 아니라 경유 횟수를 적는다", () => {
    const connecting: Quote = {
      source: "skyscanner",
      totalPrice: 2_338_900,
      outbound: {
        carrier: "대한항공",
        departAt: "2027-02-23T09:50:00+09:00",
        arriveAt: "2027-02-23T14:05:00+09:00",
        stops: 1,
      },
      inbound: {
        carrier: "대한항공",
        departAt: "2027-02-28T15:50:00+09:00",
        arriveAt: "2027-02-28T20:40:00+09:00",
        stops: 0,
      },
      deepLink: "https://www.skyscanner.co.kr/transport/flights/icn/gum/270223/270228/",
    };
    const body = buildBody({
      best: connecting,
      prev: null,
      perSource: { naver: null, skyscanner: 2_338_900, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("대한항공 경유 1회");
    expect(body).toContain("대한항공 직항");
  });
});

describe("buildBrokenSubject / buildBrokenBody", () => {
  it("깨졌다는 사실과 언제부터인지 알린다", () => {
    expect(buildBrokenSubject()).toBe("[괌 항공권] 조회가 깨졌습니다");
    const body = buildBrokenBody(["naver", "skyscanner", "trip", "google"], "2026-12-23T21:30:00+09:00");
    expect(body).toContain("네 사이트 모두");
    expect(body).toContain("2026-12-23");
  });
});
