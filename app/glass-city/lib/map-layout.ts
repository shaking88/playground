import type { Direction, MapLayout, PlacedRegion, Region } from "./types";

/** 지역 상자 한 칸의 크기와 간격 (픽셀). */
export const NODE_W = 112;
export const NODE_H = 52;
const GAP_X = 34;
const GAP_Y = 34;

/** 출구 방향이 가리키는 이웃의 상대 위치. */
const OFFSET: Partial<Record<Direction, [number, number]>> = {
  east: [NODE_W + GAP_X, 0],
  west: [-(NODE_W + GAP_X), 0],
  south: [0, NODE_H + GAP_Y],
  north: [0, -(NODE_H + GAP_Y)],
};

const PASSES = 600;
const EDGE_PULL = 0.5; // 출구가 원하는 자리로 끌어당기는 세기
const PUSH = 0.6; // 겹친 상자를 떼어내는 세기

interface Vec {
  x: number;
  y: number;
}

interface Edge {
  a: string;
  b: string;
  offset: [number, number];
}

/** 출구를 따라 너비 우선으로 퍼뜨려 대략의 시작 위치를 잡는다. */
function seedPositions(regions: Region[], edges: Edge[]): Map<string, Vec> {
  const pos = new Map<string, Vec>();
  const neighbors = new Map<string, Edge[]>();
  for (const e of edges) {
    if (!neighbors.has(e.a)) neighbors.set(e.a, []);
    neighbors.get(e.a)!.push(e);
  }

  // 출구가 가장 많은 지역에서 출발하면 중심이 가운데로 온다.
  const sorted = [...regions].sort((a, b) => b.exits.length - a.exits.length);

  for (const start of sorted) {
    if (pos.has(start.id)) continue;
    pos.set(start.id, { x: 0, y: 0 });
    const queue = [start.id];

    while (queue.length > 0) {
      const id = queue.shift()!;
      const here = pos.get(id)!;
      for (const edge of neighbors.get(id) ?? []) {
        if (pos.has(edge.b)) continue;
        pos.set(edge.b, { x: here.x + edge.offset[0], y: here.y + edge.offset[1] });
        queue.push(edge.b);
      }
    }
  }

  // 아직 못 놓은 지역(출구로 안 이어진 곳)은 한쪽에 늘어놓는다.
  let spare = 0;
  for (const r of regions) {
    if (pos.has(r.id)) continue;
    pos.set(r.id, { x: spare * (NODE_W + GAP_X), y: 1200 });
    spare += 1;
  }

  return pos;
}

/**
 * 지역을 지도 위에 배치한다.
 *
 * 게임에는 지역 좌표가 없고 "이 출구는 동쪽" 같은 방향만 있다. 게다가 실제 지형은
 * 격자가 아니라서(동쪽으로 계속 가면 제자리로 오는 순환로가 있다) 모든 방향을
 * 동시에 만족시킬 수 없다. 그래서 격자에 억지로 맞추는 대신, 출구는 제 방향으로
 * 당기고 겹친 상자는 밀어내기를 반복해 적당히 타협한 자리를 찾는다.
 */
export function layoutRegions(regions: Region[]): MapLayout {
  const known = new Set(regions.map((r) => r.id));

  const edges: Edge[] = [];
  for (const region of regions) {
    for (const exit of region.exits) {
      const offset = OFFSET[exit.direction];
      if (!offset || !known.has(exit.to)) continue;
      edges.push({ a: region.id, b: exit.to, offset });
    }
  }

  const pos = seedPositions(regions, edges);
  const ids = [...pos.keys()];

  const minGapX = NODE_W + 16;
  const minGapY = NODE_H + 14;

  /** 겹친 상자를 떼어낸다. 덜 겹친 축으로 밀어야 지도가 덜 흔들린다. 떼어낸 쌍의 수를 돌려준다. */
  function separate(strength: number): number {
    let hits = 0;
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const pa = pos.get(ids[i])!;
        const pb = pos.get(ids[j])!;
        const overlapX = minGapX - Math.abs(pa.x - pb.x);
        const overlapY = minGapY - Math.abs(pa.y - pb.y);
        if (overlapX <= 0 || overlapY <= 0) continue;
        hits += 1;

        if (overlapX / minGapX < overlapY / minGapY) {
          const push = (overlapX / 2) * strength * (pa.x <= pb.x ? 1 : -1);
          pa.x -= push;
          pb.x += push;
        } else {
          const push = (overlapY / 2) * strength * (pa.y <= pb.y ? 1 : -1);
          pa.y -= push;
          pb.y += push;
        }
      }
    }
    return hits;
  }

  for (let pass = 0; pass < PASSES; pass += 1) {
    // 뒤로 갈수록 당기는 힘을 줄인다. 큰 그림을 먼저 잡고 뒤에 자리를 다듬는다.
    const pull = EDGE_PULL * (1 - pass / PASSES);

    for (const { a, b, offset } of edges) {
      const pa = pos.get(a)!;
      const pb = pos.get(b)!;
      const dx = (pa.x + offset[0] - pb.x) * pull * 0.5;
      const dy = (pa.y + offset[1] - pb.y) * pull * 0.5;
      pb.x += dx;
      pb.y += dy;
      pa.x -= dx;
      pa.y -= dy;
    }

    separate(PUSH);
  }

  // 마지막으로 겹침만 남김없이 푼다. 여기서는 당기는 힘이 방해하지 않는다.
  for (let pass = 0; pass < 400 && separate(1) > 0; pass += 1);

  const byId = new Map(regions.map((r) => [r.id, r]));
  const placed: PlacedRegion[] = ids.map((id) => ({
    region: byId.get(id)!,
    x: Math.round(pos.get(id)!.x),
    y: Math.round(pos.get(id)!.y),
  }));

  const xs = placed.map((p) => p.x);
  const ys = placed.map((p) => p.y);

  return {
    placed,
    bounds: {
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
    },
    displaced: 0,
  };
}
