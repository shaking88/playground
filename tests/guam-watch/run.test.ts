import { describe, expect, it } from "vitest";
import { emptyHistory, recordRun, type History } from "../../app/guam-watch/lib/history";
import { runCheck, type RunDeps } from "../../app/guam-watch/lib/run";
import type { LegQuote, Quote, Source, SourceName } from "../../app/guam-watch/lib/types";

function quote(source: SourceName, totalPrice: number, ok = true): Quote {
  return {
    source,
    structure: "roundtrip",
    totalPrice,
    outbound: {
      carrier: "대한항공",
      // ok=false 면 06:30 출발 — 시각 조건에서 걸러진다
      departAt: ok ? "2027-02-23T09:50:00+09:00" : "2027-02-23T06:30:00+09:00",
      arriveAt: "2027-02-23T14:05:00+09:00",
      stops: 0,
    },
    inbound: {
      carrier: "대한항공",
      departAt: "2027-02-28T15:50:00+09:00",
      arriveAt: "2027-02-28T20:40:00+09:00",
      stops: 0,
    },
  };
}

function fakeSource(name: SourceName, quotes: Quote[]): Source {
  return { name, fetchQuotes: async () => quotes };
}

/** 편도 한 장 픽스처. ok=false 면 06:30 출발 — quote() 와 같은 이유로 시각 조건에서 걸러진다 */
function legQuote(source: SourceName, direction: "out" | "in", totalPrice: number, ok = true): LegQuote {
  const departAt =
    direction === "out"
      ? ok
        ? "2027-02-23T09:50:00+09:00"
        : "2027-02-23T06:30:00+09:00"
      : ok
        ? "2027-02-28T15:50:00+09:00"
        : "2027-02-28T06:30:00+09:00";
  const arriveAt = direction === "out" ? "2027-02-23T14:05:00+09:00" : "2027-02-28T20:40:00+09:00";
  return {
    source,
    direction,
    totalPrice,
    leg: { carrier: "대한항공", departAt, arriveAt, stops: 0 },
  };
}

/** 왕복과 편도를 둘 다 내놓는 소스. legs 는 fetchLegQuotes 가 방향별로 걸러 돌려준다 */
function fakeSourceWithLegs(name: SourceName, quotes: Quote[], legs: LegQuote[]): Source {
  return {
    name,
    fetchQuotes: async () => quotes,
    fetchLegQuotes: async (_q, direction) => legs.filter((l) => l.direction === direction),
  };
}

function brokenLegSource(name: SourceName, quotes: Quote[]): Source {
  return {
    name,
    fetchQuotes: async () => quotes,
    fetchLegQuotes: async () => {
      throw new Error("편도 조회 캡차");
    },
  };
}

function brokenSource(name: SourceName): Source {
  return {
    name,
    fetchQuotes: async () => {
      throw new Error("캡차");
    },
  };
}

interface Sent {
  subject: string;
  body: string;
}

function deps(over: Partial<RunDeps> = {}): { d: RunDeps; sent: Sent[]; saved: History[]; logs: string[] } {
  const sent: Sent[] = [];
  const saved: History[] = [];
  const logs: string[] = [];
  const d: RunDeps = {
    sources: [fakeSource("naver", [quote("naver", 2_338_900)])],
    now: () => new Date("2026-12-23T21:30:00+09:00"),
    readHistory: () => emptyHistory(),
    writeHistory: (h) => void saved.push(h),
    sendMail: async (subject, body) => void sent.push({ subject, body }),
    log: (m) => void logs.push(m),
    ...over,
  };
  return { d, sent, saved, logs };
}

describe("runCheck — 감시 종료일", () => {
  it("종료일을 지나면 아무것도 하지 않는다", async () => {
    const { d, sent, saved } = deps({ now: () => new Date("2027-02-09T09:30:00+09:00") });
    await runCheck(d);
    expect(sent).toHaveLength(0);
    expect(saved).toHaveLength(0);
  });

  it("종료일 당일은 아직 돈다", async () => {
    const { d, sent } = deps({ now: () => new Date("2027-02-08T09:30:00+09:00") });
    await runCheck(d);
    expect(sent).toHaveLength(1);
  });
});

