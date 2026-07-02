// Snow Peak 캠핑장 빈자리 조회 도메인 타입

/** 캠핑장 구역 코드 (예: "ACP", "CMP", "CMP2"...) */
export type FieldCode = string;

/** 주말 조회 단위 (금~일 2박3일, 토~일 1박2일) */
export interface Weekend {
  /** 화면 표시용 라벨 (예: "4/3(금) ~ 4/5(일) (2박3일)") */
  label: string;
  /** 입실일 "YYYYMMDD" */
  arrDate: string;
  /** 퇴실일 "YYYYMMDD" */
  depDate: string;
  /** 숙박 유형 */
  type: "2박3일" | "1박2일";
}

/** snowpeak dayList API가 돌려주는 하루치 예약 상태 */
export interface DayAvailability {
  /** 예약 가능 여부 ("Y" | "N") */
  resYn: string;
  /** 사이트 표시명 (예: "A-01") */
  displayNm?: string;
  /** 하루 요금 */
  saleAmt?: string | number;
}

/** 조회된(전 일자 예약 가능한) 개별 사이트 결과 */
export interface ProdResult {
  prodNo: string;
  displayNm: string;
  totalPrice: number;
}

/** weekend.label → field → 사이트 목록 */
export type ResultMap = Record<string, Record<FieldCode, ProdResult[]>>;
