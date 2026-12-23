import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Quote, SourceName } from "./types";

/** 실행 한 회차의 기록 */
export interface RunRecord {
  /** 실행 시각 KST ISO */
  at: string;
  /** 조건을 만족한 것 중 최저가. 0건이면 null */
  best: Quote | null;
  /** 소스별 최저가. 결과가 없으면 null */
  perSource: Partial<Record<SourceName, number | null>>;
  /** 조회 자체가 실패한 소스들 */
  failures: SourceName[];
  /** 이번에 시도한 소스 수. "전부 실패" 판정이 이걸 기준으로 한다 */
  attempted: number;
}

export interface History {
  /** 모든 실행 기록. 가격 추이 페이지가 읽는다 */
  runs: RunRecord[];
  /** 역대 최저가. 비교는 이것만 보면 되므로 runs 가 길어져도 느려지지 않는다 */
  lowest: { at: string; quote: Quote } | null;
  /** 네 소스가 전부 실패한 횟수. 성공이 한 번이라도 섞이면 0 으로 되돌린다 */
  consecutiveTotalFailures: number;
  /** "조회가 깨졌다" 경고를 보낸 시각. 중복 발송을 막는다 */
  brokenNotifiedAt?: string;
}

export function emptyHistory(): History {
  return { runs: [], lowest: null, consecutiveTotalFailures: 0 };
}

/** 파일이 없거나 JSON 이 깨져 있으면 빈 기록으로 시작한다. 기록 때문에 조회가 멈추면 안 된다 */
export function readHistory(path: string): History {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<History>;
    return {
      runs: parsed.runs ?? [],
      lowest: parsed.lowest ?? null,
      consecutiveTotalFailures: parsed.consecutiveTotalFailures ?? 0,
      ...(parsed.brokenNotifiedAt ? { brokenNotifiedAt: parsed.brokenNotifiedAt } : {}),
    };
  } catch {
    return emptyHistory();
  }
}

export function writeHistory(path: string, h: History): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(h, null, 2)}\n`, "utf8");
}

/**
 * 이번 값이 역대 최저가보다 싼가.
 * 기록이 없으면 true — 첫 실행은 기준점을 알려야 하므로 무조건 보낸다.
 * 같은 값은 갱신이 아니다.
 */
export function isNewLowest(h: History, price: number): boolean {
  if (h.lowest === null) return true;
  return price < h.lowest.quote.totalPrice;
}

/** 실행 기록을 덧붙인 새 History 를 돌려준다. 원본은 건드리지 않는다 */
export function recordRun(h: History, run: RunRecord): History {
  // 시도한 소스 수를 기준으로 판정한다. 4 로 고정하면 깨진 소스를 빼고 돌릴 때
  // 전부 실패를 영영 못 센다
  const allFailed = run.attempted > 0 && run.failures.length === run.attempted;
  const lowest =
    run.best !== null && isNewLowest(h, run.best.totalPrice)
      ? { at: run.at, quote: run.best }
      : h.lowest;

  return {
    ...h,
    runs: [...h.runs, run],
    lowest,
    consecutiveTotalFailures: allFailed ? h.consecutiveTotalFailures + 1 : 0,
  };
}
