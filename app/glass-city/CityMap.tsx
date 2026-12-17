"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./glass-city.module.css";
import { layoutRegions, NODE_H, NODE_W, ROAD_BENDS, shortLabel } from "./lib/map-layout";
import {
  REGIONS,
  VENDOR_SKUS,
  facilityLabel,
  imageFor,
  kindLabel,
  productForSku,
  productsInRegion,
  vendorStockUnknown,
} from "./lib/game-data";
import { DIR_ARROW, SELECTABLE_REGIONS, findPath } from "./lib/pathfind";
import type { PlacedRegion } from "./lib/types";

const PADDING = 60;

/** 실내 상자는 바깥 노드보다 작게 그린다. 배치 계산은 큰 상자 기준이라 겹치지 않는다. */
const INDOOR_W = 94;
const INDOOR_H = 38;

/** 게임에서 누르는 방향키와 출구 방향을 맞춰 놓은 표. */
const ARROW: Record<string, { glyph: string; tick: string; label: string }> = {
  north: { glyph: "↑", tick: "tickNorth", label: "위" },
  south: { glyph: "↓", tick: "tickSouth", label: "아래" },
  west: { glyph: "←", tick: "tickWest", label: "왼쪽" },
  east: { glyph: "→", tick: "tickEast", label: "오른쪽" },
};

const DPAD_ORDER = ["north", "west", "east", "south"] as const;

/** 길을 그릴 때 상자 가운데에서 선을 뺀다. */
function center(p: PlacedRegion, originX: number, originY: number) {
  return { cx: p.x - originX + NODE_W / 2, cy: p.y - originY + NODE_H / 2 };
}

interface Point {
  cx: number;
  cy: number;
}

/** 화살촉이 상자에 파묻히지 않게 띄우는 간격. */
const ARROW_GAP = 5;

/** a 의 중심에서 b 쪽으로 갔을 때 a 상자 테두리와 만나는 점. */
function edgeToward(a: Point, b: Point): Point {
  const dx = b.cx - a.cx;
  const dy = b.cy - a.cy;
  const len = Math.hypot(dx, dy);
  if (len === 0) return a;

  const t = Math.min(
    Math.abs(dx) > 0.01 ? NODE_W / 2 / Math.abs(dx) : Infinity,
    Math.abs(dy) > 0.01 ? NODE_H / 2 / Math.abs(dy) : Infinity,
  );
  const gap = ARROW_GAP / len;
  return { cx: a.cx + dx * (t + gap), cy: a.cy + dy * (t + gap) };
}

/** 꺾임 중간점을 선 끝점과 같은 모양으로 맞춘다. */
function toPoint(pt: { x: number; y: number }): Point {
  return { cx: pt.x, cy: pt.y };
}

/** 점 사이 거리 — 꺾임 경로를 어느 끝에서 시작할지 고를 때 쓴다. */
function near(a: Point, pt: { x: number; y: number }): number {
  return Math.hypot(a.cx - pt.x, a.cy - pt.y);
}

/** 화살촉 색깔별로 하나씩 둔다. SVG 마커는 선 색을 물려받지 않는다. */
const MARKERS = [
  ["mk-plain", "#4a5170"],
  ["mk-skew", "#7a5a3a"],
  ["mk-door", "#d08c3c"],
  ["mk-major", "#e2762f"],
  ["mk-active", "#f0b429"],
] as const;

