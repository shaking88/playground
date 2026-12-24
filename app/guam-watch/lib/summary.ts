import type { History } from "./history";
import type { Quote } from "./types";

/** 화면이 쓰는 하루치 요약 */
export interface DaySummary {
  /** "YYYY-MM-DD" */
  date: string;
  /** 그날 본 것 중 최저가. 조건 충족이 한 건도 없었으면 null */
  lowest: number | null;
  /** 그날 최저가가 어느 구조로 산 가격인지. lowest 가 null 이면 null */
  lowestStructure: Quote["structure"] | null;
  /** 그날 돈 횟수 */
  runCount: number;
  /** 그중 조건 충족 0건이던 횟수. 계속 쌓이면 필터가 잘못됐을 수 있다 */
  emptyRuns: number;
}

/** 실행 기록을 날짜별로 묶는다. 하루 두 번 돌므로 그대로 보면 읽기 어렵다 */
export function summarize(h: History): DaySummary[] {
  const byDate = new Map<string, DaySummary>();

  for (const run of h.runs) {
    const date = run.at.slice(0, 10);
    const day =
      byDate.get(date) ?? { date, lowest: null, lowestStructure: null, runCount: 0, emptyRuns: 0 };
    day.runCount += 1;
    if (run.best === null) {
      day.emptyRuns += 1;
    } else if (day.lowest === null || run.best.totalPrice < day.lowest) {
      day.lowest = run.best.totalPrice;
      day.lowestStructure = run.best.structure;
    }
    byDate.set(date, day);
  }

  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** at·quote 쌍. history.lowest 와 같은 모양이라 화면이 둘을 같은 방식으로 그릴 수 있다 */
export interface LowestSighting {
  at: string;
  quote: Quote;
}

/**
 * 기록 전체에서 실제로 관측된 것 중 최저가. history.lowest 와 다르다 —
 * history.lowest 는 알림 메일이 실제로 나가야만 갱신된다(run.ts 참고). 메일
 * 발송이 계속 실패하면(앱 비밀번호 만료 등) history.lowest 는 더 싼 값을
 * 찾고도 며칠이고 null 로 남을 수 있다. 화면은 "한 번도 못 찾았다"와
 * "찾긴 했는데 메일이 아직 안 나가서 확정 전이다"를 구분해야 하므로, run
 * 들을 직접 훑어 진짜 관측치를 구한다.
 */
export function observedLowest(h: History): LowestSighting | null {
  let lowest: LowestSighting | null = null;
  for (const run of h.runs) {
    if (run.best === null) continue;
    if (lowest === null || run.best.totalPrice < lowest.quote.totalPrice) {
      lowest = { at: run.at, quote: run.best };
    }
  }
  return lowest;
}

/**
 * 역대 최저가 헤드라인이 보여줄 세 가지 상태.
 * - "none": 조건에 맞는 편을 한 번도 찾지 못했다
 * - "confirmed": 알림 메일이 실제로 나간, 공식 역대 최저가
 * - "unconfirmed": 찾기는 했지만 메일이 아직 안 나가 확정 전이다
 *
 * Task 18(e58c445)로 history 모델이 바뀌어 판정 기준도 바뀌었다 — recordRun 은
 * 이제 더 싼 값을 찾으면 메일 성공 여부와 무관하게 h.lowest 를 즉시 채우고,
 * run.ts 가 실제 메일 결과에 따라 notified 만 true/false 로 보정한다(quote 는
 * 그대로 둔다. history.ts 참고). 즉 예전처럼 "h.lowest 가 있다/없다"로
 * confirmed 를 가르면, 메일이 계속 실패해도 h.lowest 는 항상 채워져 있으므로
 * 영원히 confirmed 로 오판한다 — 바로 이 페이지가 실제로 겪었던 리그레션이다.
 * 새 모델에서 맞는 판정은 h.lowest.notified 뿐이다.
 *
 * sighting 은 observedLowest 로 구한다(h.lowest 를 직접 써도 같은 값이지만,
 * runs 를 직접 스캔한 값을 보여주는 쪽이 h.lowest 스냅샷이 어떤 이유로든
 * 실제 관측과 어긋나는 경우에도 화면이 거짓말하지 않게 한다).
 */
export type HeadlineState =
  | { kind: "none" }
  | { kind: "confirmed"; sighting: LowestSighting }
  | { kind: "unconfirmed"; sighting: LowestSighting };

export function headlineState(h: History): HeadlineState {
  const sighting = observedLowest(h);
  if (sighting === null) return { kind: "none" };
  return h.lowest?.notified
    ? { kind: "confirmed", sighting }
    : { kind: "unconfirmed", sighting };
}

/**
 * 가격 한 줄에 구조를 같이 적는다. 금액만 보여주면 왕복인지 편도 2장인지
 * 알 수 없어서, 이 줄만 읽고 체크아웃했다가 더 비싼 왕복을 사게 될 수
 * 있다 — 메일에서 이미 한 번 지적된 문제라 화면에서도 같은 원칙을 쓴다.
 *
 * structure 가 "oneways" 면 legPrices 유무와 무관하게 항상 "편도 2장"이라고
 * 말한다 — legPrices 가 없다고 "왕복 1장"으로 빠지면, 이 기능이 막으려는
 * 바로 그 실수(편도 2장 가격을 왕복으로 안내)를 조용히 저지르게 된다.
 * legPrices 가 있으면 내역을 덧붙일 뿐, 구조 라벨 자체는 거기서 따오지 않는다.
 */
export function structureLine(quote: Quote): string {
  if (quote.structure === "oneways") {
    if (quote.legPrices) {
      return `편도 2장 (가는 편 ${won(quote.legPrices.out)} + 오는 편 ${won(quote.legPrices.in)})`;
    }
    return "편도 2장";
  }
  return "왕복 1장";
}

function won(n: number): string {
  return `₩${n.toLocaleString("ko-KR")}`;
}