describe("runCheck — 메일 발송 조건", () => {
  it("첫 실행은 기준점이므로 보낸다", async () => {
    const { d, sent } = deps();
    await runCheck(d);
    expect(sent[0].subject).toContain("감시 시작");
  });

  it("역대 최저가보다 싸면 보낸다", async () => {
    const prior = recordRun(emptyHistory(), {
      at: "2026-12-22T21:30:00+09:00",
      best: quote("naver", 2_410_000),
      perSource: {},
      failures: [],
      attempted: 1,
    });
    const { d, sent } = deps({ readHistory: () => prior });
    await runCheck(d);
    expect(sent[0].subject).toContain("최저가 갱신");
  });

  it("더 싸지 않으면 보내지 않지만 기록은 남긴다", async () => {
    const prior = recordRun(emptyHistory(), {
      at: "2026-12-22T21:30:00+09:00",
      best: quote("naver", 2_100_000),
      perSource: {},
      failures: [],
      attempted: 1,
    });
    const { d, sent, saved } = deps({ readHistory: () => prior });
    await runCheck(d);
    expect(sent).toHaveLength(0);
    expect(saved[0].runs).toHaveLength(2);
  });

  it("조건에 맞는 편이 0건이면 보내지 않는다", async () => {
    const { d, sent, saved } = deps({
      sources: [fakeSource("naver", [quote("naver", 2_000_000, false)])],
    });
    await runCheck(d);
    expect(sent).toHaveLength(0);
    expect(saved[0].runs[0].best).toBeNull();
  });
});

describe("runCheck — 소스 실패", () => {
  it("한 소스가 터져도 나머지로 진행한다", async () => {
    const { d, sent, saved } = deps({
      sources: [brokenSource("trip"), fakeSource("naver", [quote("naver", 2_338_900)])],
    });
    await runCheck(d);
    expect(sent).toHaveLength(1);
    expect(saved[0].runs[0].failures).toEqual(["trip"]);
  });

  it("실패한 소스를 메일 본문에 적는다", async () => {
    const { d, sent } = deps({
      sources: [brokenSource("trip"), fakeSource("naver", [quote("naver", 2_338_900)])],
    });
    await runCheck(d);
    expect(sent[0].body).toContain("조회 실패");
  });

  it("전부 실패하면 메일을 보내지 않는다", async () => {
    const { d, sent, saved } = deps({
      sources: [brokenSource("naver"), brokenSource("skyscanner"), brokenSource("trip"), brokenSource("google")],
    });
    await runCheck(d);
    expect(sent).toHaveLength(0);
    expect(saved[0].consecutiveTotalFailures).toBe(1);
  });
});

describe("runCheck — 조회가 깨졌을 때", () => {
  const allBroken: Source[] = [
    brokenSource("naver"),
    brokenSource("skyscanner"),
    brokenSource("trip"),
    brokenSource("google"),
  ];

  function historyWithFailures(n: number): History {
    return { ...emptyHistory(), consecutiveTotalFailures: n };
  }

  it("전부 실패 3회째에 경고를 한 번 보낸다", async () => {
    const { d, sent, saved } = deps({ sources: allBroken, readHistory: () => historyWithFailures(2) });
    await runCheck(d);
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe("[괌 항공권] 조회가 깨졌습니다");
    expect(saved[0].brokenNotifiedAt).toBe("2026-12-23T21:30:00+09:00");
  });

  it("이미 경고를 보냈으면 또 보내지 않는다", async () => {
    const { d, sent } = deps({
      sources: allBroken,
      readHistory: () => ({ ...historyWithFailures(5), brokenNotifiedAt: "2026-12-22T21:30:00+09:00" }),
    });
    await runCheck(d);
    expect(sent).toHaveLength(0);
  });

  it("복구되면 경고 기록이 지워져 다음에 또 알릴 수 있다", async () => {
    const { d, saved } = deps({
      readHistory: () => ({ ...historyWithFailures(5), brokenNotifiedAt: "2026-12-22T21:30:00+09:00" }),
    });
    await runCheck(d);
    expect(saved[0].brokenNotifiedAt).toBeUndefined();
    expect(saved[0].consecutiveTotalFailures).toBe(0);
  });

  it("깨짐 경고 메일 발송이 실패해도 기록은 남기고 brokenNotifiedAt 은 찍지 않는다", async () => {
    const { d, saved } = deps({
      sources: allBroken,
      readHistory: () => historyWithFailures(2),
      sendMail: async () => {
        throw new Error("EAUTH");
      },
    });
    await expect(runCheck(d)).rejects.toThrow("EAUTH");
    expect(saved).toHaveLength(1);
    expect(saved[0].runs).toHaveLength(1);
    expect(saved[0].brokenNotifiedAt).toBeUndefined();
    // consecutiveTotalFailures 는 메일과 무관하게 조회 실패 자체로 올라간다
    expect(saved[0].consecutiveTotalFailures).toBe(3);
  });
});

