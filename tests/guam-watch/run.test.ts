import { describe, expect, it } from "vitest";
import { emptyHistory, recordRun, type History } from "../../app/guam-watch/lib/history";
import { runCheck, type RunDeps } from "../../app/guam-watch/lib/run";
import type {
  LegQuote,
  Quote,
  ReferenceSource,
  Source,
  SourceName,
} from "../../app/guam-watch/lib/types";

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
    const { d, sent, saved } = deps();
    await runCheck(d);
    expect(sent[0].subject).toContain("감시 시작");
    // 메일이 실제로 성공했으니 lastNotifiedPrice 가 이번 가격으로 채워진다
    expect(saved[0].lastNotifiedPrice).toBe(2_338_900);
  });

  it("역대 최저가보다 싸면 보낸다", async () => {
    const prior: History = {
      ...recordRun(emptyHistory(), {
        at: "2026-12-22T21:30:00+09:00",
        best: quote("naver", 2_410_000),
        perSource: {},
        failures: [],
        attempted: 1,
      }),
      // 이 prior 는 "2,410,000 이 이미 성공적으로 통보됐다"는 실제 상태를
      // 나타낸다 — 실제라면 run.ts 가 메일 성공 후 이 값을 채웠을 것이다.
      lastNotifiedPrice: 2_410_000,
    };
    const { d, sent, saved } = deps({ readHistory: () => prior });
    await runCheck(d);
    expect(sent[0].subject).toBe("[괌 항공권] 최저가 갱신 ₩2,338,900 (이전 ₩2,410,000)");
    expect(sent[0].subject).toContain("최저가 갱신");
    expect(saved[0].lastNotifiedPrice).toBe(2_338_900);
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
  // Task 18 Fix 1: 이전엔 메일이 실패하면 lowest 자체를 이전 값으로 롤백했다 —
  // "신기록 관측"과 "신기록 통보"를 구분하지 못해서, 실제로 더 싼 값을 봤다는
  // 사실 자체가 사라졌다(실 데이터에서 벌어진 일). 이제는 관측값(quote)은
  // 메일 성공 여부와 무관하게 그대로 두고, notified 만 false 로 남겨 다음 실행이
  // 재시도하게 한다. 아래 두 테스트는 그 변경 때문에 단언이 바뀌었다 —
  // "lowest 는 그대로다/null 로 남는다" → "lowest 는 관측값으로 전진하되 notified: false".
  it("메일이 실패해도 lowest 는 관측값으로 전진한다 — notified 만 false 로 남는다", async () => {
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
    // 관측된 진짜 최저가(2,338,900)로 전진한다 — 더 비싼 값(2,410,000)에 머무르지 않는다
    expect(saved[0].lowest?.quote.totalPrice).toBe(2_338_900);
    // 다만 메일이 안 갔으므로 아직 "통보되지 않음" 으로 남는다
    expect(saved[0].lowest?.notified).toBe(false);
  });

  it("첫 실행에서 메일이 실패해도 관측값은 남는다 — notified 만 false", async () => {
    const { d, saved } = deps({
      sendMail: async () => {
        throw new Error("EAUTH");
      },
    });
    await expect(runCheck(d)).rejects.toThrow("EAUTH");
    expect(saved).toHaveLength(1);
    expect(saved[0].runs).toHaveLength(1);
    expect(saved[0].lowest?.quote.totalPrice).toBe(2_338_900);
    expect(saved[0].lowest?.notified).toBe(false);
  });

  it("메일 실패로 notified:false 가 된 뒤, 다음 실행에서 더 싸지 않아도 재시도한다 — '이전' 은 마지막으로 실제 통보한 값이지 재시도 대상 자신이 아니다", async () => {
    // 실제로 벌어졌던 순서를 그대로 재현한다:
    // 1) 2,293,700 이 성공적으로 통보됐다(lastNotifiedPrice = 2,293,700).
    // 2) 15:28:01 에 2,245,100 을 봤는데 메일이 실패했다 — lowest 는 관측값으로
    //    전진하지만(notified:false) lastNotifiedPrice 는 그대로 2,293,700 이다.
    const pendingLowest = quote("naver", 2_245_100);
    const historyWithPending: History = {
      ...recordRun(emptyHistory(), {
        at: "2026-12-23T15:28:01+09:00",
        best: pendingLowest,
        perSource: {},
        failures: [],
        attempted: 1,
      }),
      lowest: { at: "2026-12-23T15:28:01+09:00", quote: pendingLowest, notified: false },
      lastNotifiedPrice: 2_293_700,
    };

    // 다음 실행(익일)은 2,247,800 을 본다 — 미통보 최저가(2,245,100)보다 비싸다
    const { d, sent, saved } = deps({
      readHistory: () => historyWithPending,
      sources: [fakeSource("naver", [quote("naver", 2_247_800)])],
    });
    await runCheck(d);

    // isNewLowest 만 봤다면 2,247,800 은 신기록이 아니라서 안 보냈을 것이다 —
    // 그러나 미통보 최저가가 남아 있으므로 그 값(2,245,100)을 재시도해서 보낸다
    expect(sent).toHaveLength(1);
    // 실제로 렌더링된 제목·본문을 직접 검증한다(설명이 아니라) — "이전" 은
    // lastNotifiedPrice(2,293,700)여야 한다. lowest.quote(2,245,100)를 "이전" 에
    // 쓰면 재시도 대상과 "이전" 이 같아져 "최저가 갱신 X (이전 X)" 라는
    // 자기모순 문구가 나온다 — 이게 바로 2차 리뷰가 지적한 결함이다.
    expect(sent[0].subject).toBe("[괌 항공권] 최저가 갱신 ₩2,245,100 (이전 ₩2,293,700)");
    expect(sent[0].body).toContain("이전 최저가보다 48,600원 내렸습니다.");
    // 이번 run 이 관측한 2,247,800 을 신기록인 양 알리거나, "이전과 같아서 0원
    // 내렸다" 는 자기모순 문구가 섞이면 안 된다
    expect(sent[0].subject).not.toContain("2,247,800");
    expect(sent[0].body).not.toContain("이전 최저가보다 0원 내렸습니다.");
    expect(sent[0].subject).not.toContain("(이전 ₩2,245,100)");
    // 메일이 성공했으니 이제 notified 가 true 로 바뀐다 — 값 자체(2,245,100)는 그대로다
    expect(saved[0].lowest?.quote.totalPrice).toBe(2_245_100);
    expect(saved[0].lowest?.notified).toBe(true);
    // 그리고 이번에 실제로 통보됐으니 lastNotifiedPrice 도 2,245,100 으로 갱신된다
    expect(saved[0].lastNotifiedPrice).toBe(2_245_100);
  });

  it("메일이 실패하면 lastNotifiedPrice 는 바뀌지 않는다 — 다음 재시도의 '이전' 이 틀어지면 안 된다", async () => {
    const prior = recordRun(emptyHistory(), {
      at: "2026-12-22T21:30:00+09:00",
      best: quote("naver", 2_410_000),
      perSource: {},
      failures: [],
      attempted: 1,
    });
    const priorWithNotified: History = { ...prior, lastNotifiedPrice: 2_410_000 };
    const { d, saved } = deps({
      readHistory: () => priorWithNotified,
      sendMail: async () => {
        throw new Error("EAUTH");
      },
    });
    await expect(runCheck(d)).rejects.toThrow("EAUTH");
    expect(saved[0].lastNotifiedPrice).toBe(2_410_000);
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

describe("runCheck — 편도 조회 결과 관측 가능성 (Task 18 Fix 2)", () => {
  // collectLegs 가 편도 조회 실패를 조용히 삼켜서, 왕복 결과만 보고는 "편도를
  // 조회했는데 왕복이 이겼다"와 "편도 조회가 터져서 못 봤다"를 구분할 수 없었다.
  // onewayCheck 필드와 실패 로그로 그 둘을 구분 가능하게 만든다.

  it("fetchLegQuotes 를 구현한 소스가 없으면 attempted:false 다", async () => {
    const { d, saved } = deps({ sources: [fakeSource("naver", [quote("naver", 2_338_900)])] });
    await runCheck(d);
    expect(saved[0].runs[0].onewayCheck?.attempted).toBe(false);
    expect(saved[0].runs[0].onewayCheck?.candidates).toBe(0);
    expect(saved[0].runs[0].onewayCheck?.failures).toEqual([]);
  });

  it("편도 조회가 성공해 후보가 생기면 attempted:true, candidates 가 그 수다", async () => {
    const source = fakeSourceWithLegs(
      "naver",
      [quote("naver", 2_200_000)],
      [legQuote("naver", "out", 1_121_600), legQuote("naver", "in", 1_123_500)],
    );
    const { d, saved } = deps({ sources: [source] });
    await runCheck(d);
    expect(saved[0].runs[0].onewayCheck?.attempted).toBe(true);
    expect(saved[0].runs[0].onewayCheck?.candidates).toBe(1);
    expect(saved[0].runs[0].onewayCheck?.failures).toEqual([]);
  });

  it("편도 조회가 실패하면 failures 에 소스 이름이 남고 로그 한 줄이 남는다", async () => {
    const source = brokenLegSource("naver", [quote("naver", 2_293_700)]);
    const { d, saved, logs } = deps({ sources: [source] });
    await runCheck(d);
    expect(saved[0].runs[0].onewayCheck?.attempted).toBe(true);
    expect(saved[0].runs[0].onewayCheck?.candidates).toBe(0);
    expect(saved[0].runs[0].onewayCheck?.failures).toEqual(["naver"]);
    // 로그에 소스 이름과 사유가 남아야 data/guam-check.log 로 전달된다
    expect(logs.some((l) => l.includes("naver") && l.includes("편도 조회 캡차"))).toBe(true);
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

// ── 참고가(구글) ─────────────────────────────────────────────
//
// 구글은 가는 편 목록 첫 화면까지만 열려서 왕복 조합을 검증할 수 없다
// (sources/google.ts 상단 설명). 그 값은 기록·화면에만 남고 최저가 판정과
// 메일에는 절대 끼면 안 된다 — 끼는 순간 실제로는 살 수 없는 가격을 알리게 된다.

function fakeReferenceSource(name: SourceName, totalPrice: number): ReferenceSource {
  return {
    name,
    fetchReference: async () => [
      {
        source: name,
        totalPrice,
        outbound: {
          carrier: "대한항공",
          departAt: "2027-02-23T09:50:00+09:00",
          arriveAt: "2027-02-23T14:05:00+09:00",
          stops: 0,
        },
        deepLink: "https://example.test/google",
      },
    ],
  };
}

function brokenReferenceSource(name: SourceName): ReferenceSource {
  return {
    name,
    fetchReference: async () => {
      throw new Error("사이트가 오류 응답을 반환했습니다");
    },
  };
}

describe("runCheck — 조건 미검증 참고가", () => {
  it("참고가를 기록에 남긴다", async () => {
    const { d, saved } = deps({ referenceSources: [fakeReferenceSource("google", 2_100_000)] });
    await runCheck(d);
    expect(saved[0].runs[0].reference?.prices).toEqual([
      expect.objectContaining({ source: "google", totalPrice: 2_100_000 }),
    ]);
  });

  it("참고가가 더 싸도 최저가로 삼지 않는다 — 오는 편 조건을 검증하지 못한 값이다", async () => {
    const { d, saved, sent } = deps({
      sources: [fakeSource("naver", [quote("naver", 2_338_900)])],
      referenceSources: [fakeReferenceSource("google", 1_000_000)],
    });
    await runCheck(d);
    expect(saved[0].runs[0].best?.totalPrice).toBe(2_338_900);
    expect(saved[0].lowest?.quote.totalPrice).toBe(2_338_900);
    expect(sent[0].body).not.toContain("1,000,000");
  });

  it("참고가를 사이트별 비교표(perSource)에 섞지 않는다", async () => {
    const { d, saved } = deps({ referenceSources: [fakeReferenceSource("google", 2_100_000)] });
    await runCheck(d);
    expect(saved[0].runs[0].perSource.google ?? null).toBeNull();
  });

  it("참고 소스가 실패해도 본 조회의 실패 목록·시도 수에 끼지 않는다", async () => {
    // 본 조회(네이버)는 멀쩡한데 참고 소스만 실패한 상황. 여기서 참고 실패가
    // failures 에 섞이면 "일부 사이트 조회 실패" 라고 화면·메일이 말하게 된다
    const { d, saved } = deps({ referenceSources: [brokenReferenceSource("google")] });
    await runCheck(d);
    expect(saved[0].runs[0].failures).toEqual([]);
    expect(saved[0].runs[0].attempted).toBe(1);
    expect(saved[0].runs[0].reference?.failures).toEqual(["google"]);
  });

  it("본 조회가 전부 실패했는데 참고 소스가 성공해도 '조회 깨짐' 판정은 그대로다", async () => {
    // 참고가는 조회 성공의 증거가 될 수 없다 — 그걸로 깨짐 판정을 덮으면
    // 실제로는 아무 가격도 못 받는 상태가 조용히 묻힌다
    const { d, saved } = deps({
      sources: [brokenSource("naver")],
      referenceSources: [fakeReferenceSource("google", 2_100_000)],
    });
    await runCheck(d);
    expect(saved[0].runs[0].failures).toEqual(["naver"]);
    expect(saved[0].consecutiveTotalFailures).toBe(1);
  });

  it("참고 소스가 없으면 기록에 참고가 칸을 만들지 않는다 — 없는 걸 있는 척하지 않는다", async () => {
    const { d, saved } = deps();
    await runCheck(d);
    expect(saved[0].runs[0].reference).toBeUndefined();
  });
});
