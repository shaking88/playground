import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { QUERY } from "../../app/guam-watch/lib/config";
import {
  parseKoreanTime,
  pickReferenceCandidates,
  pickReferencePrice,
  type GoogleRow,
} from "../../app/guam-watch/lib/sources/google";

/**
 * 구글은 2026-12-29 실측 기준 "가는 편 목록" 첫 화면까지만 열린다 — 인원을 2명
 * 이상으로 올리거나 가는 편을 클릭해 오는 편 목록으로 넘어가면 사이트가 오류
 * 화면을 돌려준다(probe-google8/10). 그래서 구글은 왕복 조합을 검증할 수 없고,
 * 1인 조회 첫 화면의 "그 가는 편을 포함한 최저 왕복가"만 참고가로 쓴다.
 *
 * 픽스처는 그 1인 조회 화면을 실측 그대로 뜬 것이다. 같은 항공편이 압축형 카드와
 * 접근성 설명형 카드로 두 벌씩 실려 있다 — 중복 제거가 되는지까지 이 픽스처로 본다.
 */
const rows = JSON.parse(
  readFileSync(join(__dirname, "fixtures/google-1pax-outbound.json"), "utf8"),
) as GoogleRow[];

describe("pickReferenceCandidates — 1인 조회 캡처본(google-1pax-outbound.json, 12행)", () => {
  const candidates = pickReferenceCandidates(rows, QUERY);

  it("같은 항공편이 두 벌로 실려 있어도 한 건으로 센다", () => {
    // 픽스처 12행 = 항공편 6종 × (압축형 + 접근성 설명형). 중복을 지우지 않으면
    // 조건 통과 후보가 2건으로 잡히고, 참고가 하나를 고르는 자리에서 같은 편이
    // 두 번 경쟁한다
    expect(candidates).toHaveLength(1);
  });

  it("조건(직항·당일 07:00~22:00)을 통과한 가는 편만 남긴다", () => {
    for (const c of candidates) {
      expect(c.outbound.stops).toBe(0);
      expect(c.outbound.arriveAt.slice(0, 10)).toBe(c.outbound.departAt.slice(0, 10));
    }
    // 오후 7:45 출발 대한항공은 괌에 다음날 도착이라 탈락한다
    expect(candidates.some((c) => c.outbound.departAt.endsWith("T19:45:00+09:00"))).toBe(false);
  });

  it("남은 가는 편의 시각·항공사를 KST 로 환산해 담는다", () => {
    expect(candidates[0].outbound).toEqual({
      carrier: "대한항공",
      departAt: "2027-02-23T09:50:00+09:00",
      arriveAt: "2027-02-23T14:05:00+09:00", // 괌 15:05 → KST 14:05
      stops: 0,
    });
  });

  it("압축형 카드와 접근성 설명형 카드를 같은 항공편으로 읽는다", () => {
    const compact = rows.find((r) => r.length > 1 && r[0] === "오전 9:50");
    const accessible = rows.find((r) => r.length === 1 && r[0].startsWith("오전 9:50"));
    expect(compact).toBeDefined();
    expect(accessible).toBeDefined();
    expect(pickReferenceCandidates([compact!], QUERY)).toEqual(
      pickReferenceCandidates([accessible!], QUERY),
    );
  });
});

describe("pickReferencePrice — 참고가 한 건 고르기", () => {
  const reference = pickReferencePrice(rows, QUERY);

  it("1인가에 인원수를 곱해 3인 총액으로 만든다", () => {
    // 카드에 적힌 ₩812,300 은 "성인 1명의 세금·수수료가 포함된" 값이다(실측 문구).
    // 구글은 인원을 2명 이상으로 올리면 조회 자체가 막혀 3인 실가를 받을 길이 없다
    expect(reference).not.toBeNull();
    expect(reference!.totalPrice).toBe(812_300 * (QUERY.adults + QUERY.children));
  });

  it("source 를 google 로 찍는다", () => {
    expect(reference!.source).toBe("google");
  });

  it("조회 주소에 인원 문구를 넣지 않는다 — 넣으면 구글이 오류 화면을 준다", () => {
    expect(reference!.deepLink).toBeDefined();
    expect(reference!.deepLink).not.toMatch(/adult|child/);
    expect(reference!.deepLink).toContain(QUERY.departDate);
    expect(reference!.deepLink).toContain(QUERY.returnDate);
  });

  it("조건을 통과한 가는 편이 없으면 null 이다 — 없는 값을 지어내지 않는다", () => {
    const onlyOvernight = rows.filter((r) => r.join("").startsWith("오후 7:45"));
    expect(onlyOvernight.length).toBeGreaterThan(0);
    expect(pickReferencePrice(onlyOvernight, QUERY)).toBeNull();
  });
});

describe("parseKoreanTime — 오전/오후 12시간제 경계", () => {
  it("오전 9:50 → 09:50 (평이한 오전)", () => {
    expect(parseKoreanTime("오전 9:50")).toEqual({ hhmm: "09:50", dayOffset: 0 });
  });

  it("오후 3:05 → 15:05 (평이한 오후)", () => {
    expect(parseKoreanTime("오후 3:05")).toEqual({ hhmm: "15:05", dayOffset: 0 });
  });

  it("오전 12:00 → 00:00 (자정 경계)", () => {
    expect(parseKoreanTime("오전 12:00")).toEqual({ hhmm: "00:00", dayOffset: 0 });
  });

  it("오후 12:00 → 12:00 (정오 경계)", () => {
    expect(parseKoreanTime("오후 12:00")).toEqual({ hhmm: "12:00", dayOffset: 0 });
  });

  it("오전 1:00+1 → 다음날 01:00 (+1 접미사)", () => {
    expect(parseKoreanTime("오전 1:00+1")).toEqual({ hhmm: "01:00", dayOffset: 1 });
  });

  it("오전 4:00+2 → 이틀 뒤 04:00 (+2 접미사)", () => {
    expect(parseKoreanTime("오전 4:00+2")).toEqual({ hhmm: "04:00", dayOffset: 2 });
  });
});
