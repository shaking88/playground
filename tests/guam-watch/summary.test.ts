import { describe, expect, it } from "vitest";
import { emptyHistory, recordRun, type History } from "../../app/guam-watch/lib/history";
import {
  buySignal,
  headlineState,
  observedLowest,
  structureLine,
  summarize,
} from "../../app/guam-watch/lib/summary";
import type { Quote } from "../../app/guam-watch/lib/types";

/** 왕복 1장 Quote. oneways 로 만들고 싶으면 opts 로 덮어쓴다 */
function quote(totalPrice: number, opts: Partial<Quote> = {}): Quote {
  return {
    source: "naver",
    structure: "roundtrip",
    totalPrice,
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
    ...opts,
  };
}

function withRuns(...runs: [string, Quote | null][]): History {
  return runs.reduce<History>(
    (h, [at, best]) =>
      recordRun(h, {
        at,
        best,
        perSource: { naver: best?.totalPrice ?? null },
        failures: [],
        attempted: 1,
      }),
    emptyHistory(),
  );
}

describe("summarize", () => {
  it("빈 기록은 빈 목록", () => {
    expect(summarize(emptyHistory())).toEqual([]);
  });

  it("하루에 두 번 돈 것을 하루로 묶고 그날 최저가를 남긴다", () => {
    const out = summarize(
      withRuns(
        ["2026-12-23T09:30:00+09:00", quote(2_400_000)],
        ["2026-12-23T21:30:00+09:00", quote(2_338_900)],
      ),
    );
    expect(out).toHaveLength(1);
    expect(out[0].date).toBe("2026-12-23");
    expect(out[0].lowest).toBe(2_338_900);
    expect(out[0].runCount).toBe(2);
  });

  it("날짜 오름차순으로 내놓는다", () => {
    const out = summarize(
      withRuns(
        ["2026-12-24T09:30:00+09:00", quote(2_300_000)],
        ["2026-12-23T09:30:00+09:00", quote(2_400_000)],
      ),
    );
    expect(out.map((d) => d.date)).toEqual(["2026-12-23", "2026-12-24"]);
  });

  it("조건에 맞는 편이 0건이던 날은 lowest 가 null 이고 표시용으로 남는다", () => {
    const out = summarize(withRuns(["2026-12-23T09:30:00+09:00", null]));
    expect(out[0].lowest).toBeNull();
    expect(out[0].emptyRuns).toBe(1);
    expect(out[0].lowestStructure).toBeNull();
  });

  // 편도 2장 비교(Task 15·16)가 왕복보다 싸게 나올 수 있다. 그날의 최저가가
  // 어느 구조로 산 가격인지 모르면 사용자가 왕복을 결제해 더 비싸게 산다 —
  // 역대 최저가와 똑같은 문제라 날짜별 표에서도 구조를 들고 있어야 한다.
  it("그날 최저가가 편도 2장 조합이면 structure 를 oneways 로 남긴다", () => {
    const out = summarize(
      withRuns([
        "2026-12-23T15:28:01+09:00",
        quote(2_245_100, {
          structure: "oneways",
          legPrices: { out: 1_121_600, in: 1_123_500 },
        }),
      ]),
    );
    expect(out[0].lowestStructure).toBe("oneways");
  });

  it("같은 날 왕복이 더 비싸고 편도 2장이 더 싸면, 더 싼 쪽의 structure 를 남긴다", () => {
    const out = summarize(
      withRuns(
        ["2026-12-23T13:00:00+09:00", quote(2_293_700, { structure: "roundtrip" })],
        [
          "2026-12-23T15:28:01+09:00",
          quote(2_245_100, {
            structure: "oneways",
            legPrices: { out: 1_121_600, in: 1_123_500 },
          }),
        ],
      ),
    );
    expect(out[0].lowest).toBe(2_245_100);
    expect(out[0].lowestStructure).toBe("oneways");
  });
});

