import { CAMPFIELDS } from "./campfields";
import { getWeekends } from "./dates";
import type { DayAvailability, ResultMap, Weekend } from "./types";

/** 한 번에 던지는 요청 수 */
const BATCH = 10;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** 프록시 라우트를 통해 특정 사이트의 숙박 기간 예약 상태를 조회 */
async function fetchAvailability(
  field: string,
  prodNo: string,
  arrDate: string,
  depDate: string,
): Promise<DayAvailability[] | null> {
  const url = `/snowpeak-reservation/campfield?field=${field}&prodNo=${prodNo}&arrDate=${arrDate}&depDate=${depDate}`;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return (await res.json()) as DayAvailability[];
  } catch (e) {
    console.error(`Error fetching ${field}/${prodNo}:`, e);
    return null;
  }
}

export interface SearchResult {
  weekends: Weekend[];
  resultMap: ResultMap;
}

/**
 * 선택한 달의 모든 주말 × 모든 사이트를 배치로 조회한다.
 * 숙박 전 일자가 모두 예약 가능한 사이트만 결과에 담는다.
 * @param onProgress (완료 수, 전체 수) — 진행률 UI 갱신용
 */
export async function runSearch(
  yearMonth: string,
  onProgress?: (done: number, total: number) => void,
): Promise<SearchResult> {
  const weekends = getWeekends(yearMonth);
  const resultMap: ResultMap = {};
  if (weekends.length === 0) return { weekends, resultMap };

  // 모든 (주말 × 구역 × 상품) 조합을 평탄화
  const allTasks: {
    label: string;
    arrDate: string;
    depDate: string;
    field: string;
    prodNo: string;
  }[] = [];
  for (const wk of weekends) {
    for (const [field, prodNos] of Object.entries(CAMPFIELDS)) {
      for (const prodNo of prodNos) {
        allTasks.push({ label: wk.label, arrDate: wk.arrDate, depDate: wk.depDate, field, prodNo });
      }
    }
  }

  const total = allTasks.length;
  let done = 0;

  for (let i = 0; i < allTasks.length; i += BATCH) {
    const batch = allTasks.slice(i, i + BATCH);
    await Promise.all(
      batch.map(async (task) => {
        const data = await fetchAvailability(task.field, task.prodNo, task.arrDate, task.depDate);
        done++;
        onProgress?.(done, total);

        if (!data || data.length === 0) return;

        // 숙박 기간 전 일자가 예약 가능해야 함
        const allAvailable = data.every((d) => d.resYn === "Y");
        if (!allAvailable) return;

        const displayNm = data[0].displayNm || `${task.field}-${task.prodNo}`;
        // 마지막 날(퇴실일)은 요금에서 제외
        const totalPrice = data
          .slice(0, -1)
          .reduce((sum, d) => sum + Number(d.saleAmt || 0), 0);

        (resultMap[task.label] ??= {});
        (resultMap[task.label][task.field] ??= []).push({
          prodNo: task.prodNo,
          displayNm,
          totalPrice,
        });
      }),
    );
    await sleep(100); // 배치 간 약간의 간격
  }

  return { weekends, resultMap };
}
