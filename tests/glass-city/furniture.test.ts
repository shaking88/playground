import { describe, expect, it } from "vitest";
import { ALL_ITEMS, HOME_SPRAYS } from "../../app/glass-city/lib/game-data";
import { isPlaceable, PLACEABLE_ITEMS, rigFor } from "../../app/glass-city/lib/furniture";

describe("PLACEABLE_ITEMS", () => {
  it("카탈로그 전체가 들어간다 — 이제 종류로 거르지 않는다", () => {
    expect(PLACEABLE_ITEMS.length).toBe(ALL_ITEMS.length);
  });

  it("머리·장식·스프레이도 이제 들어간다 — 게임은 방바닥에 뭐든 놓을 수 있다", () => {
    expect(PLACEABLE_ITEMS.some((i) => i.kind === "head")).toBe(true);
    expect(PLACEABLE_ITEMS.some((i) => i.kind === "accessory")).toBe(true);
    expect(PLACEABLE_ITEMS.some((i) => i.kind === "spray")).toBe(true);
    expect(PLACEABLE_ITEMS.some((i) => i.kind === "body")).toBe(true);
  });

  it("가구가 적어도 하나는 들어간다", () => {
    expect(PLACEABLE_ITEMS.some((i) => i.kind === "furniture")).toBe(true);
  });

  it("비어 있지 않다", () => {
    expect(PLACEABLE_ITEMS.length).toBeGreaterThan(0);
  });
});

describe("rigFor", () => {
  it("배치 가능한 아이템은 모두 리그나 썸네일 중 하나로 그려진다 — 둘 다 없으면 방에 놓고도 안 그려진다", () => {
    const bySource = { furniture: 0, held: 0, registry: 0, thumbnail: 0 };
    const missing: string[] = [];

    for (const item of PLACEABLE_ITEMS) {
      const rig = rigFor(item);
      if (rig) {
        bySource[rig.source] += 1;
      } else if (item.image) {
        bySource.thumbnail += 1;
      } else {
        missing.push(`${item.name}(${item.kind})`);
      }
    }

    // 소스별 실제 분배 — 리포트용(task-14-report.md 참고).
    console.log("[furniture.test] rigFor 소스 분배:", bySource, "리그도 썸네일도 없음:", missing.length);
    expect(missing).toEqual([]);
  });

  it("풍선도 리그를 찾는다 — 가구 레지스트리에 없고 balloon-rig.json 에 있다(held-items.json 경로)", () => {
    const balloon = ALL_ITEMS.find((i) => i.name === "풍선");
    expect(balloon).toBeDefined();
    expect(isPlaceable(balloon!)).toBe(true);
    const rig = rigFor(balloon!);
    expect(rig?.metadata).toContain("balloon");
    expect(rig?.source).toBe("held");
  });

  it("얼음 상자는 글자 SKU 별명으로 리그를 찾는다 — partCoords 가 못 뽑는 키라도 LITERAL_SKU_COORDS 로 연결된다", () => {
    const iceChest = ALL_ITEMS.find((i) => i.key === "container-ice-chest");
    expect(iceChest).toBeDefined();
    const rig = rigFor(iceChest!);
    expect(rig).not.toBeNull();
    expect(rig?.source).toBe("furniture");
  });

  it("머리도 이제 rig-registry.json 에서 리그를 찾는다 — head: 접두사, atlas 는 레지스트리 항목에서 온다", () => {
    const headWithRig = ALL_ITEMS.find((i) => i.kind === "head" && rigFor(i)?.source === "registry");
    expect(headWithRig).toBeDefined();
    const rig = rigFor(headWithRig!);
    expect(rig?.atlas).toBeTruthy();
  });

  it("장식도 rig-registry.json 에서 리그를 찾는다 — item: 접두사", () => {
    const accWithRig = ALL_ITEMS.find(
      (i) => i.kind === "accessory" && rigFor(i)?.source === "registry",
    );
    expect(accWithRig).toBeDefined();
    const rig = rigFor(accWithRig!);
    expect(rig?.atlas).toBeTruthy();
  });

  it("리그를 못 찾는 아이템도 썸네일(image)은 있어서 그릴 수 있다", () => {
    const noRig = PLACEABLE_ITEMS.find((i) => rigFor(i) === null);
    expect(noRig).toBeDefined();
    expect(noRig?.image).toBeTruthy();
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
