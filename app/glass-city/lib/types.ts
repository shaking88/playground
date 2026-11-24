export type Direction = "north" | "south" | "east" | "west" | "door";

export interface Exit {
  id: string;
  to: string;
  label: string;
  direction: Direction;
}

export interface Facility {
  id: string;
  kind: string;
  name: string;
  radius: number;
  position: [number, number, number];
}

export interface Region {
  id: string;
  name: string;
  kind: string;
  world: string;
  look: string;
  scene: string | null;
  preview: string | null;
  spawn: [number, number, number] | null;
  walkBounds: [number, number, number, number] | null;
  maxAvatars: number | null;
  exits: Exit[];
  facilities: Facility[];
  seats: unknown[];
}

export interface Product {
  name: string;
  shop: string;
  floor: string;
  machine: string;
  price: number;
  kind: string;
  style: number;
  classNumber: number;
  colorMap: number[] | null;
  paintMode: string;
}

/** 격자 위에 놓인 지역 한 칸. */
export interface PlacedRegion {
  region: Region;
  x: number;
  y: number;
}

export interface MapLayout {
  placed: PlacedRegion[];
  /** 격자 범위 (양 끝 포함). */
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  /** 방향대로 놓을 수 없어 빈 칸으로 밀어낸 지역 수. */
  displaced: number;
}
