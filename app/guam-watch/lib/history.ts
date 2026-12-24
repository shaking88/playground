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
  /**
   * 편도 2장 비교 시도와 결과. optional 인 이유: 이 필드가 생기기(Task 18 Fix 2) 전
   * 기록엔 아예 없다 — 과거 기록을 거짓으로 채우지 않는다. 소비자(가격 비교
   * 페이지)는 이 필드로 "편도를 조회했는데 왕복이 진짜 이겼다"(attempted:true,
   * failures:[], candidates 는 0 일 수도 있음)와 "편도를 못 봤다"(attempted:false
   * 거나 failures 에 뭔가 있음)를 구분해야, 조회가 조용히 실패했는데도
   * "왕복이 더 싸다" 고 단정하는 일이 없다.
   */
  onewayCheck?: {
    /** fetchLegQuotes 를 구현한 소스가 하나라도 있어 편도 비교를 시도했는가 */
    attempted: boolean;
    /** 필터 통과 후 실제로 만들어진 편도 조합(같은 소스 가는편+오는편) 수 */
    candidates: number;
    /** 가는 편·오는 편 어느 쪽이든 편도 조회가 실패한 소스들 */
    failures: SourceName[];
  };
}

export interface History {
  /** 모든 실행 기록. 가격 추이 페이지가 읽는다 */
  runs: RunRecord[];
  /**
   * 역대 최저가. 비교는 이것만 보면 되므로 runs 가 길어져도 느려지지 않는다.
   * notified 는 "이 quote 를 알리는 메일이 실제로 성공했는가" 다 — totalPrice 와는
   * 독립이다. 관측(이 값이 역대 최저라는 사실)과 통보(메일이 갔다는 사실)를 분리해야
   * 메일이 실패해도 관측값을 잃지 않는다 (Task 18 Fix 1). recordRun 은 메일 결과를
   * 모르는 채 호출되므로 notified 를 낙관적으로 true 로 채우고, run.ts 가 실제 메일
   * 결과에 따라 보정한다.
   */
  lowest: { at: string; quote: Quote; notified: boolean } | null;
  /** 네 소스가 전부 실패한 횟수. 성공이 한 번이라도 섞이면 0 으로 되돌린다 */
  consecutiveTotalFailures: number;
  /** "조회가 깨졌다" 경고를 보낸 시각. 중복 발송을 막는다 */
  brokenNotifiedAt?: string;
}

export function emptyHistory(): History {
  return { runs: [], lowest: null, consecutiveTotalFailures: 0 };
}

/**
 * 파일이 없으면 빈 기록으로 시작한다 — 첫 실행이거나 초기화 상태.
 * JSON 이 깨져 있으면 원본을 보존하고 복구한다 — 완전 손실보다 낫다.
 * 파일 잠금 같은 다른 에러는 던진다 — 무시하면 기록을 덮어쓸 위험.
 * 기록 때문에 조회가 완전히 멈추면 안 되지만, 그것은 호출자가 처리할 일.
 */
export function readHistory(path: string): History {
  let content: string;
  try {
    content = readFileSync(path, "utf8");
  } catch (e) {
    // 파일이 없는 것은 정상 — 첫 실행이거나 초기화 상태
    if (e instanceof Error && (e as { code?: string }).code === "ENOENT") {
      return emptyHistory();
    }
    // 다른 에러(파일 잠금, 권한 등)는 복구 불가 — 호출자는 에러를 처리해야 한다
    throw new Error(`기록 파일을 읽지 못했습니다: ${path}`, { cause: e });
  }

  let parsed: Partial<History>;
  try {
    parsed = JSON.parse(content) as Partial<History>;
  } catch (e) {
    // JSON 이 깨져 있으면 원본을 보존한다. 무시하면 기록이 완전히 손실된다
    const now = new Date();
    const year = String(now.getFullYear());
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const date = String(now.getDate()).padStart(2, "0");
    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");
    const timestamp = `${year}${month}${date}T${hours}${minutes}`;
    const corruptPath = `${path}.corrupt-${timestamp}`;
    writeFileSync(corruptPath, content, "utf8");
    console.error(`기록 파일이 깨져 있었습니다: ${path} → ${corruptPath} 로 옮겼습니다`);
    return emptyHistory();
  }

  return {
    runs: (parsed.runs ?? []).map((r) => ({ ...r, best: backfillStructure(r.best) })),
    lowest: parsed.lowest
      ? {
          ...parsed.lowest,
          quote: backfillStructure(parsed.lowest.quote)!,
          notified: backfillNotified(parsed.lowest),
        }
      : null,
    consecutiveTotalFailures: parsed.consecutiveTotalFailures ?? 0,
    ...(parsed.brokenNotifiedAt ? { brokenNotifiedAt: parsed.brokenNotifiedAt } : {}),
  };
}

/**
 * notified 필드가 생기기(Task 18) 전 기록은 전부 "메일이 실제로 성공해서 lowest 가
 * 된" 값이다 — 그때는 메일이 실패하면 lowest 자체를 롤백했으므로, 디스크에 남은
 * 값은 항상 알림이 간 값이었다. 기본값을 false 로 두면 배포 직후 첫 실행마다 이미
 * 통보된 값을 다시 메일로 보내는 스퓨리어스 알림이 생긴다 — true 가 과거 사실과도
 * 맞고 안전한 기본값이다.
 */
function backfillNotified(lowest: { notified?: boolean }): boolean {
  return lowest.notified ?? true;
}

/**
 * data/guam-history.json 에는 Task 15 이전에 쌓인, structure 없는 Quote 가
 * 이미 있다. 그 시절엔 왕복만 있었으니 "roundtrip" 으로 채운다. 이건 읽기
 * 경로의 하위 호환일 뿐이다 — 새로 만드는 Quote(소스 어댑터·run.ts)는 여기와
 * 무관하게 항상 structure 를 명시해야 한다. 타입에 기본값을 주지 않는다.
 */
function backfillStructure(q: Quote | null): Quote | null {
  if (q === null) return null;
  if (q.structure) return q;
  return { ...q, structure: "roundtrip" };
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
      ? // 메일 전송 전에 호출되므로 "성공했다고 가정"하고 notified: true 로 채운다.
        // 실제 메일이 실패하면 run.ts 가 이 값을 false 로 보정한다 — 관측값(quote)은
        // 그대로 두고 notified 만 고친다.
        { at: run.at, quote: run.best, notified: true }
      : h.lowest;

  return {
    ...h,
    runs: [...h.runs, run],
    lowest,
    consecutiveTotalFailures: allFailed ? h.consecutiveTotalFailures + 1 : 0,
  };
}
