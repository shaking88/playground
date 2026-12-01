/**
 * 빌라 방의 좌표계와 배치 계산.
 *
 * 이 파일에는 DOM 을 만지는 코드를 두지 않는다. 캔버스에 실제로 그리는 일은
 * furniture.ts 와 RoomBuilder.tsx 가 하고, 여기서는 좌표·정렬·히트테스트처럼
 * 테스트할 수 있는 계산만 다룬다.
 */

/** 게임의 배치 한계. 클라이언트 번들의 P = [[14,498],[20,500],[0,200]] 과 같다. */
export const BOUNDS = {
  x: [14, 498],
  y: [20, 500],
  z: [0, 200],
} as const;

/** 벽지 띠 높이. 벽지 스프라이트(base:214:f0)가 231x210 이다. */
export const WALL_H = 210;
/** 바닥 띠 높이. 바닥 스프라이트가 640x152 이다. */
export const FLOOR_H = 152;
export const CANVAS_W = 512;
export const CANVAS_H = WALL_H + FLOOR_H;
/** 바닥 띠가 시작하는 화면 y. */
export const FLOOR_TOP = WALL_H;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Math.round(v)));
}

export function clampX(x: number): number {
  return clamp(x, BOUNDS.x[0], BOUNDS.x[1]);
}

export function clampY(y: number): number {
  return clamp(y, BOUNDS.y[0], BOUNDS.y[1]);
}
