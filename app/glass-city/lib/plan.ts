import { ALL_ITEMS } from "./game-data";
import type { CatalogItem, Seller } from "./game-data";
import { findPath, planRoute } from "./pathfind";
import type { Step } from "./pathfind";

export const ITEM_BY_KEY = new Map(ALL_ITEMS.map((i) => [i.key, i]));

/** 한 아이템을 어디서 제일 싸게 사나. */
export function cheapestSeller(item: CatalogItem): Seller | null {
  let best: Seller | null = null;
  for (const s of item.sellers) {
    if (s.price === null) continue;
    if (best === null || s.price < best.price! || (s.price === best.price && s.region && !best.region)) {
      best = s;
    }
  }
  // 가격은 몰라도 파는 곳은 아는 경우(게임에서 확인 필요)엔 첫 판매처라도 쓴다.
  return best ?? item.sellers[0] ?? null;
}

export interface PlanLine {
  item: CatalogItem;
  seller: Seller | null;
  /** 단가. 모르면 null. */
  price: number | null;
  /** 사야 할 개수. */
  qty: number;
  /** 단가 × 개수. 단가를 모르면 null. */
  lineTotal: number | null;
}

export interface Stop {
  regionId: string;
  regionName: string;
  lines: PlanLine[];
}

export interface Leg {
  fromName: string;
  toName: string;
  steps: Step[];
}

export interface Plan {
  lines: PlanLine[];
  /** 가격을 아는 아이템들의 합계. */
  total: number;
  /** 가격을 모르는 아이템 수. */
  unknownCount: number;
  /** 어디서도 못 사는(판매처 미상) 아이템 수. */
  unbuyableCount: number;
  /** 들러야 할 지역을 가까운 순서로 정렬. */
  stops: Stop[];
  /** 지역과 지역 사이 이동 안내. */
  legs: Leg[];
}

/**
 * 장바구니(아이템 키와 개수)를 구매 계획으로 바꾼다.
 *
 * 각 아이템의 최저가 판매처를 고르고, 들러야 할 지역을 묶어 동선을 짠다.
 * startId 를 주면 거기서 출발하는 순서로 정렬한다.
 */
export function buildPlan(
  entries: { key: string; qty: number }[],
  startId?: string,
): Plan {
  const lines: PlanLine[] = [];
  for (const { key, qty } of entries) {
    if (qty <= 0) continue;
    const item = ITEM_BY_KEY.get(key);
    if (!item) continue;
    const seller = cheapestSeller(item);
    const price = seller?.price ?? null;
    lines.push({
      item,
      seller,
      price,
      qty,
      lineTotal: price === null ? null : price * qty,
    });
  }

  const total = lines.reduce((sum, l) => sum + (l.lineTotal ?? 0), 0);
  const unknownCount = lines.filter((l) => l.seller && l.price === null).length;
  const unbuyableCount = lines.filter((l) => !l.seller || !l.seller.region).length;

  // 지역별로 묶는다.
  const byRegion = new Map<string, Stop>();
  for (const line of lines) {
    const region = line.seller?.region;
    if (!region) continue;
    const stop =
      byRegion.get(region.id) ??
      byRegion.set(region.id, { regionId: region.id, regionName: region.name ?? region.id, lines: [] }).get(region.id)!;
    stop.lines.push(line);
  }

  const order = planRoute([...byRegion.keys()], startId);
  const stops = order.map((id) => byRegion.get(id)!).filter(Boolean);

  const legs: Leg[] = [];
  for (let i = 0; i < stops.length - 1; i += 1) {
    const path = findPath(stops[i].regionId, stops[i + 1].regionId);
    if (path) {
      legs.push({ fromName: stops[i].regionName, toName: stops[i + 1].regionName, steps: path });
    }
  }

  return { lines, total, unknownCount, unbuyableCount, stops, legs };
}
