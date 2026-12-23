// 괌 항공권 최저가 감시 도메인 타입

/** 수집 소스 이름 */
export type SourceName = "naver" | "skyscanner" | "trip" | "google";

/** 조회 조건 — 모든 소스가 같은 값을 받는다 */
export interface SearchQuery {
  /** 출발 공항 IATA 코드 */
  from: string;
  /** 도착 공항 IATA 코드 */
  to: string;
  /** 가는 날 "YYYY-MM-DD" */
  departDate: string;
  /** 오는 날 "YYYY-MM-DD" */
  returnDate: string;
  adults: number;
  /** 소아 (만 2~11세) */
  children: number;
  nonstopOnly: boolean;
}

/** 편도 한 구간 */
export interface Leg {
  /** 표시용 항공사 이름 (예: "대한항공") */
  carrier: string;
  /** 출발 시각. KST 환산 후 ISO 8601 (예: "2027-02-23T09:50:00+09:00") */
  departAt: string;
  /** 도착 시각. KST 환산 후 ISO 8601 */
  arriveAt: string;
  /** 경유 횟수. 직항은 0 */
  stops: number;
}

/** 한 사이트가 내놓은 왕복 요금 한 건 */
export interface Quote {
  source: SourceName;
  /** 3인 총액 KRW, 세금·수수료 포함 */
  totalPrice: number;
  /** 가는 편 */
  outbound: Leg;
  /** 오는 편 */
  inbound: Leg;
  /** 메일에 넣을 링크 */
  deepLink?: string;
}

/** 소스 한 개의 조회 결과. 실패해도 나머지가 돌아야 하므로 예외 대신 값으로 담는다 */
export interface SourceResult {
  source: SourceName;
  quotes: Quote[];
  /** 실패했을 때만 채워진다 */
  error?: string;
}

/** 모든 소스가 구현하는 유일한 계약 */
export interface Source {
  name: SourceName;
  fetchQuotes(q: SearchQuery): Promise<Quote[]>;
}