interface Props {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

export default function CityMap({ selectedId, onSelect }: Props) {
  const [query, setQuery] = useState("");
  const [zoom, setZoom] = useState(0);
  const [destId, setDestId] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const fitted = useRef(false);

  // 고른 지역에서 목적지까지 가는 길.
  const route = useMemo(() => {
    if (!selectedId || !destId || selectedId === destId) return null;
    return findPath(selectedId, destId);
  }, [selectedId, destId]);

  // 배치 계산은 무겁다(약 130ms). 한 번만 하고 재사용한다.
  const layout = useMemo(() => layoutRegions(REGIONS), []);

  const originX = layout.bounds.minX - PADDING;
  const originY = layout.bounds.minY - PADDING;
  const width = layout.bounds.maxX - originX + NODE_W + PADDING;
  const height = layout.bounds.maxY - originY + NODE_H + PADDING;

  const placedById = useMemo(
    () => new Map(layout.placed.map((p) => [p.region.id, p])),
    [layout],
  );

  // 공식 지도에서 길이 꺾이는 구간. 두 지역 사이를 직선 대신 이 점들을 거쳐 잇는다.
  const bendByPair = useMemo(() => {
    const map = new Map<string, { x: number; y: number }[]>();
    for (const bend of ROAD_BENDS) map.set([bend.a, bend.b].sort().join("|"), bend.points);
    return map;
  }, []);

  /**
   * 그릴 길 목록.
   *
   * 대부분의 길은 양쪽에 출구가 하나씩 있는 왕복길이라 한 번만 그리고 화살촉을
   * 양끝에 단다. 한쪽에만 출구가 있으면 그쪽으로만 화살촉을 단다.
   */
  const links = useMemo(() => {
    const placedById = new Map(layout.placed.map((p) => [p.region.id, p]));
    const hasExit = new Set(
      layout.placed.flatMap((p) => p.region.exits.map((e) => `${p.region.id}>${e.to}`)),
    );

    return layout.placed.flatMap((p) =>
      p.region.exits.flatMap((exit) => {
        const target = placedById.get(exit.to);
        if (!target) return [];

        const twoWay = hasExit.has(`${exit.to}>${p.region.id}`);
        // 왕복길은 두 번 나오니 한쪽에서만 그린다.
        if (twoWay && p.region.id > exit.to) return [];

        const a = center(p, originX, originY);
        const b = center(target, originX, originY);

        const step =
          exit.direction === "east"
            ? [1, 0]
            : exit.direction === "west"
              ? [-1, 0]
              : exit.direction === "south"
                ? [0, 1]
                : exit.direction === "north"
                  ? [0, -1]
                  : null;

        // 실제 지형에 순환로가 있어서 모든 방향을 그림으로 맞출 수는 없다.
        // 어긋난 길은 따로 칠해 "그림 위치는 참고용" 임을 알린다.
        const skewed =
          step !== null &&
          (step[0] !== 0
            ? Math.sign(b.cx - a.cx) !== step[0]
            : Math.sign(b.cy - a.cy) !== step[1]);

        // 공식 지도가 큰길로 칠한 두 곳을 잇는 길만 큰길로 그린다.
        const major = p.major && target.major;
        const bendRaw = bendByPair.get([p.region.id, exit.to].sort().join("|"));
        // 중간점은 지도 전체 좌표라 캔버스 원점만큼 옮겨 쓴다. 길은 방향이 없어서
        // 저장된 차례가 반대일 수 있다 — 가까운 끝에서 시작하도록 뒤집어 준다.
        const shifted = bendRaw?.map((pt) => ({ x: pt.x - originX, y: pt.y - originY })) ?? null;
        const bendPoints =
          shifted && shifted.length > 1 && near(a, shifted[shifted.length - 1]) < near(a, shifted[0])
            ? [...shifted].reverse()
            : shifted;

        return [
          {
            key: `${p.region.id}-${exit.id}`,
            from: p.region.id,
            to: exit.to,
            isDoor: exit.direction === "door",
            twoWay,
            skewed,
            major,
            bend: bendPoints,
            // 꺾임 길은 옆 지역이 아니라 첫·마지막 중간점 쪽으로 나가야 길과 이어진다.
            start: edgeToward(a, bendPoints ? toPoint(bendPoints[0]) : b),
            end: edgeToward(b, bendPoints ? toPoint(bendPoints[bendPoints.length - 1]) : a),
          },
        ];
      }),
    );
  }, [layout, originX, originY, bendByPair]);

  const matches = useMemo(() => {
    const q = query.trim();
    if (!q) return new Set<string>();
    return new Set(
      REGIONS.filter((r) => r.name?.includes(q) || r.id.includes(q)).map((r) => r.id),
    );
  }, [query]);

  // 지도가 화면보다 한참 넓다. 처음 열 때 전체가 들어오도록 맞추고 가운데로 보낸다.
  useEffect(() => {
    const box = scrollRef.current;
    if (fitted.current || !box) return;
    fitted.current = true;

    const fit = Math.min(box.clientWidth / width, box.clientHeight / height);
    const next = Math.max(0.3, Math.min(1, Number(fit.toFixed(2))));
    setZoom(next);
    box.scrollTo({
      left: (width * next - box.clientWidth) / 2,
      top: (height * next - box.clientHeight) / 2,
    });
  }, [width, height]);

  // 스페이스+드래그로 지도를 끌어 옮기고, Ctrl+휠로 커서 기준 확대·축소한다.
  const zoomRef = useRef(zoom);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;

    let spaceHeld = false;
    let panning = false;
    let last = { x: 0, y: 0 };

    const onKeyDown = (e: KeyboardEvent) => {
      // 입력칸에 쓰는 중이면 스페이스는 그대로 둔다.
      const el = document.activeElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA"))
        return;
      if (e.code === "Space") {
        spaceHeld = true;
        box.style.cursor = "grab";
        e.preventDefault();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        spaceHeld = false;
        panning = false;
        box.style.cursor = "";
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!spaceHeld) return;
      panning = true;
      last = { x: e.clientX, y: e.clientY };
      box.style.cursor = "grabbing";
      box.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!panning) return;
      box.scrollLeft -= e.clientX - last.x;
      box.scrollTop -= e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = () => {
      if (panning) {
        panning = false;
        box.style.cursor = spaceHeld ? "grab" : "";
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return; // Ctrl 없이는 보통 스크롤
      e.preventDefault();
      const prev = zoomRef.current;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const next = Math.max(0.2, Math.min(1.8, Number((prev * factor).toFixed(3))));
      if (next === prev) return;

      // 커서 아래 지점이 제자리에 있도록 스크롤을 맞춘다.
      const rect = box.getBoundingClientRect();
      const cx = e.clientX - rect.left + box.scrollLeft;
      const cy = e.clientY - rect.top + box.scrollTop;
      const ratio = next / prev;
      setZoom(next);
      requestAnimationFrame(() => {
        box.scrollLeft = cx * ratio - (e.clientX - rect.left);
        box.scrollTop = cy * ratio - (e.clientY - rect.top);
      });
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    box.addEventListener("pointerdown", onPointerDown);
    box.addEventListener("pointermove", onPointerMove);
    box.addEventListener("pointerup", onPointerUp);
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      box.removeEventListener("pointerdown", onPointerDown);
      box.removeEventListener("pointermove", onPointerMove);
      box.removeEventListener("pointerup", onPointerUp);
      box.removeEventListener("wheel", onWheel);
    };
  }, []);

