import type { MapLayout, PlacedRegion, Region } from "./types";
import mapData from "./data/map-layout.json";

/** 지역 상자 한 칸의 크기와 간격 (픽셀). */
export const NODE_W = 112;
export const NODE_H = 52;
/**
 * 공식 지도의 격자 한 칸이 차지하는 픽셀. column/row 에 이 값을 곱해 자리를 잡는다.
 *
 * 공식 좌표는 정수 칸이 아니다 — 0.35 칸, 0.59 칸처럼 칸 사이에 놓인 지역이 있다.
 * 가장 가까운 두 곳(다람쥐 동산 ↔ 큐피드 동산)이 0.59 칸 떨어져 있으므로, 칸 높이는
 * 그 간격이 상자 높이를 넘도록 잡아야 둘이 겹치지 않는다 (0.59 × 104 = 61 > 52).
 */
export const CELL_W = 150;
export const CELL_H = 104;

/** 공식 지도에 좌표가 있는 지역. */
const OFFICIAL = new Map(mapData.nodes.map((n) => [n.id, n]));

/** 길이 꺾이는 구간의 중간점. 지도를 그릴 때 직선 대신 이 경로를 따라간다. */
export interface RoadBend {
  a: string;
  b: string;
  points: { x: number; y: number }[];
}

export const ROAD_BENDS: RoadBend[] = mapData.bends.map((b) => ({
  a: b.a,
  b: b.b,
  points: b.points.map((p) => ({ x: p.column * CELL_W, y: p.row * CELL_H })),
}));

/**
 * 공식 지도가 쓰는 짧은 이름.
 * "테마공원 #25" → "테마공원", "머리 매장(#47)" → "머리 매장",
 * "산책로출구 · 자료 기반 리전" → "산책로출구".
 */
export function shortLabel(name: string): string {
  return (
    name
      .split(" · ")[0]
      .replace(/\s*\((?:[^()]*?\s*-\s*)?#\s*\d+\)$/, "")
      .replace(/\s*#\s*\d+$/, "")
      .trim() || name
  );
}

/** 실내 무리를 바깥 노드에서 얼마나 띄워 앉힐지 (한 칸 기준 비율). */
const INDOOR_OFFSET_X = 0.3;
const INDOOR_OFFSET_Y = 0.55;
/** 실내끼리의 간격과, 한 줄에 몇 개까지 늘어놓을지. */
const INDOOR_STEP_X = NODE_W + 14;
const INDOOR_STEP_Y = NODE_H + 12;
const INDOOR_MAX_COLUMNS = 3;
const INDOOR_PASSES = 160;

interface Vec {
  x: number;
  y: number;
}

/**
 * 좌표가 없는 지역(실내)마다 가장 가까운 바깥 노드를 찾는다.
 * 출구는 한쪽 방향만 적힌 경우가 있어 양방향으로 이어 붙여 너비 우선으로 퍼뜨린다.
 */
function findAnchors(regions: Region[]): Map<string, string> {
  const neighbors = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (!neighbors.has(a)) neighbors.set(a, new Set());
    neighbors.get(a)!.add(b);
  };
  const known = new Set(regions.map((r) => r.id));
  for (const region of regions) {
    for (const exit of region.exits) {
      if (!known.has(exit.to)) continue;
      link(region.id, exit.to);
      link(exit.to, region.id);
    }
  }

  const anchor = new Map<string, string>();
  const queue: string[] = [];
  for (const id of OFFICIAL.keys()) {
    if (!known.has(id)) continue;
    anchor.set(id, id);
    queue.push(id);
  }
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const next of neighbors.get(id) ?? []) {
      if (anchor.has(next)) continue;
      anchor.set(next, anchor.get(id)!);
      queue.push(next);
    }
  }
  return anchor;
}

/**
 * 지역을 지도 위에 배치한다.
 *
 * 바깥 거리 63곳은 공식 지도(`map-layout.json`)의 격자 좌표를 그대로 쓴다. 공식
 * 지도가 안 그리는 실내는 이어진 바깥 노드 옆에 작게 붙인다. 붙이고 나서 겹치는
 * 것만 밀어내는데, 이때 공식 좌표는 고정이고 실내만 움직인다 — 공식과 같은
 * 모양을 지키면서 상자끼리는 겹치지 않게 하려는 것이다.
 */
