import { QUERY } from "./config";

/**
 * 1인당 평균가 — mail.ts 와 page.tsx 가 공유하는 단 하나의 나눗셈 로직.
 *
 * "평균"인 이유: 성인·소아 운임은 실제로 다르다(네이버 왕복 기준 성인
 * ₩809,600 / 소아 ₩677,300). 하지만 Quote 는 3인 합계(totalPrice)만 갖고
 * 있고, 트립닷컴·구글은 애초에 합계만 내놓아 소스별로 쪼개 줄 방법이 없다.
 * 그래서 "1인당"이라고만 하면 사이트가 헤드라인으로 거는 성인 운임으로
 * 오인되고, 실제보다 낮은 숫자라 혼란을 준다 — 반드시 "평균"을 붙인다.
 */

/** 이번 조회의 탑승 인원수. QUERY 에서만 뽑는다 — 절대 3 을 하드코딩하지 않는다 */
export function passengerCount(): number {
  return QUERY.adults + QUERY.children;
}

/** 원 단위 반올림(Math.round) 으로 통일한다 — 버림/올림이 섞이면 사이트마다 표기가 달라 보인다 */
export function perPersonAverage(totalPrice: number): number {
  return Math.round(totalPrice / passengerCount());
}

/** 메일·화면 전체가 공유하는 표기. "평균" 을 라벨에서 빼지 않는다 */
export function perPersonLabel(totalPrice: number): string {
  return `1인당 평균 ₩${perPersonAverage(totalPrice).toLocaleString("ko-KR")}`;
}
