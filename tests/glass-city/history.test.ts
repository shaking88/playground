import { describe, expect, it } from "vitest";
import {
  canRedo,
  canUndo,
  emptyHistory,
  record,
  redo,
  undo,
} from "../../app/glass-city/lib/history";

describe("emptyHistory", () => {
  it("처음에는 되돌릴 것도 다시 실행할 것도 없다", () => {
    const h = emptyHistory<number>();
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
    expect(undo(h, 1)).toBeNull();
    expect(redo(h, 1)).toBeNull();
  });
});

describe("record", () => {
  it("바뀌기 전 값을 쌓는다", () => {
    const h = record(emptyHistory<number>(), 1);
    expect(h.past).toEqual([1]);
    expect(canUndo(h)).toBe(true);
  });

  it("새로 기록하면 다시 실행할 것은 버린다", () => {
    let h = record(emptyHistory<number>(), 1);
    const back = undo(h, 2)!;
    expect(canRedo(back.history)).toBe(true);
    h = record(back.history, 9);
    expect(h.future).toEqual([]);
    expect(canRedo(h)).toBe(false);
  });

  it("한계를 넘으면 오래된 것부터 버린다", () => {
    let h = emptyHistory<number>();
    for (let i = 0; i < 5; i += 1) h = record(h, i, 3);
    expect(h.past).toEqual([2, 3, 4]);
  });
});

describe("undo / redo", () => {
  it("되돌리면 직전 값을 주고 지금 값을 다시 실행 쪽에 넣는다", () => {
    const h = record(emptyHistory<number>(), 1);
    const r = undo(h, 2)!;
    expect(r.value).toBe(1);
    expect(r.history.past).toEqual([]);
    expect(r.history.future).toEqual([2]);
  });

  it("다시 실행하면 되돌리기 전 값으로 돌아온다", () => {
    const h = record(emptyHistory<number>(), 1);
    const back = undo(h, 2)!;
    const fwd = redo(back.history, back.value)!;
    expect(fwd.value).toBe(2);
    expect(fwd.history.past).toEqual([1]);
    expect(fwd.history.future).toEqual([]);
  });

  it("여러 단계를 쌓고 순서대로 되돌린다", () => {
    let h = emptyHistory<string>();
    h = record(h, "a");
    h = record(h, "b");
    const r1 = undo(h, "c")!;
    expect(r1.value).toBe("b");
    const r2 = undo(r1.history, r1.value)!;
    expect(r2.value).toBe("a");
    expect(undo(r2.history, r2.value)).toBeNull();
  });

  it("되돌린 뒤 끝까지 다시 실행하면 원래 값이다", () => {
    let h = emptyHistory<string>();
    h = record(h, "a");
    h = record(h, "b");
    const r1 = undo(h, "c")!;
    const r2 = undo(r1.history, r1.value)!;
    const f1 = redo(r2.history, r2.value)!;
    const f2 = redo(f1.history, f1.value)!;
    expect(f2.value).toBe("c");
    expect(canRedo(f2.history)).toBe(false);
  });

  it("원본 기록을 바꾸지 않는다", () => {
    const h = record(emptyHistory<number>(), 1);
    undo(h, 2);
    expect(h.past).toEqual([1]);
    expect(h.future).toEqual([]);
  });
});
