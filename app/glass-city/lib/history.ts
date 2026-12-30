/**
 * 실행 취소 / 다시 실행용 기록.
 *
 * 값 자체는 들고 있지 않고 지나간 값과 되돌린 값만 쌓는다. 지금 값은 늘 화면
 * 상태(React state)가 들고 있고, 여기에는 그 바깥의 것만 둔다 — 그래야 두 곳이
 * 어긋날 일이 없다.
 *
 * 방 전체(가구 + 벽·바닥 색)를 한 덩어리로 넣어 쓴다. 가구 하나를 옮긴 것과
 * 벽 색을 바꾼 것을 따로 되돌리면 사용자가 순서를 못 쫓아간다.
 */

/** 지나간 값과 되돌린 값. */
export interface History<T> {
  past: T[];
  future: T[];
}

/** 기록을 몇 단계까지 들고 있을지. 이보다 오래된 것은 버린다. */
export const HISTORY_LIMIT = 50;

export function emptyHistory<T>(): History<T> {
  return { past: [], future: [] };
}

/**
 * 값을 바꾸기 직전에 부른다. 바뀌기 전 값을 쌓고, 되돌린 값은 버린다.
 *
 * 되돌린 뒤에 새로 뭔가를 하면 "다시 실행" 할 것이 없어지는 게 맞다 — 가지가
 * 갈라지면 어느 쪽으로 가야 할지 알 수 없다.
 */
export function record<T>(h: History<T>, before: T, limit = HISTORY_LIMIT): History<T> {
  const past = [...h.past, before];
  return { past: past.slice(Math.max(0, past.length - limit)), future: [] };
}

/** 한 단계 되돌린다. 되돌릴 게 없으면 null. */
export function undo<T>(h: History<T>, current: T): { history: History<T>; value: T } | null {
  if (!h.past.length) return null;
  const value = h.past[h.past.length - 1];
  return { history: { past: h.past.slice(0, -1), future: [current, ...h.future] }, value };
}

/** 되돌린 것을 한 단계 다시 실행한다. 다시 실행할 게 없으면 null. */
export function redo<T>(h: History<T>, current: T): { history: History<T>; value: T } | null {
  if (!h.future.length) return null;
  const value = h.future[0];
  return { history: { past: [...h.past, current], future: h.future.slice(1) }, value };
}

export const canUndo = <T,>(h: History<T>): boolean => h.past.length > 0;
export const canRedo = <T,>(h: History<T>): boolean => h.future.length > 0;
