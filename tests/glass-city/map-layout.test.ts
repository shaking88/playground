import { describe, expect, it } from "vitest";
import { REGIONS } from "../../app/glass-city/lib/game-data";
import {
  CELL_H,
  CELL_W,
  NODE_H,
  NODE_W,
  layoutRegions,
  ROAD_BENDS,
  shortLabel,
} from "../../app/glass-city/lib/map-layout";
import mapData from "../../app/glass-city/lib/data/map-layout.json";

const layout = layoutRegions(REGIONS);
const byId = new Map(layout.placed.map((p) => [p.region.id, p]));

describe("공식 좌표", () => {
  it("좌표가 있는 지역은 격자 자리에 그대로 놓인다", () => {
    for (const node of mapData.nodes) {
      const p = byId.get(node.id);
      expect(p, node.id).toBeDefined();
      expect(p!.x).toBe(Math.round(node.column * CELL_W));
      expect(p!.y).toBe(Math.round(node.row * CELL_H));
    }
  });

  it("큰길 여부가 전달된다", () => {
    const major = mapData.nodes.find((n) => n.major)!;
    const minor = mapData.nodes.find((n) => !n.major)!;
    expect(byId.get(major.id)!.major).toBe(true);
    expect(byId.get(minor.id)!.major).toBe(false);
  });
});

describe("꺾임 경로", () => {
  it("지도 범위가 꺾임 중간점까지 품는다 — 격자 밖을 지나는 길이 잘리면 안 된다", () => {
    for (const bend of ROAD_BENDS) {
      for (const pt of bend.points) {
        expect(pt.x, `${bend.a}↔${bend.b}`).toBeGreaterThanOrEqual(layout.bounds.minX);
        expect(pt.x, `${bend.a}↔${bend.b}`).toBeLessThanOrEqual(layout.bounds.maxX);
        expect(pt.y, `${bend.a}↔${bend.b}`).toBeGreaterThanOrEqual(layout.bounds.minY);
        expect(pt.y, `${bend.a}↔${bend.b}`).toBeLessThanOrEqual(layout.bounds.maxY);
      }
    }
  });

  it("격자 위쪽(음수 행)을 지나는 길이 실제로 있다", () => {
    expect(ROAD_BENDS.some((b) => b.points.some((p) => p.y < 0))).toBe(true);
  });
});

describe("실내 배치", () => {
  it("모든 지역이 빠짐없이 놓인다", () => {
    expect(layout.placed).toHaveLength(REGIONS.length);
  });

  it("좌표가 없는 지역은 실내로 표시된다", () => {
    const official = new Set(mapData.nodes.map((n) => n.id));
    for (const p of layout.placed) expect(p.indoor).toBe(!official.has(p.region.id));
  });

  it("실내는 이어진 바깥 노드 근처에 놓인다", () => {
    const indoor = layout.placed.filter((p) => p.indoor && p.anchorId);
    expect(indoor.length).toBeGreaterThan(30);
    for (const p of indoor) {
      const anchor = byId.get(p.anchorId!)!;
      // 한 바깥 노드에 실내가 여럿 달리면(백화점 층처럼) 아래로 쌓이니 넉넉히 본다.
      const dist = Math.hypot(p.x - anchor.x, p.y - anchor.y);
      expect(dist, `${p.region.id} ← ${p.anchorId}`).toBeLessThan(CELL_W * 4);
    }
  });

  it("상자끼리 겹치지 않는다", () => {
    const hits: string[] = [];
    for (let i = 0; i < layout.placed.length; i += 1) {
      for (let j = i + 1; j < layout.placed.length; j += 1) {
        const a = layout.placed[i], b = layout.placed[j];
        if (Math.abs(a.x - b.x) < NODE_W && Math.abs(a.y - b.y) < NODE_H) {
          hits.push(`${a.region.id} ↔ ${b.region.id}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("shortLabel", () => {
  it("지역 번호와 설명 꼬리를 떼어 공식 지도와 같은 이름을 만든다", () => {
    expect(shortLabel("테마공원 #25")).toBe("테마공원");
    expect(shortLabel("머리 매장(#47)")).toBe("머리 매장");
    expect(shortLabel("시민공원(서 - #32)")).toBe("시민공원");
    expect(shortLabel("산책로출구 · 자료 기반 리전")).toBe("산책로출구");
  });

  it("뗄 게 없으면 그대로 둔다", () => {
    expect(shortLabel("BBS")).toBe("BBS");
  });
});