describe("runCheck — 가격 메일 발송 실패", () => {
  it("메일이 실패해도 기록은 남기되 lowest 는 갱신하지 않는다", async () => {
    const prior = recordRun(emptyHistory(), {
      at: "2026-12-22T21:30:00+09:00",
      best: quote("naver", 2_410_000),
      perSource: {},
      failures: [],
      attempted: 1,
    });
    const { d, saved } = deps({
      readHistory: () => prior,
      sendMail: async () => {
        throw new Error("EAUTH");
      },
    });
    await expect(runCheck(d)).rejects.toThrow("EAUTH");
    // run 은 기록됐다 — 가격이 발견된 사실 자체는 잃어버리지 않는다
    expect(saved).toHaveLength(1);
    expect(saved[0].runs).toHaveLength(2);
    expect(saved[0].runs[1].best?.totalPrice).toBe(2_338_900);
    // 하지만 메일이 안 갔으므로 역대 최저가는 그대로다 — 다음 실행이 다시 "신기록"으로 재시도한다
    expect(saved[0].lowest?.quote.totalPrice).toBe(2_410_000);
  });

  it("첫 실행에서 메일이 실패해도 lowest 는 null 로 남는다", async () => {
    const { d, saved } = deps({
      sendMail: async () => {
        throw new Error("EAUTH");
      },
    });
    await expect(runCheck(d)).rejects.toThrow("EAUTH");
    expect(saved).toHaveLength(1);
    expect(saved[0].runs).toHaveLength(1);
    expect(saved[0].lowest).toBeNull();
  });
});

describe("runCheck — 편도 2장 비교", () => {
  it("편도 합이 왕복보다 싸면 최저가가 편도 조합이 되고 structure 가 oneways 다", async () => {
    const source = fakeSourceWithLegs(
      "naver",
      [quote("naver", 2_293_700)],
      [legQuote("naver", "out", 1_121_600), legQuote("naver", "in", 1_123_500)],
    );
    const { d, saved } = deps({ sources: [source] });
    await runCheck(d);
    const best = saved[0].runs[0].best;
    expect(best?.structure).toBe("oneways");
    expect(best?.totalPrice).toBe(2_245_100);
  });

  it("왕복이 더 싸면 structure 가 roundtrip 그대로다", async () => {
    const source = fakeSourceWithLegs(
      "naver",
      [quote("naver", 2_200_000)],
      [legQuote("naver", "out", 1_121_600), legQuote("naver", "in", 1_123_500)],
    );
    const { d, saved } = deps({ sources: [source] });
    await runCheck(d);
    const best = saved[0].runs[0].best;
    expect(best?.structure).toBe("roundtrip");
    expect(best?.totalPrice).toBe(2_200_000);
  });

  it("한쪽 방향만 조건을 통과하면 편도 조합을 만들지 않는다", async () => {
    const source = fakeSourceWithLegs(
      "naver",
      [quote("naver", 2_293_700)],
      [legQuote("naver", "out", 1_121_600), legQuote("naver", "in", 1_123_500, false)],
    );
    const { d, saved } = deps({ sources: [source] });
    await runCheck(d);
    const best = saved[0].runs[0].best;
    expect(best?.structure).toBe("roundtrip");
    expect(best?.totalPrice).toBe(2_293_700);
  });

  it("편도 조회가 실패해도 왕복 결과로 진행한다", async () => {
    const source = brokenLegSource("naver", [quote("naver", 2_293_700)]);
    const { d, sent, saved } = deps({ sources: [source] });
    await runCheck(d);
    expect(sent).toHaveLength(1);
    const best = saved[0].runs[0].best;
    expect(best?.structure).toBe("roundtrip");
    expect(best?.totalPrice).toBe(2_293_700);
  });

  it("합성된 편도 Quote 의 totalPrice 가 두 편도 합과 정확히 같다", async () => {
    const source = fakeSourceWithLegs(
      "naver",
      [quote("naver", 2_293_700)],
      [legQuote("naver", "out", 1_121_600), legQuote("naver", "in", 1_123_500)],
    );
    const { d, saved } = deps({ sources: [source] });
    await runCheck(d);
    const best = saved[0].runs[0].best;
    expect(best?.totalPrice).toBe(1_121_600 + 1_123_500);
    expect(best?.legPrices).toEqual({ out: 1_121_600, in: 1_123_500 });
  });
});

