import { describe, expect, it } from "vitest";
import { emptyHistory, recordRun, type History } from "../../app/guam-watch/lib/history";
import { summarize } from "../../app/guam-watch/lib/summary";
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