describe("observedLowest", () => {
  it("빈 기록은 null", () => {
    expect(observedLowest(emptyHistory())).toBeNull();
  });

  it("run 들 중 진짜 최저가를 날짜와 무관하게 돌려준다", () => {
    const h = withRuns(
      ["2026-12-23T13:00:00+09:00", quote(2_293_700)],
      ["2026-12-24T09:00:00+09:00", quote(2_245_100, { structure: "oneways", legPrices: { out: 1_121_600, in: 1_123_500 } })],
    );
    const out = observedLowest(h);
    expect(out?.quote.totalPrice).toBe(2_245_100);
    expect(out?.quote.structure).toBe("oneways");
  });

  it("조건에 맞는 편이 한 번도 없었으면 null", () => {
    expect(observedLowest(withRuns(["2026-12-23T13:00:00+09:00", null]))).toBeNull();
  });
});

describe("headlineState", () => {
  it("조건에 맞는 편을 한 번도 못 찾았으면 none", () => {
    expect(headlineState(emptyHistory())).toEqual({ kind: "none" });
  });

  it("history.lowest 가 있으면 confirmed — 알림 메일이 실제로 나간 값이다", () => {
    const h = withRuns(["2026-12-23T13:00:00+09:00", quote(2_293_700)]);
    const out = headlineState(h);
    expect(out.kind).toBe("confirmed");
  });

  // Task 18(e58c445)로 history 모델이 바뀌었다 — recordRun 은 이제 더 싼 값을
  // 찾으면 메일 성공 여부와 무관하게 h.lowest 를 즉시(낙관적으로) 채우고,
  // run.ts 가 실제 메일 결과에 따라 notified 만 true/false 로 보정한다(quote
  // 자체는 건드리지 않는다). 즉 "h.lowest 가 비어 있다(null)"는 이제 더 싼 값을
  // 찾고도 메일이 안 나간 상태를 뜻하지 않는다 — 그 상태는 notified:false 로
  // 나타난다. h.lowest 존재 여부만으로 confirmed 를 판정하면, 메일이 매번
  // 실패하는 상황에서도 영원히 confirmed 가 나와버린다(진짜 회귀 — 이걸
  // 잡으려고 이 테스트를 다시 쓴다).
  it("notified:false 면 h.lowest 가 있어도(새 모델) unconfirmed", () => {
    const found = withRuns([
      "2026-12-23T15:28:01+09:00",
      quote(2_245_100, { structure: "oneways", legPrices: { out: 1_121_600, in: 1_123_500 } }),
    ]);
    // 메일 발송 실패를 흉내낸다: run.ts 가 notified 를 false 로 보정한 상태 —
    // quote 는 그대로 남아 있다(Task 18 Fix 1).
    const h: History = {
      ...found,
      lowest: found.lowest ? { ...found.lowest, notified: false } : null,
    };

    const out = headlineState(h);
    expect(out.kind).toBe("unconfirmed");
    if (out.kind !== "unconfirmed") throw new Error("unreachable");
    expect(out.sighting.quote.totalPrice).toBe(2_245_100);
    expect(out.sighting.quote.structure).toBe("oneways");
  });

  it("notified:true 인 h.lowest 는 confirmed", () => {
    const h = withRuns(["2026-12-23T13:00:00+09:00", quote(2_293_700)]);
    expect(h.lowest?.notified).toBe(true); // recordRun 의 기본 낙관값 확인
    expect(headlineState(h).kind).toBe("confirmed");
  });
});

describe("structureLine", () => {
  it("왕복 1장이면 그렇게 말한다", () => {
    expect(structureLine(quote(2_293_700, { structure: "roundtrip" }))).toBe("왕복 1장");
  });

  it("편도 2장이고 legPrices 가 있으면 내역을 덧붙인다", () => {
    const line = structureLine(
      quote(2_245_100, { structure: "oneways", legPrices: { out: 1_121_600, in: 1_123_500 } }),
    );
    expect(line).toContain("편도 2장");
    expect(line).toContain("₩1,121,600");
    expect(line).toContain("₩1,123,500");
  });

  // legPrices 는 optional 이다. 없다고 "왕복 1장"으로 떨어지면, 편도 2장
  // 가격을 왕복으로 안내하는 — 이 기능 전체가 막으려는 바로 그 실수가 된다.
  // structure 라벨은 legPrices 유무가 아니라 structure 필드에서만 와야 한다.
  it("편도 2장인데 legPrices 가 없어도 왕복이라고 하지 않는다", () => {
    const line = structureLine(quote(2_245_100, { structure: "oneways", legPrices: undefined }));
    expect(line).toContain("편도 2장");
    expect(line).not.toContain("왕복");
  });
});

