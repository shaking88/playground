import { describe, expect, it } from "vitest";
import { ALL_ITEMS, HOME_SPRAYS } from "../../app/glass-city/lib/game-data";
import { isPlaceable, PLACEABLE_ITEMS, rigFor } from "../../app/glass-city/lib/furniture";

describe("PLACEABLE_ITEMS", () => {
  it("가구·수납·물건·종이·주사위 말고는 안 들어간다", () => {
    const allowed = ["container", "dice", "furniture", "object", "paper"];
    const bad = PLACEABLE_ITEMS.filter((i) => !allowed.includes(i.kind));
    expect(bad.map((i) => `${i.name}(${i.kind})`)).toEqual([]);
  });

  it("가구가 적어도 하나는 들어간다", () => {
    expect(PLACEABLE_ITEMS.some((i) => i.kind === "furniture")).toBe(true);
  });

  it("머리나 몸은 안 들어간다", () => {
    expect(PLACEABLE_ITEMS.some((i) => i.kind === "head")).toBe(false);
    expect(PLACEABLE_ITEMS.some((i) => i.kind === "body")).toBe(false);
  });

  it("스프레이는 안 들어간다 — 방에 놓는 게 아니라 칠하는 데 쓴다", () => {
    expect(PLACEABLE_ITEMS.some((i) => i.kind === "spray")).toBe(false);
  });

  it("비어 있지 않다", () => {
    expect(PLACEABLE_ITEMS.length).toBeGreaterThan(0);
  });
});

describe("rigFor", () => {
  it("배치 가능한 아이템은 모두 리그를 찾는다", () => {
    const missing = PLACEABLE_ITEMS.filter((i) => rigFor(i) === null).map((i) => i.name);
    expect(missing).toEqual([]);
  });

  it("풍선도 리그를 찾는다 — 가구 레지스트리에 없고 balloon-rig.json 에 있다", () => {
    const balloon = ALL_ITEMS.find((i) => i.name === "풍선");
    expect(balloon).toBeDefined();
    expect(isPlaceable(balloon!)).toBe(true);
    expect(rigFor(balloon!)?.metadata).toContain("balloon");
  });

  it("머리는 리그를 찾지 않는다", () => {
    const head = ALL_ITEMS.find((i) => i.kind === "head");
    expect(rigFor(head!)).toBeNull();
  });
});

describe("HOME_SPRAYS", () => {
  it("집용 스프레이가 있다", () => {
    expect(HOME_SPRAYS.length).toBeGreaterThan(0);
  });

  it("모두 colorMap 을 들고 있다", () => {
    expect(HOME_SPRAYS.every((s) => s.colorMap.length === 16)).toBe(true);
  });
});
