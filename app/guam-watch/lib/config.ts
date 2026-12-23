import type { SearchQuery } from "./types";

/** 이번 여행의 고정 조회 조건 */
export const QUERY: SearchQuery = {
  from: "ICN",
  to: "GUM",
  departDate: "2027-02-23",
  returnDate: "2027-02-28",
  adults: 2,
  children: 1,
  nonstopOnly: true,
};

/** 양쪽 편 모두 이 시각 이후에 출발해야 한다 (KST, 자정부터의 분) */
export const EARLIEST_DEPART_MIN = 7 * 60; // 07:00

/** 양쪽 편 모두 이 시각 이전에 도착해야 한다 (KST, 자정부터의 분) */
export const LATEST_ARRIVE_MIN = 22 * 60; // 22:00

/** 이 날짜(포함)까지만 감시한다. 지나면 스크립트가 바로 끝난다 */
export const WATCH_UNTIL = "2027-02-08";

/** 기록 파일. 레포 루트 기준 상대 경로 */
export const HISTORY_PATH = "data/guam-history.json";

/** 자동 조회 전용 Chrome 프로필. 평소 쓰는 프로필과 섞이면 잠김 충돌이 난다 */
export const PROFILE_DIR = "data/chrome-profile";

/** 전부 실패가 이 횟수만큼 연속되면 "조회가 깨졌다" 경고를 한 번 보낸다 */
export const BROKEN_AFTER_FAILURES = 3;

/** 알림 받을 주소 */
export const MAIL_TO = process.env.MAIL_TO ?? "sh.kim@suprema.co.kr";
