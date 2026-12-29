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

/**
 * 한 사이트가 내놓은 요금 한 건. 왕복 1장일 수도, 편도 2장을 합친 것일 수도 있다.
 *
 * structure 는 기본값을 주지 않고 필수로 둔다 — 어느 구조로 사야 싼지를 메일에
 * 적지 않으면 사용자가 비싼 쪽(왕복)을 사게 되고, 그러면 이 기능의 목적 자체가
 * 무너진다. 필수로 만들면 기존 소스 네 개가 전부 컴파일 에러가 나는데, 그게
 * 의도다 — 타입 검사기가 "structure 안 적은 곳"을 빠짐없이 잡아준다.
 */
export interface Quote {
  source: SourceName;
  /** 구매 구조. "oneways" 는 편도 두 장(같은 소스)을 합친 것이다 */
  structure: "roundtrip" | "oneways";
  /** 3인 총액 KRW, 세금·수수료 포함. oneways 면 legPrices.out + legPrices.in 과 정확히 같다 */
  totalPrice: number;
  /** 가는 편 */
  outbound: Leg;
  /** 오는 편 */
  inbound: Leg;
  /** 메일에 넣을 링크. structure === "roundtrip" 일 때 쓴다 */
  deepLink?: string;
  /** structure === "oneways" 일 때만 채운다. 각 편도의 가격 */
  legPrices?: { out: number; in: number };
  /** structure === "oneways" 일 때만. 가는 편을 사는 링크 */
  outboundDeepLink?: string;
  /** structure === "oneways" 일 때만. 오는 편을 사는 링크 */
  inboundDeepLink?: string;
}

/**
 * 편도 한 장. 왕복 Quote 와 달리 구간이 하나뿐이다.
 * Task 15 는 이 타입과 판정 로직만 완성한다 — 실제 편도 조회(네이버)는 Task 16.
 */
export interface LegQuote {
  source: SourceName;
  /** "out" = 가는 편(ICN→GUM), "in" = 오는 편(GUM→ICN) */
  direction: "out" | "in";
  /** 3인 총액 KRW */
  totalPrice: number;
  leg: Leg;
  deepLink?: string;
}

/**
 * 조건을 끝까지 검증하지 못한 "참고가". 최저가 판정·메일에 절대 넣지 않는다.
 *
 * 구글이 이 자리에 있다(2026-12-29 실측). 구글은 가는 편 목록 첫 화면까지만 열리고,
 * 인원을 2명 이상으로 올리거나 가는 편을 클릭해 오는 편 목록으로 넘어가면 오류
 * 화면을 돌려준다. 그 첫 화면의 가격은 "이 가는 편을 포함한 최저 왕복가"라서 오는
 * 편이 우리 시각 조건을 어겨도 알 수 없다 — 그대로 최저가로 쓰면 실제로는 살 수
 * 없는 가격을 알리게 된다. 그래서 Quote 가 아니라 이 타입으로 따로 담아 화면에만
 * 보여준다. "숫자가 그럴듯해 보이는데 실제로는 틀린" 실패를 막는 경계다.
 */
export interface ReferencePrice {
  source: SourceName;
  /** 3인 총액 KRW. 사이트가 보여준 1인가에 인원수를 곱한 추정치다 */
  totalPrice: number;
  /** 이 가격에 포함된다고 사이트가 밝힌 가는 편. 오는 편은 알 길이 없다 */
  outbound: Leg;
  /** 화면에서 직접 확인하러 갈 링크 */
  deepLink?: string;
}

/**
 * 참고가만 내놓는 소스. Source 와 일부러 분리한 타입이다 — 한 배열에 섞어두면
 * 언젠가 누군가 참고가를 최저가 판정에 흘려넣는다.
 */
export interface ReferenceSource {
  name: SourceName;
  fetchReference(q: SearchQuery): Promise<ReferencePrice[]>;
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
  /**
   * 편도 조회. 선택 구현이다 — 구현한 소스만 편도 2장 비교에 참여하고,
   * 구현하지 않은 소스는 조용히 건너뛴다. Task 16 이 네이버에 붙인다.
   */
  fetchLegQuotes?(q: SearchQuery, direction: "out" | "in"): Promise<LegQuote[]>;
}
