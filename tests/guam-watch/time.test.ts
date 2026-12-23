import { describe, expect, it } from "vitest";
import { gumToKst, kst, minuteOfDay } from "../../app/guam-watch/lib/time";

describe("kst — 인천 쪽 시각은 그대로 KST", () => {
  it("사이트 표기를 ISO 로 바꾼다", () => {
    expect(kst("2027-02-23", "09:50")).toBe("2027-02-23T09:50:00+09:00");
  });

  it("자정을 한 자리 없이 채운다", () => {
    expect(kst("2027-02-23", "00:05")).toBe("2027-02-23T00:05:00+09:00");
  });
});

describe("gumToKst — 괌(UTC+10) 시각에서 1시간을 뺀다", () => {
  // 스카이스캐너 2026-12-23 확인분: ICN 09:50 → GUM 15:05
  it("괌 도착 15:05 은 KST 14:05", () => {
    expect(gumToKst("2027-02-23", "15:05")).toBe("2027-02-23T14:05:00+09:00");
  });

  // 같은 확인분: GUM 16:50 → ICN 20:40
  it("괌 출발 16:50 은 KST 15:50", () => {
    expect(gumToKst("2027-02-28", "16:50")).toBe("2027-02-28T15:50:00+09:00");
  });

  it("자정 직후는 전날로 넘어간다", () => {
    expect(gumToKst("2027-02-24", "00:30")).toBe("2027-02-23T23:30:00+09:00");
  });

  it("월초 자정은 전달 말일로 넘어간다", () => {
    expect(gumToKst("2027-03-01", "00:30")).toBe("2027-02-28T23:30:00+09:00");
  });
});

describe("minuteOfDay — 필터가 쓰는 자정부터의 분", () => {
  it("09:50 은 590분", () => {
    expect(minuteOfDay("2027-02-23T09:50:00+09:00")).toBe(590);
  });

  it("00:00 은 0분", () => {
    expect(minuteOfDay("2027-02-23T00:00:00+09:00")).toBe(0);
  });

  it("22:00 은 1320분", () => {
    expect(minuteOfDay("2027-02-23T22:00:00+09:00")).toBe(1320);
  });
});