describe("runCheck — perSource 는 소스별 진짜 최저가다 (왕복·편도 중 더 싼 쪽)", () => {
  // Task 16 리뷰에서 지적된 결함: perSource 가 왕복만 보고 있어서, 메일 헤드라인은
  // 편도 조합 가격(더 쌈)을 말하는데 표는 같은 소스를 더 비싼 왕복 가격으로 적어
  // "같은 소스인데 가격이 다른" 모순이 생겼다. perSource 는 왕복 Quote[]·편도
  // Quote[] 를 합친 전체에서 소스별 최저가를 뽑아야 모순이 없다.

  it("편도 조합이 왕복보다 싼 소스는 perSource 에 편도 합계가 찍힌다", async () => {
    const naver = fakeSourceWithLegs(
      "naver",
      [quote("naver", 2_293_700)],
      [legQuote("naver", "out", 1_121_600), legQuote("naver", "in", 1_123_500)],
    );
    const { d, saved } = deps({ sources: [naver] });
    await runCheck(d);
    // 편도 합(2,245,100)이 왕복(2,293,700)보다 싸므로 표에도 이 값이 찍혀야
    // 헤드라인(최저가 2,245,100)과 모순이 없다
    expect(saved[0].runs[0].perSource.naver).toBe(1_121_600 + 1_123_500);
  });

  it("편도 조회를 안 하는(왕복만 있는) 소스는 기존처럼 왕복 최저가 그대로다", async () => {
    const skyscanner = fakeSource("skyscanner", [quote("skyscanner", 2_338_900)]);
    const { d, saved } = deps({ sources: [skyscanner] });
    await runCheck(d);
    expect(saved[0].runs[0].perSource.skyscanner).toBe(2_338_900);
  });

  it("같은 소스에 왕복·편도가 둘 다 있어도 왕복이 더 싸면 왕복 최저가를 보여준다", async () => {
    const naver = fakeSourceWithLegs(
      "naver",
      [quote("naver", 2_200_000)],
      [legQuote("naver", "out", 1_121_600), legQuote("naver", "in", 1_123_500)],
    );
    const { d, saved } = deps({ sources: [naver] });
    await runCheck(d);
    expect(saved[0].runs[0].perSource.naver).toBe(2_200_000);
  });

  it("조회가 실패한 소스는 여전히 실패로 남지, 가격으로 나타나지 않는다", async () => {
    const { d, saved } = deps({
      sources: [brokenSource("trip"), fakeSource("naver", [quote("naver", 2_338_900)])],
    });
    await runCheck(d);
    expect(saved[0].runs[0].failures).toEqual(["trip"]);
    expect(saved[0].runs[0].perSource.trip).toBeNull();
  });
});