describe("buySignal", () => {
  it("기록이 없으면 신호 없음", () => {
    expect(buySignal(emptyHistory())).toBeNull();
  });

  it("최신 조회가 조건 충족 0건이면 신호 없음", () => {
    const h = withRuns(
      ["2026-12-28T09:30:00+09:00", quote(2_245_100)],
      ["2026-12-29T09:30:00+09:00", null],
    );
    expect(buySignal(h)).toBeNull();
  });

  it("현재가 역대 최저가보다 비싸면 신호 없음", () => {
    const h = withRuns(
      ["2026-12-28T09:30:00+09:00", quote(2_244_200)],
      ["2026-12-29T09:30:00+09:00", quote(2_245_100)],
    );
    expect(buySignal(h)).toBeNull();
  });

  it("첫 조회도 신기록이다", () => {
    const signal = buySignal(withRuns(["2026-12-29T09:30:00+09:00", quote(2_245_100)]));
    expect(signal?.isNewRecord).toBe(true);
    expect(signal?.since).toBe("2026-12-29T09:30:00+09:00");
    expect(signal?.quote.totalPrice).toBe(2_245_100);
  });

  it("이번 조회가 더 싸면 신기록", () => {
    const signal = buySignal(
      withRuns(
        ["2026-12-27T09:30:00+09:00", quote(2_248_700)],
        ["2026-12-28T09:30:00+09:00", quote(2_245_100)],
        ["2026-12-29T09:12:00+09:00", quote(2_244_200)],
      ),
    );
    expect(signal?.isNewRecord).toBe(true);
    expect(signal?.at).toBe("2026-12-29T09:12:00+09:00");
    expect(signal?.since).toBe("2026-12-29T09:12:00+09:00");
  });

  it("역대 최저가와 동률이면 신기록이 아니고, 처음 도달한 시각을 알려준다", () => {
    const signal = buySignal(
      withRuns(
        ["2026-12-27T09:30:00+09:00", quote(2_248_700)],
        ["2026-12-28T09:30:00+09:00", quote(2_244_200)],
        ["2026-12-29T09:30:00+09:00", quote(2_244_200)],
      ),
    );
    expect(signal?.isNewRecord).toBe(false);
    expect(signal?.at).toBe("2026-12-29T09:30:00+09:00");
    expect(signal?.since).toBe("2026-12-28T09:30:00+09:00");
  });

  it("같은 날 두 번 돌아 둘 다 최저가면 since 는 그날 첫 조회", () => {
    const signal = buySignal(
      withRuns(
        ["2026-12-28T09:30:00+09:00", quote(2_245_100)],
        ["2026-12-29T09:12:00+09:00", quote(2_244_200)],
        ["2026-12-29T09:45:00+09:00", quote(2_244_200)],
      ),
    );
    expect(signal?.isNewRecord).toBe(false);
    expect(signal?.since).toBe("2026-12-29T09:12:00+09:00");
  });

  it("중간에 조회 실패가 끼어도 최저가 판정에 영향이 없다", () => {
    const signal = buySignal(
      withRuns(
        ["2026-12-27T09:30:00+09:00", quote(2_244_200)],
        ["2026-12-28T09:30:00+09:00", null],
        ["2026-12-29T09:30:00+09:00", quote(2_244_200)],
      ),
    );
    expect(signal?.isNewRecord).toBe(false);
    expect(signal?.since).toBe("2026-12-27T09:30:00+09:00");
  });

  it("메일 발송 실패로 확정 전이어도 신호는 뜬다 — 가격은 실제로 관측한 값이다", () => {
    const h = withRuns(["2026-12-29T09:30:00+09:00", quote(2_244_200)]);
    const unnotified: History = { ...h, lowest: { ...h.lowest!, notified: false } };
    expect(buySignal(unnotified)?.quote.totalPrice).toBe(2_244_200);
  });
});
