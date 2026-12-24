import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  emptyHistory,
  isNewLowest,
  readHistory,
  recordRun,
  writeHistory,
  type History,
  type RunRecord,
} from "../../app/guam-watch/lib/history";
import type { Quote } from "../../app/guam-watch/lib/types";

function quote(totalPrice: number): Quote {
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
  };
}

function run(
  at: string,
  best: Quote | null,
  failures: RunRecord["failures"] = [],
  attempted = 4,
): RunRecord {
  return {
    at,
    best,
    perSource: { naver: best?.totalPrice ?? null, skyscanner: null, trip: null, google: null },
    failures,
    attempted,
  };
}

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "guam-watch-"));
  path = join(dir, "history.json");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("readHistory", () => {
  it("파일이 없으면 빈 기록으로 시작한다", () => {
    expect(readHistory(path)).toEqual(emptyHistory());
  });

  it("JSON 이 깨져 있어도 빈 기록으로 시작한다", () => {
    writeFileSync(path, "{ 망가진", "utf8");
    expect(readHistory(path)).toEqual(emptyHistory());
  });

  it("깨진 JSON 파일을 .corrupt-* 로 옮기고 복구한다", () => {
    const corrupted = "{ 망가진 JSON";
    writeFileSync(path, corrupted, "utf8");
    expect(readHistory(path)).toEqual(emptyHistory());
    // .corrupt-* 파일이 생성되고 원본 내용을 보존한다
    const files = require("node:fs").readdirSync(dir);
    const corruptFile = files.find((f: string) => f.startsWith("history.json.corrupt-"));
    expect(corruptFile).toBeDefined();
    if (corruptFile) {
      const preservedContent = readFileSync(join(dir, corruptFile), "utf8");
      expect(preservedContent).toBe(corrupted);
    }
  });

  it("쓴 것을 그대로 읽어온다", () => {
    const h = recordRun(emptyHistory(), run("2026-12-23T21:30:00+09:00", quote(2_338_900)));
    writeHistory(path, h);
    expect(readHistory(path)).toEqual(h);
  });

  it("없는 디렉터리에도 쓸 수 있다", () => {
    const deep = join(dir, "nested", "history.json");
    writeHistory(deep, emptyHistory());
    expect(readHistory(deep)).toEqual(emptyHistory());
  });

  it("structure 없는 옛 기록을 읽으면 roundtrip 으로 채운다 — 쓰기는 늘 명시한다", () => {
    // data/guam-history.json 에 Task 15 이전에 쌓인 실제 기록이 이 모양이다.
    // 새로 만드는 Quote 는 항상 structure 를 명시해야 하므로, 이건 읽기 경로의
    // 하위 호환이지 타입에 기본값을 주는 게 아니다.
    const legacy = {
      runs: [
        {
          at: "2026-12-23T12:28:37+09:00",
          best: {
            source: "naver",
            totalPrice: 2_316_900,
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
          },
          perSource: { naver: 2_316_900, skyscanner: null, trip: null, google: null },
          failures: [],
          attempted: 1,
        },
      ],
      lowest: {
        at: "2026-12-23T12:28:37+09:00",
        quote: {
          source: "naver",
          totalPrice: 2_316_900,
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
        },
      },
      consecutiveTotalFailures: 0,
    };
    writeFileSync(path, JSON.stringify(legacy), "utf8");
    const h = readHistory(path);
    expect(h.runs[0].best?.structure).toBe("roundtrip");
    expect(h.lowest?.quote.structure).toBe("roundtrip");
  });

  it("notified 필드 없는 옛 lowest 기록을 읽으면 true 로 채운다", () => {
    // Task 18 이전엔 메일 실패시 lowest 자체를 롤백했으므로, 디스크에 남은 lowest 는
    // 항상 "실제로 메일이 간" 값이었다. 기본값을 false 로 두면 배포 직후 첫 실행마다
    // 이미 알린 값을 다시 메일로 보내는 중복 알림(스퓨리어스 알림)이 생긴다.
    // true 가 과거 기록과 맞고 안전한 기본값이다.
    const legacy = {
      runs: [],
      lowest: {
        at: "2026-12-23T12:28:37+09:00",
        quote: {
          source: "naver",
          structure: "roundtrip",
          totalPrice: 2_316_900,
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
        },
        // notified 필드가 아예 없다 — Task 18 이전 기록
      },
      consecutiveTotalFailures: 0,
    };
    writeFileSync(path, JSON.stringify(legacy), "utf8");
    const h = readHistory(path);
    expect(h.lowest?.notified).toBe(true);
  });

  // Task 18 Finding 1 (2차 리뷰): "이전 최저가" 는 "지금까지 본 가장 싼 값"
  // (lowest.quote) 이 아니라 "마지막으로 실제 통보한 값"이어야 한다 — 재시도
  // 때 이 둘이 같아지면 "최저가 갱신 X (이전 X)" 라는 자기모순 메일이 나간다.
  // History.lastNotifiedPrice 가 그 값을 따로 들고, 과거 기록(이 필드가 없는)엔
  // lowest.notified 를 기준으로 안전하게 역산해 채운다.
  describe("lastNotifiedPrice 백필", () => {
    it("lowest.notified 가 true 면(확정된 값) 그 가격을 lastNotifiedPrice 로 채운다", () => {
      // notified 가 true 라는 것 자체가 "이 값이 마지막으로 통보된 값" 이라는 뜻이다
      const legacy = {
        runs: [],
        lowest: { at: "2026-12-23T12:28:37+09:00", quote: quote(2_316_900), notified: true },
        consecutiveTotalFailures: 0,
      };
      writeFileSync(path, JSON.stringify(legacy), "utf8");
      expect(readHistory(path).lastNotifiedPrice).toBe(2_316_900);
    });

    it("lowest.notified 가 없는(Task 18 이전) 기록도 true 로 백필되므로 그 가격을 쓴다", () => {
      const legacy = {
        runs: [],
        lowest: { at: "2026-12-23T12:28:37+09:00", quote: quote(2_316_900) },
        consecutiveTotalFailures: 0,
      };
      writeFileSync(path, JSON.stringify(legacy), "utf8");
      expect(readHistory(path).lastNotifiedPrice).toBe(2_316_900);
    });

    it("lowest.notified 가 false(미통보 대기 중)면 마지막으로 통보한 값을 알 길이 없으므로 null 이다", () => {
      // 이 필드가 생기기 전엔 "마지막 통보 가격"을 따로 기록하지 않았다 — 거짓으로
      // 채우면(예: lowest.quote 를 그대로 쓰면) 자기모순 메일이 재발한다. null 이
      // 정직하고 안전한 기본값이다 — 이러면 재시도 메일은 "이전" 비교 없이 나간다.
      const legacy = {
        runs: [],
        lowest: { at: "2026-12-23T15:28:01+09:00", quote: quote(2_245_100), notified: false },
        consecutiveTotalFailures: 0,
      };
      writeFileSync(path, JSON.stringify(legacy), "utf8");
      expect(readHistory(path).lastNotifiedPrice).toBeNull();
    });

    it("lowest 자체가 없으면 lastNotifiedPrice 도 null 이다", () => {
      expect(readHistory(path).lastNotifiedPrice).toBeNull();
    });

    it("lastNotifiedPrice 가 이미 기록돼 있으면 그대로 읽는다", () => {
      const current = {
        runs: [],
        lowest: { at: "2026-12-23T15:28:01+09:00", quote: quote(2_245_100), notified: false },
        consecutiveTotalFailures: 0,
        lastNotifiedPrice: 2_293_700,
      };
      writeFileSync(path, JSON.stringify(current), "utf8");
      expect(readHistory(path).lastNotifiedPrice).toBe(2_293_700);
    });
  });

  it("파일 대신 디렉터리가 있으면 에러를 던진다", () => {
    // 경로에 디렉터리를 만들면 readFileSync 가 EISDIR/EPERM 를 낸다.
    // 이는 파일이 없는 것도, 내용이 깨진 것도 아니므로 복구 불가 — 에러를 던져야 한다
    const fs = require("node:fs");
    fs.mkdirSync(path, { recursive: true });
    expect(() => readHistory(path)).toThrow();
    // 에러 메시지는 경로를 명시해야 한다
    try {
      readHistory(path);
      expect.fail("should have thrown");
    } catch (e) {
      expect(String(e)).toContain(path);
    }
  });
});

