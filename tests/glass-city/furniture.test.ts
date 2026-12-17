import { describe, expect, it } from "vitest";
import { ALL_ITEMS, HOME_SPRAYS } from "../../app/glass-city/lib/game-data";
import {
  anchorFor,
  isPlaceable,
  partPlacements,
  PLACEABLE_ITEMS,
  rigFor,
} from "../../app/glass-city/lib/furniture";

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

describe("partPlacements — 두 좌표계", () => {
  /** 가구 리그: 좌표계 표시가 없고 파트 하나가 (0,0), 앵커는 바닥 중앙. */
  const chairRig = {
    cels: [{ x: 0, y: 0, w: 77, h: 107 }],
    poses: [
      { w: 77, h: 107, anchorX: 38.5, anchorY: 107, parts: [{ frame: 0, x: 0, y: 0, flags: 0 }] },
    ],
    states: [{ name: "native seat views", poses: [0, 0, 0, 0] }],
  };

  /** 소품 리그: 아래쪽 기준에 빈 슬롯이 섞여 있고, 앵커는 손에 쥐는 점. */
  const bearRig = {
    coordinateSystem: "part x/y bottom-origin; anchorY exported top-origin",
    cels: [
      { x: 0, y: 0, w: 10, h: 12 },
      { x: 12, y: 0, w: 8, h: 6 },
    ],
    poses: [
      {
        w: 37,
        h: 61,
        anchorX: 6,
        anchorY: 11,
        parts: [
          { frame: 0, x: 7, y: 41, flags: 0 },
          { frame: 1, x: 14, y: 39, flags: 0 },
          { frame: 65535, x: 25, y: 51, flags: 32768, slot: 0 },
        ],
      },
    ],
    states: [{ name: "normal", poses: [0, 0, 0, 0] }],
  };

  it("가구 리그는 파트가 포즈를 통째로 채워서 (0,0) 그대로 나온다", () => {
    expect(partPlacements(chairRig, 0)).toEqual([{ celIndex: 0, dx: 0, dy: 0, flip: false }]);
  });

  it("파트가 여럿인 리그는 아래쪽 기준으로 뒤집어 계산한다", () => {
    // sy = pose.h - part.y = 61-41 = 20 → dy = sy - cel.h = 20-12 = 8
    expect(partPlacements(bearRig, 0)).toEqual([
      { celIndex: 0, dx: 7, dy: 8, flip: false },
      { celIndex: 1, dx: 14, dy: 16, flip: false },
    ]);
  });

  it("빈 슬롯(frame 65535)은 그리지 않는다", () => {
    expect(partPlacements(bearRig, 0).some((p) => p.celIndex === 65535)).toBe(false);
  });

  it("없는 칸을 가리키는 파트도 건너뛴다", () => {
    const broken = { ...chairRig, poses: [{ ...chairRig.poses[0], parts: [{ frame: 9, x: 0, y: 0, flags: 0 }] }] };
    expect(partPlacements(broken, 0)).toEqual([]);
  });
});

describe("anchorFor — 늘 바닥 중앙", () => {
  it("가구는 리그 앵커와 결과가 같다", () => {
    const pose = { w: 77, h: 107, anchorX: 38.5, anchorY: 107, parts: [] };
    expect(anchorFor(pose)).toEqual({ anchorX: 38.5, anchorY: 107 });
  });

  it("소품은 손에 쥐는 점(6,11) 대신 바닥 중앙에 세운다", () => {
    const pose = { w: 37, h: 61, anchorX: 6, anchorY: 11, parts: [] };
    expect(anchorFor(pose)).toEqual({ anchorX: 18.5, anchorY: 61 });
  });

  it("몸 리그는 왼쪽 아래(0,76) 대신 바닥 중앙에 세운다", () => {
    const pose = { w: 55, h: 76, anchorX: 0, anchorY: 76, parts: [] };
    expect(anchorFor(pose)).toEqual({ anchorX: 27.5, anchorY: 76 });
  });
});
