"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./glass-city.module.css";
import ItemCombobox from "./ItemCombobox";
import type { ComboOption } from "./ItemCombobox";
import { isOpaqueAt, PLACEABLE_ITEMS, spriteBoxOf } from "./lib/furniture";
import { BODY_SPRAYS, HAIR_SPRAYS, HOME_SPRAYS } from "./lib/game-data";
import type { CatalogItem } from "./lib/game-data";
// 기본색은 colorMap: null 로 두고 loadSurfaces 가 처리한다. WALL_DEFAULTS·
// FLOOR_DEFAULTS 를 여기서 쓸 일이 없어 import 하지 않는다.
import { drawRoom } from "./lib/room-render";
import type { RoomColors } from "./lib/room-render";
import {
  BOUNDS,
  bringToFront,
  CANVAS_H,
  CANVAS_W,
  clampX,
  clampY,
  clampZ,
  fromScreen,
  stepBackward,
  stepForward,
  hitTest,
  sendToBack,
  toScreen,
} from "./lib/room";
import type { Placement } from "./lib/room";
import { canRedo, canUndo, emptyHistory, record, redo, undo } from "./lib/history";
import type { History } from "./lib/history";

/** 되돌리기 한 칸 — 가구와 벽·바닥 색을 한 덩어리로 본다. */
interface RoomSnapshot {
  placements: Placement[];
  colors: RoomColors;
}

interface Props {
  placements: Placement[];
  onChange: (next: Placement[]) => void;
  colors: RoomColors;
  onColors: (next: RoomColors) => void;
}

/**
 * 이 아이템에 쓸 수 있는 스프레이 묶음.
 *
 * 게임의 스프레이는 몸(canType 0)·머리(1)·집(2)용으로 나뉜다. 바닥에 놓인 물건은
 * 집용으로 칠하지만, 머리는 머리용으로도 칠할 수 있고 착용 장식은 몸용으로도
 * 칠할 수 있다 — 실제 빌라의 고사리 머리 40개도 집용(짙은 녹색·바다색) 31개와
 * 머리용(청록색) 9개가 섞여 있다.
 */
function sprayGroupsFor(
  item: CatalogItem | null,
): { label: string; sprays: typeof HOME_SPRAYS }[] {
  const groups = [{ label: "집용", sprays: HOME_SPRAYS }];
  if (item?.kind === "head") groups.push({ label: "머리용", sprays: HAIR_SPRAYS });
  if (item?.kind === "accessory" || item?.kind === "body")
    groups.push({ label: "몸용", sprays: BODY_SPRAYS });
  return groups.filter((g) => g.sprays.length > 0);
}

/** colorMap 을 콤보박스 키로 쓴다 — 같은 색이 여러 묶음에 있어도 갈린다. */
const sprayKey = (label: string, colorMap: number[]): string => `${label}:${colorMap.join(",")}`;

/**
 * 고를 수 있는 스프레이를 검색용 한 줄 목록으로 편다.
 *
 * 머리까지 치면 45가지라 펼침 목록으로는 못 찾는다. 이름 앞에 묶음을 붙여 둬서
 * "머리용" 으로도 "바다" 로도 걸러진다.
 */
function sprayOptionsFor(item: CatalogItem | null): ComboOption[] {
  return sprayGroupsFor(item).flatMap((g) =>
    g.sprays.map((sp) => ({
      key: sprayKey(g.label, sp.colorMap),
      name: `${g.label} · ${sp.name}`,
      swatch: sp.swatch,
      price: sp.price,
    })),
  );
}

/** 콤보박스 키에서 colorMap 을 되뽑는다. */
function colorMapFromKey(key: string): number[] | null {
  const body = key.slice(key.indexOf(":") + 1);
  if (!body) return null;
  const nums = body.split(",").map(Number);
  return nums.length === 16 && nums.every(Number.isFinite) ? nums : null;
}

/** 방 가운데 즈음. 새 가구를 여기에 놓는다. */
const DROP_X = 256;
const DROP_Y = 260;

