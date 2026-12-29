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
  structure: "roundtrip",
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

  // 제목은 가장 먼저(알림 미리보기에서는 유일하게) 읽히는 자리다. 편도 2장
  // 조합인데 왕복 문구와 구분이 안 되면, 이 메일이 막으려던 바로 그 실수
  // (더 비싼 왕복을 결제)를 유발한다
  it("structure 가 oneways 면 편도 2장임을 제목에도 밝힌다", () => {
    const subject = buildSubject(2_245_100, 2_293_700, "oneways");
    expect(subject).toContain("₩2,245,100");
    expect(subject).toContain("편도 2장");
  });

  it("structure 를 안 주면 기존 왕복 제목과 바이트까지 동일하다", () => {
    expect(buildSubject(2_338_900, 2_410_000, "roundtrip")).toBe(
      "[괌 항공권] 최저가 갱신 ₩2,338,900 (이전 ₩2,410,000)",
    );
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

  // perSource 가 이제 왕복·편도 중 더 싼 쪽을 담으므로(run.ts), 표 제목만 보고
  // "전부 왕복 가격"이라고 오해하지 않도록 제목 자체에 구조를 밝힌다
  it("사이트별 최저가 표 제목이 왕복·편도 둘 다일 수 있음을 밝힌다", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: null, skyscanner: 2_338_900, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("사이트별 최저가");
    expect(body).toContain("왕복·편도 중 더 싼 쪽");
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
      perSource: { naver: 2_350_000, skyscanner: null, trip: null },
      failures: ["skyscanner"],
      at: "2026-12-23T21:30:00+09:00",
    });
    // 트립닷컴은 조회됐지만 결과가 없음
    expect(body).toContain("트립닷컴: 없음");
    // 스카이스캐너는 조회 실패
    expect(body).toContain("스카이스캐너: 조회 실패");
  });

  // 1인당 평균가 — 모든 사이트가 헤드라인으로 거는 "1인당" 수치와 비교할 수
  // 있게 하되, Quote 는 성인/소아 운임을 쪼개 갖고 있지 않으므로 반드시
  // "평균"이라고 밝힌다. 총액 줄은 미리보기에서 혼자 읽힐 수 있어 바이트
  // 단위로 고정돼 있으니, 평균가는 그 바로 다음 줄에 둔다
  it("총액 줄 바로 다음 줄에 1인당 평균가를 적고 '평균'이라 밝힌다", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: null, skyscanner: 2_338_900, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    const lines = body.split("\n");
    // 총액 줄 자체는 바이트 하나도 바뀌지 않는다
    expect(lines[0]).toBe("성인 2 · 소아 1, 왕복 직항 총액 ₩2,338,900");
    expect(lines[1]).toContain("1인당 평균");
    expect(lines[1]).toContain("₩779,633");
  });

  it("사이트별 최저가 표의 각 행에도 1인당 평균가를 덧붙인다", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: 2_350_000, skyscanner: 2_338_900, trip: 2_400_000 },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("네이버 항공권: ₩2,350,000 (1인당 평균 ₩783,333)");
    expect(body).toContain("트립닷컴: ₩2,400,000 (1인당 평균 ₩800,000)");
  });

  it("경유가 있는 편은 직항이 아니라 경유 횟수를 적는다", () => {
    const connecting: Quote = {
      source: "skyscanner",
      structure: "roundtrip",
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

describe("buildBody — 편도 2장 조합", () => {
  const onewayBest: Quote = {
    source: "naver",
    structure: "oneways",
    totalPrice: 2_245_100,
    outbound: best.outbound,
    inbound: best.inbound,
    legPrices: { out: 1_121_600, in: 1_123_500 },
    outboundDeepLink: "https://flight.naver.com/flights/international/ICN-GUM-20270223?adult=2&child=1",
    inboundDeepLink: "https://flight.naver.com/flights/international/GUM-ICN-20270228?adult=2&child=1",
  };

  it("편도 2장으로 따로 사라는 취지가 분명히 적힌다", () => {
    const body = buildBody({
      best: onewayBest,
      prev: null,
      roundtripPrice: 2_293_700,
      perSource: { naver: null, skyscanner: null, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("편도 2장");
    expect(body).toContain("따로 사");
  });

  it("각 편도의 금액과 합이 적힌다", () => {
    const body = buildBody({
      best: onewayBest,
      prev: null,
      roundtripPrice: 2_293_700,
      perSource: { naver: null, skyscanner: null, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("1,121,600");
    expect(body).toContain("1,123,500");
    expect(body).toContain("2,245,100");
  });

  it("왕복 대비 얼마나 싼지 적힌다 (왕복 값이 있을 때)", () => {
    const body = buildBody({
      best: onewayBest,
      prev: null,
      roundtripPrice: 2_293_700,
      perSource: { naver: null, skyscanner: null, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("2,293,700");
    expect(body).toContain("48,600");
  });

  it("왕복 값이 없으면 비교 문구를 건너뛴다", () => {
    const body = buildBody({
      best: onewayBest,
      prev: null,
      roundtripPrice: null,
      perSource: { naver: null, skyscanner: null, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).not.toContain("비쌈");
    expect(body).toContain("편도 2장");
  });

  // 알림 미리보기는 보통 첫 줄까지만 보인다. 그 줄만 떼어 읽어도 "왕복"
  // 티켓값으로 오해하면 안 된다 — ★ 줄은 다음 줄이라 미리보기에서 안 보일 수 있다
  it("첫 줄이 편도임을 밝히고 왕복을 티켓 종류로 말하지 않는다", () => {
    const body = buildBody({
      best: onewayBest,
      prev: null,
      roundtripPrice: 2_293_700,
      perSource: { naver: null, skyscanner: null, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    const firstLine = body.split("\n")[0];
    expect(firstLine).toContain("편도");
    expect(firstLine).toContain("2,245,100");
    expect(firstLine).not.toContain("왕복");
  });

  it("편도 2장 조합도 총액 줄 다음에 1인당 평균가를 적는다", () => {
    const body = buildBody({
      best: onewayBest,
      prev: null,
      roundtripPrice: 2_293_700,
      perSource: { naver: null, skyscanner: null, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    const lines = body.split("\n");
    expect(lines[0]).toContain("2,245,100");
    expect(lines[0]).not.toContain("평균");
    expect(lines[1]).toContain("1인당 평균");
    // 2,245,100 / 3 = 748,366.67 → 반올림 748,367
    expect(lines[1]).toContain("₩748,367");
  });

  it("structure 가 roundtrip 이면 기존 문구 그대로다 (편도 문구가 섞이지 않는다)", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: null, skyscanner: 2_338_900, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).not.toContain("편도 2장");
    expect(body).not.toContain("★");
    // 첫 줄은 기존 그대로다 — 왕복 경로는 바이트 하나도 안 바뀐다
    expect(body.split("\n")[0]).toBe("성인 2 · 소아 1, 왕복 직항 총액 ₩2,338,900");
  });
});

describe("buildBrokenSubject / buildBrokenBody", () => {
  it("깨졌다는 사실과 언제부터인지 알린다", () => {
    expect(buildBrokenSubject()).toBe("[괌 항공권] 조회가 깨졌습니다");
    const body = buildBrokenBody(["naver", "skyscanner", "trip"], "2026-12-23T21:30:00+09:00");
    // 소스 수가 바뀌어도 문구가 거짓이 되지 않아야 한다 — 구글이 빠지면서
    // "네 사이트" 는 이미 틀린 말이 됐다
    expect(body).toContain("모든 사이트가");
    expect(body).not.toMatch(/네 사이트|세 사이트/);
    expect(body).toContain("2026-12-23");
  });
});

describe("buildBody — 구글은 메일에 넣지 않는다", () => {
  // 구글은 조건을 검증 못 한 참고가만 내놓는다(sources/google.ts 상단 설명).
  // 메일은 "이 값으로 사라"는 문서다 — 검증 못 한 값이 한 줄이라도 섞이면
  // 사용자가 그 가격을 사러 갔다가 조건에 안 맞는 편을 사게 된다.
  const body = buildBody({
    best,
    prev: null,
    roundtripPrice: 2_338_900,
    perSource: { naver: 2_338_900, skyscanner: null, trip: null },
    failures: [],
    at: "2026-12-23T21:30:00+09:00",
  });

  it("사이트별 최저가 목록에 구글 줄이 없다", () => {
    expect(body).not.toContain("구글");
  });

  it("나머지 세 사이트는 그대로 들어간다", () => {
    expect(body).toContain("네이버 항공권");
    expect(body).toContain("스카이스캐너");
    expect(body).toContain("트립닷컴");
  });
});