describe("isNewLowest", () => {
  it("기록이 없으면 무조건 갱신이다 — 첫 실행은 기준점을 알려야 한다", () => {
    expect(isNewLowest(emptyHistory(), 2_338_900)).toBe(true);
  });

  it("더 싸면 갱신이다", () => {
    const h = recordRun(emptyHistory(), run("2026-12-23T21:30:00+09:00", quote(2_338_900)));
    expect(isNewLowest(h, 2_300_000)).toBe(true);
  });

  it("같은 값은 갱신이 아니다", () => {
    const h = recordRun(emptyHistory(), run("2026-12-23T21:30:00+09:00", quote(2_338_900)));
    expect(isNewLowest(h, 2_338_900)).toBe(false);
  });

  it("더 비싸면 갱신이 아니다", () => {
    const h = recordRun(emptyHistory(), run("2026-12-23T21:30:00+09:00", quote(2_338_900)));
    expect(isNewLowest(h, 2_400_000)).toBe(false);
  });
});

describe("recordRun", () => {
  it("실행을 덧붙이고 더 싼 값이면 lowest 를 갱신한다", () => {
    let h: History = emptyHistory();
    h = recordRun(h, run("2026-12-23T09:30:00+09:00", quote(2_400_000)));
    h = recordRun(h, run("2026-12-23T21:30:00+09:00", quote(2_300_000)));
    expect(h.runs).toHaveLength(2);
    expect(h.lowest?.quote.totalPrice).toBe(2_300_000);
    expect(h.lowest?.at).toBe("2026-12-23T21:30:00+09:00");
  });

  it("비싼 값이 와도 lowest 는 그대로다", () => {
    let h: History = emptyHistory();
    h = recordRun(h, run("2026-12-23T09:30:00+09:00", quote(2_300_000)));
    h = recordRun(h, run("2026-12-23T21:30:00+09:00", quote(2_400_000)));
    expect(h.lowest?.quote.totalPrice).toBe(2_300_000);
  });

  it("원본을 건드리지 않는다", () => {
    const h = emptyHistory();
    recordRun(h, run("2026-12-23T09:30:00+09:00", quote(2_300_000)));
    expect(h.runs).toHaveLength(0);
  });

  it("전부 실패하면 연속 실패 횟수가 올라간다", () => {
    let h: History = emptyHistory();
    const allFailed = run("2026-12-23T09:30:00+09:00", null, [
      "naver",
      "skyscanner",
      "trip",
      "google",
    ]);
    h = recordRun(h, allFailed);
    h = recordRun(h, { ...allFailed, at: "2026-12-23T21:30:00+09:00" });
    expect(h.consecutiveTotalFailures).toBe(2);
  });

  it("한 번이라도 성공하면 연속 실패 횟수가 0 으로 돌아간다", () => {
    let h: History = emptyHistory();
    h = recordRun(h, run("2026-12-23T09:30:00+09:00", null, ["naver", "skyscanner", "trip", "google"]));
    h = recordRun(h, run("2026-12-23T21:30:00+09:00", quote(2_300_000)));
    expect(h.consecutiveTotalFailures).toBe(0);
  });

  it("조회는 됐는데 조건에 맞는 편이 0건이면 실패로 치지 않는다", () => {
    const h = recordRun(emptyHistory(), run("2026-12-23T09:30:00+09:00", null, []));
    expect(h.consecutiveTotalFailures).toBe(0);
    expect(h.lowest).toBeNull();
  });

  it("소스를 빼서 세 개만 돌려도 전부 실패를 제대로 센다", () => {
    // 깨진 소스를 빼는 건 운영 안내가 권하는 정상 복구 절차다. 실패 판정을
    // 4 로 고정하면 그 뒤로 연속 실패 카운트가 영영 안 올라간다
    const h = recordRun(
      emptyHistory(),
      run("2026-12-23T09:30:00+09:00", null, ["naver", "skyscanner", "trip"], 3),
    );
    expect(h.consecutiveTotalFailures).toBe(1);
  });

  it("attempted 가 0 이면 전부 실패로 치지 않는다", () => {
    // Task 6 에서 소스 목록이 비어 있을 때 attempted: 0 으로 호출한다.
    // 0 === 0 이 되지 않도록 attempted > 0 가드가 있다
    const h = recordRun(
      emptyHistory(),
      run("2026-12-23T09:30:00+09:00", null, [], 0),
    );
    expect(h.consecutiveTotalFailures).toBe(0);
  });

  // Task 18 Fix 1: lowest 가 "관측된 값"과 "알림을 보낸 값"을 구분하지 못해서,
  // 메일이 실패해 롤백되면 더 싼 값을 영영 잃어버리는 결함이 있었다.
  // recordRun 은 메일 전송 여부를 모르는 채 호출되므로(run.ts 참고), 새 lowest 를
  // "성공했다고 가정"하고 notified: true 로 낙관적으로 채운다 — 실제 메일 결과는
  // run.ts 가 이후에 보정한다.
  describe("notified 플래그", () => {
    it("새 lowest 를 세울 때 notified 를 낙관적으로 true 로 채운다", () => {
      const h = recordRun(emptyHistory(), run("2026-12-23T21:30:00+09:00", quote(2_338_900)));
      expect(h.lowest?.notified).toBe(true);
    });

    it("lowest 가 갱신되지 않으면 기존 notified 값을 그대로 보존한다 (false 인 채로도)", () => {
      let h: History = recordRun(emptyHistory(), run("2026-12-23T09:30:00+09:00", quote(2_300_000)));
      // 메일이 실패했다고 가정하고 notified 를 false 로 되돌려 둔다 (run.ts 가 하는 일)
      h = { ...h, lowest: { ...h.lowest!, notified: false } };
      // 더 비싼 값이 와도 lowest 자체가 안 바뀌므로 notified 도 그대로 false 여야 한다
      h = recordRun(h, run("2026-12-23T21:30:00+09:00", quote(2_400_000)));
      expect(h.lowest?.quote.totalPrice).toBe(2_300_000);
      expect(h.lowest?.notified).toBe(false);
    });
  });
});