let seq = 0;
function nextId(): string {
  seq += 1;
  return `p${Date.now().toString(36)}-${seq}`;
}

interface DrawArgs {
  placements: Placement[];
  items: Map<string, CatalogItem>;
  colors: RoomColors;
  selectedId: string | null;
}

export default function RoomBuilder({ placements, onChange, colors, onColors }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const dragRef = useRef<{ id: string; dx: number; dy: number; lastSy: number } | null>(null);
  const [history, setHistory] = useState<History<RoomSnapshot>>(() => emptyHistory<RoomSnapshot>());
  const [askClear, setAskClear] = useState(false);

  // 지금 값을 ref 로도 들고 있는다. 키보드 핸들러는 한 번만 붙이는데, 클로저가
  // 처음 렌더의 placements 를 붙잡으면 Ctrl+Z 가 옛 값으로 되돌려 버린다.
  // 렌더 중에 ref 를 건드리면 안 되므로 그리기와 같은 시점(effect)에 맞춘다.
  const nowRef = useRef<RoomSnapshot>({ placements, colors });
  useEffect(() => {
    nowRef.current = { placements, colors };
  }, [placements, colors]);

  /** 바꾸기 전 상태를 기록하고 적용한다. 모든 편집은 이걸 거친다. */
  const commit = useCallback(
    (next: Partial<RoomSnapshot>) => {
      setHistory((h) => record(h, nowRef.current));
      if (next.placements) onChange(next.placements);
      if (next.colors) onColors(next.colors);
    },
    [onChange, onColors],
  );

  const applySnapshot = useCallback(
    (snap: RoomSnapshot) => {
      onChange(snap.placements);
      onColors(snap.colors);
      setSelectedId((id) => (snap.placements.some((p) => p.id === id) ? id : null));
    },
    [onChange, onColors],
  );

  const doUndo = useCallback(() => {
    setHistory((h) => {
      const r = undo(h, nowRef.current);
      if (!r) return h;
      applySnapshot(r.value);
      return r.history;
    });
  }, [applySnapshot]);

  const doRedo = useCallback(() => {
    setHistory((h) => {
      const r = redo(h, nowRef.current);
      if (!r) return h;
      applySnapshot(r.value);
      return r.history;
    });
  }, [applySnapshot]);

  const commitColors = useCallback(
    (next: RoomColors) => {
      setHistory((h) => record(h, nowRef.current));
      onColors(next);
    },
    [onColors],
  );

  const clearAll = useCallback(() => {
    commit({ placements: [] });
    setSelectedId(null);
    setAskClear(false);
  }, [commit]);

  // Ctrl+Z / Ctrl+Shift+Z. 입력칸 안에서는 브라우저 기본 되돌리기를 막지 않는다.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z") return;
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      e.preventDefault();
      if (e.shiftKey) doRedo();
      else doUndo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doUndo, doRedo]);

  const itemByKey = useMemo(
    () => new Map(PLACEABLE_ITEMS.map((i) => [i.key, i])),
    [],
  );

  const selected = placements.find((p) => p.id === selectedId) ?? null;
  const selectedItem = selected ? itemByKey.get(selected.itemKey) ?? null : null;
  const sprayOptions = useMemo(() => sprayOptionsFor(selectedItem), [selectedItem]);
  // 지금 칠해진 색이 목록의 어느 줄인지 — colorMap 이 같은 줄을 찾는다.
  const currentSprayKey =
    (selected?.colorMap &&
      sprayOptions.find((o) => colorMapFromKey(o.key)?.join(",") === selected.colorMap?.join(","))
        ?.key) ||
    "";

  // drawRoom 은 안에서 await loadSprite(...) 를 쓰는 비동기 함수라, 끝나기 전에
  // 또 부르면 두 번의 그리기가 같은 캔버스 컨텍스트에 겹쳐 들어가 화면이 깨진다.
  // busy 플래그로 한 번에 한 그리기만 돌리고, 그리는 동안 들어온 요청은 queued 에
  // 마지막 것만 남겨 두었다가 끝나는 대로 이어 그린다 — 중간 요청은 버려도 되지만
  // 가장 마지막 상태는 반드시 그려지게 한다.
  const drawStateRef = useRef<{ busy: boolean; queued: DrawArgs | null }>({
    busy: false,
    queued: null,
  });

  const requestDraw = useCallback((cx: CanvasRenderingContext2D, args: DrawArgs) => {
    const state = drawStateRef.current;
    if (state.busy) {
      state.queued = args;
      return;
    }
    state.busy = true;
    const run = (a: DrawArgs) => {
      void drawRoom(cx, a)
        .catch(() => {
          /* 한 번 못 그려도 다음 요청은 계속 돈다 */
        })
        .then(() => {
          const next = state.queued;
          state.queued = null;
          if (next) run(next);
          else state.busy = false;
        });
    };
    run(args);
  }, []);

  // 배치·색이 바뀌면 다시 그린다. 스프라이트를 받는 동안에도 몇 프레임 더 그린다.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cx = canvas.getContext("2d");
    if (!cx) return;

    let alive = true;
    let frames = 0;
    const args: DrawArgs = { placements, items: itemByKey, colors, selectedId };
    const tick = () => {
      if (!alive) return;
      requestDraw(cx, args);
      frames += 1;
      // 스프라이트가 늦게 도착할 수 있어 잠깐 더 돌린다.
      if (frames < 30) requestAnimationFrame(tick);
    };
    tick();
    return () => {
      alive = false;
    };
  }, [placements, colors, selectedId, itemByKey, requestDraw]);

  /** 캔버스 좌표로 바꾼다. CSS 로 확대돼 있어도 맞게. */
  const toCanvas = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget;
    const r = canvas.getBoundingClientRect();
    return {
      sx: ((e.clientX - r.left) / r.width) * CANVAS_W,
      sy: ((e.clientY - r.top) / r.height) * CANVAS_H,
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { sx, sy } = toCanvas(e);
    const hit = hitTest(
      placements,
      sx,
      sy,
      (p) => {
        const item = itemByKey.get(p.itemKey);
        return item ? spriteBoxOf(item, p.colorMap, p.facing) : null;
      },
      (p, lx, ly) => {
        const item = itemByKey.get(p.itemKey);
        return item ? isOpaqueAt(item, p.colorMap, p.facing, lx, ly) : false;
      },
    );
    setSelectedId(hit?.id ?? null);
    if (hit) {
      // dx 는 좌우라 방 좌표 그대로 빼도 되지만, dy 는 반드시 화면 좌표(anchor.sy)로
      // 재야 한다 — hit.y(방 좌표)를 바로 쓰면 위 설명대로 어긋난다.
      const anchor = toScreen(hit.x, hit.y, hit.z);
      // 끄는 동안은 기록하지 않고 시작할 때 한 번만 쌓는다. 프레임마다 쌓으면
      // Ctrl+Z 를 수십 번 눌러야 끌기 하나가 되돌아간다.
      setHistory((h) => record(h, nowRef.current));
      dragRef.current = { id: hit.id, dx: sx - hit.x, dy: sy - anchor.sy, lastSy: sy };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { sx, sy } = toCanvas(e);
    // 화면의 한 점을 앞뒤와 높이로 함께 푼다 — 앞뒤만 쓰면 세로로 92px 밖에 못 가서
    // 아무리 끌어도 화면 중간까지만 올라간다. Shift 를 누르면 높이만 바꾼다.
    const next = fromScreen(sx - drag.dx, sy - drag.dy);
    onChange(
      placements.map((p) =>
        p.id === drag.id
          ? e.shiftKey
            ? { ...p, z: clampZ(p.z + (drag.lastSy - sy)) }
            : { ...p, x: next.x, y: next.y, z: next.z }
          : p,
      ),
    );
    drag.lastSy = sy;
  };

  const endDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current) e.currentTarget.releasePointerCapture(e.pointerId);
    dragRef.current = null;
  };

  const place = useCallback(
    (item: CatalogItem) => {
      const p: Placement = {
        id: nextId(),
        itemKey: item.key,
        x: DROP_X,
        y: DROP_Y,
        z: 0,
        seq: 0,
        facing: 0,
        colorMap: null,
      };
      // 새로 놓은 가구는 늘 맨 앞에 둔다. 방 가운데(앞뒤 260)에 떨어지는데,
      // 그보다 앞에 있는 가구가 있으면 그 뒤에 가려져 방금 놓은 게 안 보인다.
      commit({ placements: bringToFront([...placements, p], p.id) });
      setSelectedId(p.id);
    },
    [placements, commit],
  );

  const update = (id: string, patch: Partial<Placement>) => {
    commit({ placements: placements.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  };

  const remove = (id: string) => {
    commit({ placements: placements.filter((p) => p.id !== id) });
    if (selectedId === id) setSelectedId(null);
  };

  /** 선택된 가구를 방향키로 1px 민다(PageUp/PageDown 은 높이). 캔버스를 못 쓰는 상황을 위한 길이다. */
  const onListKeyDown = (e: React.KeyboardEvent) => {
    if (!selected) return;
    const step = e.shiftKey ? 10 : 1;
    const moves: Record<string, Partial<Placement>> = {
      ArrowLeft: { x: clampX(selected.x - step) },
      ArrowRight: { x: clampX(selected.x + step) },
      ArrowUp: { y: clampY(selected.y - step) },
      ArrowDown: { y: clampY(selected.y + step) },
      // 높이는 PageUp/PageDown 으로 올리고 내린다. Shift 는 이미 10px 씩 움직이는 데 쓴다.
      PageUp: { z: clampZ(selected.z + step) },
      PageDown: { z: clampZ(selected.z - step) },
    };
    const patch = moves[e.key];
    if (patch) {
      e.preventDefault();
      update(selected.id, patch);
    }
  };

  return (
    <div className={styles.roomTab}>
      <section className={styles.roomStage}>
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className={styles.roomCanvas}
          aria-label="빌라 방 미리보기"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />
        <p className={styles.muted}>
          가구를 끌어 옮길 수 있어요. 오른쪽 목록에서 고른 뒤 방향키로도 밀 수 있어요.
        </p>

        <div className={styles.roomSurfaces}>
          <label>
            벽지
            <select
              value={colors.wall?.join(",") ?? ""}
              onChange={(e) =>
                commitColors({
                  ...colors,
                  wall: e.target.value ? e.target.value.split(",").map(Number) : null,
                })
              }
            >
              <option value="">기본색</option>
              {HOME_SPRAYS.map((s) => (
                <option key={s.name} value={s.colorMap.join(",")}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            바닥
            <select
              value={colors.floor?.join(",") ?? ""}
              onChange={(e) =>
                commitColors({
                  ...colors,
                  floor: e.target.value ? e.target.value.split(",").map(Number) : null,
                })
              }
            >
              <option value="">기본색</option>
              {HOME_SPRAYS.map((s) => (
                <option key={s.name} value={s.colorMap.join(",")}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <aside className={styles.roomSide}>
        <div className={styles.roomHistoryRow}>
          <button
            type="button"
            onClick={doUndo}
            disabled={!canUndo(history)}
            title="실행 취소 (Ctrl+Z)"
          >
            ↶ 실행 취소
          </button>
          <button
            type="button"
            onClick={doRedo}
            disabled={!canRedo(history)}
            title="다시 실행 (Ctrl+Shift+Z)"
          >
            ↷ 다시 실행
          </button>
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={() => setAskClear(true)}
            disabled={placements.length === 0}
          >
            전체 지우기
          </button>
        </div>
        {askClear && (
          <p className={styles.roomConfirm} role="alert">
            놓은 가구 {placements.length}개를 모두 뺄까요?{" "}
            <button type="button" className={styles.dangerBtn} onClick={clearAll}>
              전부 빼기
            </button>{" "}
            <button type="button" onClick={() => setAskClear(false)}>
              그만두기
            </button>
            <small>실행 취소로 되돌릴 수 있어요.</small>
          </p>
        )}

        <h3 className={styles.sideTitle}>아이템 놓기</h3>
        <ItemCombobox
          options={PLACEABLE_ITEMS}
          value=""
          onChange={(key) => {
            const item = itemByKey.get(key);
            if (item) place(item);
          }}
          placeholder="아이템 찾기"
        />

        {selected && (
          <div className={styles.roomInspector}>
            <h3 className={styles.sideTitle}>{selectedItem?.name ?? "선택한 가구"}</h3>
            <label>
              좌우
              <input
                type="number"
                value={selected.x}
                onChange={(e) => update(selected.id, { x: clampX(Number(e.target.value)) })}
              />
            </label>
            <label>
              앞뒤
              <input
                type="number"
                value={selected.y}
                onChange={(e) => update(selected.id, { y: clampY(Number(e.target.value)) })}
              />
            </label>
            <label>
              높이
              <input
                type="number"
                min={BOUNDS.z[0]}
                max={BOUNDS.z[1]}
                value={selected.z}
                onChange={(e) => update(selected.id, { z: clampZ(Number(e.target.value)) })}
              />
              <input
                aria-label="높이 조절"
                type="range"
                min={BOUNDS.z[0]}
                max={BOUNDS.z[1]}
                value={selected.z}
                onChange={(e) => update(selected.id, { z: clampZ(Number(e.target.value)) })}
              />
            </label>
            <p className={styles.roomHint}>높이 값이 클수록 위로 올라가요.</p>
            <div className={styles.roomStackRow}>
              <button type="button" onClick={() => commit({ placements: sendToBack(placements, selected.id) })}>
                맨 뒤
              </button>
              <button type="button" onClick={() => commit({ placements: stepBackward(placements, selected.id) })}>
                뒤로
              </button>
              <button type="button" onClick={() => commit({ placements: stepForward(placements, selected.id) })}>
                앞으로
              </button>
              <button type="button" onClick={() => commit({ placements: bringToFront(placements, selected.id) })}>
                맨 앞
              </button>
            </div>
            <p className={styles.roomHint}>
              겹친 가구 중 누가 위에 올지 정해요. 게임의 꾸미기 창과 같은 네 가지예요.
              한 칸씩 옮기면 그 방의 순서가 굳어서, 그 뒤로는 앞뒤를 바꿔도 순서는 이 버튼으로만 바뀌어요.
            </p>
            <div className={styles.roomSprayPick}>
              <span className={styles.roomSprayLabel}>색</span>
              <ItemCombobox
                options={sprayOptions}
                value={currentSprayKey}
                onChange={(key) =>
                  update(selected.id, { colorMap: key ? colorMapFromKey(key) : null })
                }
                placeholder="스프레이 이름 검색…"
              />
            </div>
            <p className={styles.roomHint}>
              비워 두면 기본색이에요. 묶음 이름(집용·머리용)으로도 걸러져요.
            </p>
            <label className={styles.roomCheck}>
              <input
                type="checkbox"
                checked={selected.facing === 1}
                onChange={(e) => update(selected.id, { facing: e.target.checked ? 1 : 0 })}
              />
              좌우 뒤집기
            </label>
          </div>
        )}

        <h3 className={styles.sideTitle}>배치한 가구 {placements.length}개</h3>
        {placements.length === 0 ? (
          <p className={styles.muted}>위에서 가구를 골라 방에 놓아 보세요.</p>
        ) : (
          <ul className={styles.roomList} onKeyDown={onListKeyDown}>
            {placements.map((p) => {
              const item = itemByKey.get(p.itemKey);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className={p.id === selectedId ? styles.roomListSel : styles.roomListBtn}
                    aria-pressed={p.id === selectedId}
                    onClick={() => setSelectedId(p.id)}
                  >
                    {item?.name ?? p.itemKey}
                  </button>
                  <button
                    type="button"
                    className={styles.cartRemove}
                    aria-label={`${item?.name ?? "가구"} 빼기`}
                    onClick={() => remove(p.id)}
                  >
                    ✕
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>
    </div>
  );
}