  // 고른 지역이 화면 밖이면 보이도록 스크롤한다.
  useEffect(() => {
    if (!selectedId) return;
    const spot = placedById.get(selectedId);
    const box = scrollRef.current;
    if (!spot || !box) return;
    box.scrollTo({
      left: (spot.x - originX) * zoom - box.clientWidth / 2 + (NODE_W * zoom) / 2,
      top: (spot.y - originY) * zoom - box.clientHeight / 2,
      behavior: "smooth",
    });
  }, [selectedId, placedById, originX, originY, zoom]);

  const selected = selectedId ? placedById.get(selectedId)?.region ?? null : null;
  const selectedProducts = selected ? productsInRegion(selected) : [];
  const neighbors = selected?.exits ?? [];

  return (
    <div className={styles.mapTab}>
      <div className={styles.mapControls}>
        <input
          className={styles.search}
          type="search"
          placeholder="지역 이름 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <span className={styles.muted}>
            {matches.size}곳 찾음
          </span>
        )}
        <span className={styles.spacer} />
        <span className={styles.mapHint}>스페이스+드래그 이동 · Ctrl+휠 확대</span>
        <div className={styles.zoomGroup}>
          <button type="button" onClick={() => setZoom((z) => Math.max(0.3, z - 0.15))}>
            −
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button type="button" onClick={() => setZoom((z) => Math.min(1.6, z + 0.15))}>
            +
          </button>
        </div>
      </div>

      <p className={styles.legend}>
        <span>
          <b className={styles.legendTick}>← ↑ ↓ →</b> 그 방향으로 나가는 길
        </span>
        <span>
          <b className={styles.legendPlain}>↔</b> 양쪽으로 오갈 수 있음
        </span>
        <span>
          <b className={styles.legendDoor}>↔ 문</b> 문으로 드나드는 곳
        </span>
        <span>
          <b className={styles.legendShop}>■</b> 가게·은행 있음
        </span>
        <span>
          <b className={styles.legendSkew}>—</b> 그림 위치가 실제 방향과 어긋난 길
        </span>
      </p>

      <div className={styles.mapSplit}>
        <div className={styles.mapViewport} ref={scrollRef}>
          <div
            className={styles.mapCanvas}
            style={{ width: width * zoom, height: height * zoom }}
            hidden={zoom === 0}
          >
            <div
              className={styles.mapInner}
              style={{ width, height, transform: `scale(${zoom})` }}
            >
              <svg className={styles.mapLines} width={width} height={height}>
                <defs>
                  {MARKERS.map(([id, color]) => (
                    <marker
                      key={id}
                      id={id}
                      viewBox="0 0 10 10"
                      refX="9"
                      refY="5"
                      markerWidth="5"
                      markerHeight="5"
                      orient="auto-start-reverse"
                    >
                      <path d="M 0 0 L 10 5 L 0 10 z" fill={color} />
                    </marker>
                  ))}
                </defs>

                {links.map((link) => {
                  const active = selectedId === link.from || selectedId === link.to;
                  const marker = active
                    ? "mk-active"
                    : link.isDoor
                      ? "mk-door"
                      : link.major
                        ? "mk-major"
                        : link.skewed
                          ? "mk-skew"
                          : "mk-plain";
                  const cls = active
                    ? styles.lineActive
                    : link.isDoor
                      ? styles.lineDoor
                      : link.major
                        ? styles.lineMajor
                        : link.skewed
                          ? styles.lineSkewed
                          : styles.line;

                  return (
                    <g key={link.key}>
                      {link.bend ? (
                        <polyline
                          points={[
                            [link.start.cx, link.start.cy],
                            ...link.bend.map((pt) => [pt.x, pt.y]),
                            [link.end.cx, link.end.cy],
                          ]
                            .map(([x, y]) => `${x},${y}`)
                            .join(" ")}
                          fill="none"
                          className={cls}
                          markerEnd={`url(#${marker})`}
                          markerStart={link.twoWay ? `url(#${marker})` : undefined}
                        />
                      ) : (
                        <line
                          x1={link.start.cx}
                          y1={link.start.cy}
                          x2={link.end.cx}
                          y2={link.end.cy}
                          className={cls}
                          markerEnd={`url(#${marker})`}
                          markerStart={link.twoWay ? `url(#${marker})` : undefined}
                        />
                      )}
                      {link.isDoor && (
                        <text
                          x={(link.start.cx + link.end.cx) / 2}
                          y={(link.start.cy + link.end.cy) / 2 - 3}
                          className={styles.lineDoorMark}
                        >
                          문
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>

              {layout.placed.map((p) => {
                const hasShop = p.region.facilities.some(
                  (f) => f.kind !== "elevator" && f.kind !== "mailbox",
                );
                const classes = [styles.node];
                // evidence 는 옛 자료로 재구성한 지역이라 따로 구분해 둔다.
                if (p.region.world === "evidence") classes.push(styles.nodeEvidence);
                // 공식 지도가 안 그리는 실내는 바깥 노드 옆에 작게 붙인다.
                if (p.indoor) classes.push(styles.nodeIndoor);
                if (hasShop) classes.push(styles.nodeShop);
                if (p.region.id === selectedId) classes.push(styles.nodeSelected);
                if (matches.has(p.region.id)) classes.push(styles.nodeMatch);
                return (
                  <button
                    type="button"
                    key={p.region.id}
                    className={classes.join(" ")}
                    style={{
                      left: p.x - originX,
                      top: p.y - originY,
                      width: p.indoor ? INDOOR_W : NODE_W,
                      height: p.indoor ? INDOOR_H : NODE_H,
                    }}
                    onClick={() =>
                      onSelect(p.region.id === selectedId ? null : p.region.id)
                    }
                  >
                    {/* 어느 쪽으로 나갈 수 있는지 칸 테두리에 찍는다. 그림 위치가
                        어긋나도 이 표시는 늘 실제 방향이다. */}
                    {p.region.exits.map((exit) => {
                      const arrow = ARROW[exit.direction];
                      if (!arrow) return null;
                      return (
                        <span
                          key={exit.id}
                          className={`${styles.tick} ${styles[arrow.tick]}`}
                          aria-hidden
                        >
                          {arrow.glyph}
                        </span>
                      );
                    })}

                    <span className={styles.nodeName}>
                      {p.region.name ? shortLabel(p.region.name) : p.region.id}
                    </span>

                    {p.region.exits.some((e) => e.direction === "door") && (
                      <span className={styles.doorMark}>문</span>
                    )}
                    {p.region.facilities.length > 0 && (
                      <span className={styles.nodeBadge}>
                        {p.region.facilities.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <aside className={styles.sidePanel}>
          {!selected && (
            <p className={styles.muted}>
              지역을 누르면 거기 있는 시설과 파는 물건, 그리고 어느 방향으로 갈 수
              있는지가 나옵니다.
              <br />
              <br />
              화살표는 오갈 수 있는 길입니다. 양끝에 촉이 있으면 왕복, 한쪽만 있으면
              일방통행이에요. 주황색은 문으로 드나드는 곳입니다.
              <br />
              <br />
              칸 테두리의 ← ↑ ↓ → 가 게임에서 누를 방향입니다. 그림 위치가 어긋난
              길(흐린 갈색)이 조금 있는데, 그럴 때도 테두리 화살표가 실제 방향입니다.
            </p>
          )}

          {selected && (
            <>
              <h2 className={styles.panelTitle}>{selected.name ?? selected.id}</h2>
              <p className={styles.panelMeta}>{selected.id}</p>

              <h3 className={styles.panelHead}>길찾기</h3>
              <select
                className={styles.destSelect}
                value={destId}
                onChange={(e) => setDestId(e.target.value)}
              >
                <option value="">여기서 어디로 갈까요?</option>
                {SELECTABLE_REGIONS.filter((r) => r.id !== selected.id).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>

              {route && route.length > 0 && (
                <div className={styles.routeBox}>
                  <p className={styles.routeKeys}>
                    {route.map((s) => DIR_ARROW[s.direction]).join(" ")}
                    <span className={styles.routeCount}>{route.length}걸음</span>
                  </p>
                  <ol className={styles.routeSteps}>
                    {route.map((s, i) => (
                      <li key={`${s.to}-${i}`}>
                        <span className={styles.routeArrow}>{DIR_ARROW[s.direction]}</span>
                        <button type="button" onClick={() => onSelect(s.to)}>
                          {s.toName}
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              {route && route.length === 0 && (
                <p className={styles.muted}>같은 곳이에요.</p>
              )}
              {destId && route === null && (
                <p className={styles.muted}>걸어서 닿는 길을 못 찾았어요.</p>
              )}

              <h3 className={styles.panelHead}>어디로 갈 수 있나</h3>
              <div className={styles.dpad}>
                {DPAD_ORDER.map((dir) => {
                  const exit = neighbors.find((e) => e.direction === dir);
                  const arrow = ARROW[dir];
                  return (
                    <div key={dir} className={styles[`pad${dir}`]}>
                      {exit ? (
                        <button
                          type="button"
                          className={styles.padOn}
                          onClick={() => onSelect(exit.to)}
                        >
                          <span className={styles.padArrow}>{arrow.glyph}</span>
                          <span className={styles.padLabel}>{exit.label}</span>
                        </button>
                      ) : (
                        <span className={styles.padOff}>{arrow.glyph}</span>
                      )}
                    </div>
                  );
                })}
                <span className={styles.padHere}>현재 위치</span>
              </div>

              {neighbors
                .filter((e) => e.direction === "door")
                .map((exit) => (
                  <button
                    key={exit.id}
                    type="button"
                    className={styles.doorExit}
                    onClick={() => onSelect(exit.to)}
                  >
                    <span className={styles.doorExitMark}>문</span>
                    {exit.label}
                  </button>
                ))}

              {selected.facilities.length > 0 && (
                <>
                  <h3 className={styles.panelHead}>
                    시설 {selected.facilities.length}개
                  </h3>
                  <ul className={styles.facList}>
                    {selected.facilities.map((f) => {
                      const extra = VENDOR_SKUS[f.name];
                      return (
                        <li key={f.id} className={styles.facItem}>
                          <div className={styles.facRow}>
                            <span className={styles.facKind}>{facilityLabel(f.kind)}</span>
                            {f.name}
                          </div>
                          {vendorStockUnknown(f) && (
                            <p className={styles.facNote}>
                              취급 품목이 공개 자료에 없습니다. 게임에서 직접 확인해야 해요.
                            </p>
                          )}
                          {extra && !productsInRegion(selected).length && (
                            <ul className={styles.skuList}>
                              {extra.skus.map((sku) => {
                                const p = productForSku(sku);
                                return (
                                  <li key={sku}>
                                    {p ? (
                                      <>
                                        {p.name}
                                        <span className={styles.pPrice}>
                                          {p.price.toLocaleString()}T
                                        </span>
                                      </>
                                    ) : (
                                      <span className={styles.muted}>{sku} (이름 미상)</span>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}

              {selectedProducts.length > 0 && (
                <>
                  <h3 className={styles.panelHead}>
                    파는 물건 {selectedProducts.length}개
                  </h3>
                  <ul className={styles.productList}>
                    {[...selectedProducts]
                      .sort((a, b) => a.price - b.price)
                      .map((p) => (
                        <li key={`${p.machine}-${p.style}`}>
                          {imageFor(p) ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              className={styles.thumbSmall}
                              src={imageFor(p)!}
                              alt=""
                              loading="lazy"
                            />
                          ) : (
                            <span className={styles.thumbSmall} />
                          )}
                          <span className={styles.pName}>{p.name}</span>
                          <span className={styles.pKind}>{kindLabel(p.kind)}</span>
                          <span className={styles.pPrice}>
                            {p.price.toLocaleString()}T
                          </span>
                        </li>
                      ))}
                  </ul>
                </>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
