import { describe, expect, it } from "vitest";
import { ALL_ITEMS, partCoords } from "../../app/glass-city/lib/game-data";

describe("partCoords", () => {
  it("키에서 classNumber 와 style 을 뽑는다", () => {
    expect(partCoords({ key: "900:1:곡선 소파" } as never)).toEqual({
      classNumber: 900,
      style: 1,
    });
  });

  it("bundle: 키는 종류로 classNumber 를 메운다", () => {
    expect(partCoords({ key: "bundle:630:사자 머리", kind: "head" } as never)).toEqual({
      classNumber: 8,
      style: 630,
    });
  });

  it("알 수 없는 키는 null", () => {
    expect(partCoords({ key: "이상한키", kind: "object" } as never)).toBeNull();
  });

  it("카탈로그 아이템 대부분은 좌표를 안다", () => {
    const known = ALL_ITEMS.filter((i) => partCoords(i) !== null);
    expect(known.length).toBeGreaterThan(ALL_ITEMS.length * 0.9);
  });
});
