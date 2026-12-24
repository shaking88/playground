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
