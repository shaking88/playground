"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./glass-city.module.css";
import ItemCombobox from "./ItemCombobox";
import { isOpaqueAt, PLACEABLE_ITEMS, spriteBoxOf } from "./lib/furniture";
import { HOME_SPRAYS } from "./lib/game-data";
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
  FLOOR_H,
  FLOOR_TOP,
  hitTest,
  sendToBack,
  toScreen,
} from "./lib/room";
import type { Placement } from "./lib/room";

interface Props {
  placements: Placement[];
  onChange: (next: Placement[]) => void;
  colors: RoomColors;
  onColors: (next: RoomColors) => void;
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
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null);

  const itemByKey = useMemo(
    () => new Map(PLACEABLE_ITEMS.map((i) => [i.key, i])),
    [],
  );

  const selected = placements.find((p) => p.id === selectedId) ?? null;
  const selectedItem = selected ? itemByKey.get(selected.itemKey) ?? null : null;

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

  /**
   * 화면 y(바닥 띠 안의 픽셀)를 방 y 로 되돌린다. `toScreen` 의 역변환이다.
   *
   * 좌우는 방 좌표와 화면 좌표가 그대로 같아서 섞어 써도 되지만, 앞뒤는
   * `toScreen` 이 480 범위(20~500)를 바닥 띠 152px 로 눌러 담아 그려서, 드래그
   * 중 화면 픽셀과 방 좌표를 그냥 더하고 빼면 끌림이 실제보다 훨씬 느려지고
   * 바닥 안쪽 상당수 좌표는 캔버스 안에서 마우스로 닿지도 못한다.
   */
  const screenYToRoomY = (sy: number): number => {
    const [y0, y1] = BOUNDS.y;
    const t = (sy - FLOOR_TOP) / FLOOR_H;
    return y0 + t * (y1 - y0);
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
      dragRef.current = { id: hit.id, dx: sx - hit.x, dy: sy - anchor.sy };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { sx, sy } = toCanvas(e);
    onChange(
      placements.map((p) =>
        p.id === drag.id
          ? { ...p, x: clampX(sx - drag.dx), y: clampY(screenYToRoomY(sy - drag.dy)) }
          : p,
      ),
    );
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
      onChange([...placements, p]);
      setSelectedId(p.id);
    },
    [placements, onChange],
  );

  const update = (id: string, patch: Partial<Placement>) => {
    onChange(placements.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const remove = (id: string) => {
    onChange(placements.filter((p) => p.id !== id));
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
                onColors({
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
                onColors({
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
              <button type="button" onClick={() => onChange(bringToFront(placements, selected.id))}>
                맨 앞으로
              </button>
              <button type="button" onClick={() => onChange(sendToBack(placements, selected.id))}>
                맨 뒤로
              </button>
            </div>
            <p className={styles.roomHint}>
              겹친 가구 중 누가 위에 올지 정해요. 누르지 않은 가구끼리는 앞뒤 순서 그대로예요.
            </p>
            <label>
              색
              <select
                value={selected.colorMap?.join(",") ?? ""}
                onChange={(e) =>
                  update(selected.id, {
                    colorMap: e.target.value ? e.target.value.split(",").map(Number) : null,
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
            <button
              type="button"
              className={styles.ghostBtn}
              onClick={() => update(selected.id, { facing: (selected.facing + 1) % 4 })}
            >
              방향 전환
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
