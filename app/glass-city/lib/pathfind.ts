import { REGION_BY_ID, REGIONS } from "./game-data";
import type { Direction } from "./types";

export const DIR_ARROW: Record<Direction, string> = {
  north: "↑",
  south: "↓",
  east: "→",
  west: "←",
  door: "문",
};

export const DIR_WORD: Record<Direction, string> = {
  north: "위",
  south: "아래",
  west: "왼쪽",
  east: "오른쪽",
  door: "문",
};

export interface Step {
  to: string;
  toName: string;
  direction: Direction;
  label: string;
}

/**
 * 출구를 따라 from 에서 to 까지 가는 최단 경로.
 *
 * 지역은 출구로 이어진 방향 그래프다. 대부분 왕복이지만 일방통행도 있어서, 걸어갈
 * 수 있는 방향(출구)만 따라 너비 우선으로 찾는다. 못 가면 null.
 */
export function findPath(fromId: string, toId: string): Step[] | null {
  if (fromId === toId) return [];
  const prev = new Map<string, { from: string; dir: Direction; label: string } | null>();
  prev.set(fromId, null);
  const queue = [fromId];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === toId) break;
    for (const exit of REGION_BY_ID.get(cur)?.exits ?? []) {
      if (prev.has(exit.to) || !REGION_BY_ID.has(exit.to)) continue;
      prev.set(exit.to, { from: cur, dir: exit.direction, label: exit.label });
      queue.push(exit.to);
    }
  }

  if (!prev.has(toId)) return null;

  const steps: Step[] = [];
  let node = toId;
  while (prev.get(node)) {
    const { from, dir, label } = prev.get(node)!;
    steps.push({ to: node, toName: REGION_BY_ID.get(node)?.name ?? node, direction: dir, label });
    node = from;
  }
  return steps.reverse();
}

/** 두 지역 사이 걸음 수(최단). 못 가면 Infinity. */
export function distance(fromId: string, toId: string): number {
  const path = findPath(fromId, toId);
  return path ? path.length : Infinity;
}

/**
 * 여러 지역을 한 바퀴 도는 순서를 정한다(가까운 곳부터, 탐욕적).
 *
 * 정확한 최단 순회(TSP)는 과하다. 시작점에서 가장 가까운 곳으로 계속 옮겨 가는
 * 간단한 방법으로 충분히 쓸 만한 동선을 만든다.
 */
export function planRoute(targetIds: string[], startId?: string): string[] {
  const targets = [...new Set(targetIds)].filter((id) => REGION_BY_ID.has(id));
  if (targets.length <= 1) return targets;

  const order: string[] = [];
  const remaining = new Set(targets);
  let current = startId && REGION_BY_ID.has(startId) ? startId : targets[0];
  if (!startId) {
    order.push(current);
    remaining.delete(current);
  }

  while (remaining.size > 0) {
    let best: string | null = null;
    let bestDist = Infinity;
    for (const id of remaining) {
      const d = distance(current, id);
      if (d < bestDist) {
        bestDist = d;
        best = id;
      }
    }
    if (best === null) break; // 닿을 수 없는 곳은 남겨 둔다.
    order.push(best);
    remaining.delete(best);
    current = best;
  }

  // 혹시 닿지 못한 곳이 있으면 뒤에 붙인다.
  for (const id of remaining) order.push(id);
  return order;
}

/** 출발 지역을 고를 때 쓸, 이름순 지역 목록. */
export const SELECTABLE_REGIONS = [...REGIONS]
  .filter((r) => r.name)
  .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