export function layoutRegions(regions: Region[]): MapLayout {
  const anchors = findAnchors(regions);
  const pos = new Map<string, Vec>();
  const indoorIds: string[] = [];

  // 1. 공식 좌표부터 못 박는다.
  for (const region of regions) {
    const node = OFFICIAL.get(region.id);
    if (node) pos.set(region.id, { x: node.column * CELL_W, y: node.row * CELL_H });
  }

  // 2. 실내는 이어진 바깥 노드 오른쪽 아래에 작은 무리로 모아 앉힌다.
  //    백화점처럼 한 노드에 여럿 달린 곳은 한 줄로 늘어놓으면 지도 밖까지 늘어지므로
  //    최대 세 칸씩 접어 네모로 쌓는다.
  const children = new Map<string, string[]>();
  const orphans: string[] = [];
  for (const region of regions) {
    if (pos.has(region.id)) continue;
    indoorIds.push(region.id);
    const anchorId = anchors.get(region.id);
    if (!anchorId || !pos.has(anchorId)) {
      orphans.push(region.id);
      continue;
    }
    if (!children.has(anchorId)) children.set(anchorId, []);
    children.get(anchorId)!.push(region.id);
  }

  for (const [anchorId, kids] of children) {
    const base = pos.get(anchorId)!;
    const columns = Math.min(INDOOR_MAX_COLUMNS, Math.ceil(Math.sqrt(kids.length)));
    kids.forEach((id, i) => {
      pos.set(id, {
        x: base.x + CELL_W * INDOOR_OFFSET_X + (i % columns) * INDOOR_STEP_X,
        y: base.y + CELL_H * INDOOR_OFFSET_Y + Math.floor(i / columns) * INDOOR_STEP_Y,
      });
    });
  }

  // 어디에도 안 이어진 지역은 지도 아래에 늘어놓는다.
  const bottom = (Math.max(...mapData.nodes.map((n) => n.row)) + 2) * CELL_H;
  orphans.forEach((id, i) => pos.set(id, { x: i * CELL_W, y: bottom }));

  // 3. 겹친 것만 떼어낸다. 공식 좌표는 고정, 실내만 움직인다.
  const minGapX = NODE_W + 12;
  const minGapY = NODE_H + 12;
  const ids = regions.map((r) => r.id);
  for (let pass = 0; pass < INDOOR_PASSES; pass += 1) {
    let hits = 0;
    for (const id of indoorIds) {
      const self = pos.get(id)!;
      for (const other of ids) {
        if (other === id) continue;
        const them = pos.get(other)!;
        const overlapX = minGapX - Math.abs(self.x - them.x);
        const overlapY = minGapY - Math.abs(self.y - them.y);
        if (overlapX <= 0 || overlapY <= 0) continue;
        hits += 1;
        // 덜 겹친 축으로 밀어야 덜 흔들린다. 상대가 실내면 절반씩 나눠 민다.
        const share = OFFICIAL.has(other) ? 1 : 0.5;
        if (overlapX / minGapX < overlapY / minGapY) {
          self.x += overlapX * share * (self.x <= them.x ? -1 : 1);
        } else {
          self.y += overlapY * share * (self.y <= them.y ? -1 : 1);
        }
      }
    }
    if (hits === 0) break;
  }

  // 4. 밀어내기로도 안 풀린 자리는 바깥 노드 둘레를 나선으로 돌며 빈 칸을 찾는다.
  //    밀어내기는 두 이웃 사이에서 왔다 갔다 할 수 있어서, 마지막은 자리를 직접 고른다.
  const collides = (x: number, y: number, selfId: string) =>
    ids.some((other) => {
      if (other === selfId) return false;
      const them = pos.get(other)!;
      return Math.abs(x - them.x) < minGapX && Math.abs(y - them.y) < minGapY;
    });

  for (const id of indoorIds) {
    const self = pos.get(id)!;
    if (!collides(self.x, self.y, id)) continue;
    const anchorId = anchors.get(id);
    const base = anchorId && pos.has(anchorId) ? pos.get(anchorId)! : { ...self };
    let done = false;
    for (let ring = 1; ring <= 8 && !done; ring += 1) {
      for (let dy = -ring; dy <= ring && !done; dy += 1) {
        for (let dx = -ring; dx <= ring && !done; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          const x = base.x + dx * INDOOR_STEP_X;
          const y = base.y + dy * INDOOR_STEP_Y;
          if (collides(x, y, id)) continue;
          self.x = x;
          self.y = y;
          done = true;
        }
      }
    }
  }

  const byId = new Map(regions.map((r) => [r.id, r]));
  const placed: PlacedRegion[] = ids.map((id) => ({
    region: byId.get(id)!,
    x: Math.round(pos.get(id)!.x),
    y: Math.round(pos.get(id)!.y),
    major: OFFICIAL.get(id)?.major ?? false,
    indoor: !OFFICIAL.has(id),
    anchorId: OFFICIAL.has(id) ? null : (anchors.get(id) ?? null),
  }));

  // 꺾임 경로는 지역 바깥(격자 위쪽 -0.85칸 같은 곳)을 지나간다. 지역만으로 범위를
  // 잡으면 그 길이 화면 밖으로 잘리므로 중간점까지 넣어 범위를 넓힌다.
  const bendPoints = ROAD_BENDS.flatMap((b) => b.points);
  const xs = [...placed.map((p) => p.x), ...bendPoints.map((pt) => pt.x)];
  const ys = [...placed.map((p) => p.y), ...bendPoints.map((pt) => pt.y)];

  return {
    placed,
    bounds: {
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
    },
    displaced: placed.filter((p) => p.indoor && !p.anchorId).length,
  };
}
