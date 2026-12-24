// 계획 저장/복원 (localStorage). 개인용 — 서버 없음.
import type { ManualDayType, TimeString } from "../types";

const KEY = "flextime:data";
/** 현재월 기준 이 개월 수보다 오래된 달의 데이터는 자동 삭제 */
const KEEP_MONTHS = 3;

export interface SavedData {
  /** 날짜("YYYY-MM-DD") → 구분 */
  manual: Record<string, ManualDayType>;
  /** 날짜("YYYY-MM-DD") → 출퇴근 수정값 */
  overrides: Record<string, { start?: TimeString; end?: TimeString }>;
  /** 날짜("YYYY-MM-DD") → 반차·반반차 신청 시간대의 시작 시각 */
  leaveStarts: Record<string, TimeString>;
  /** 마지막 저장 시각 (ISO 문자열) */
  savedAt?: string;
}

const EMPTY: SavedData = { manual: {}, overrides: {}, leaveStarts: {} };

function read(): SavedData {
  if (typeof window === "undefined") return { ...EMPTY };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...EMPTY };
    const parsed = JSON.parse(raw);
    return {
      manual: parsed.manual ?? {},
      overrides: parsed.overrides ?? {},
      leaveStarts: parsed.leaveStarts ?? {},
      savedAt: parsed.savedAt,
    };
  } catch {
    return { ...EMPTY };
  }
}

function write(data: SavedData): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* 용량 초과 등은 무시 */
  }
}

/** "YYYY-MM-DD" → 월 인덱스(연*12+월). 형식 이상이면 null */
function monthIndexOf(dateKey: string): number | null {
  const y = Number(dateKey.slice(0, 4));
  const m = Number(dateKey.slice(5, 7));
  if (!y || !m) return null;
  return y * 12 + (m - 1);
}

/**
 * 데이터를 불러오면서, 현재월 기준 KEEP_MONTHS 보다 오래된 달의 항목을 삭제한다.
 * (정리된 결과는 다시 저장)
 */
export function loadAndPrune(curYear: number, curMonth1to12: number): SavedData {
  const data = read();
  const cutoff = curYear * 12 + (curMonth1to12 - 1) - KEEP_MONTHS;
  let changed = false;

  const prune = <T>(map: Record<string, T>) => {
    for (const key of Object.keys(map)) {
      const idx = monthIndexOf(key);
      if (idx === null || idx < cutoff) {
        delete map[key];
        changed = true;
      }
    }
  };
  prune(data.manual);
  prune(data.overrides);
  prune(data.leaveStarts);

  if (changed) write(data);
  return data;
}

/** 현재 계획을 저장 */
export function saveData(data: SavedData): void {
  write(data);
}
