"use client";

import { useMemo, useState } from "react";
import styles from "./glass-city.module.css";
import { kindLabel } from "./lib/game-data";
import { buildPlan } from "./lib/plan";
import { DIR_ARROW, SELECTABLE_REGIONS } from "./lib/pathfind";
import type { CartLine } from "./lib/room";

interface Props {
  cart: CartLine[];
  /** 장바구니 키별로 "손으로 담은" 수량만. source가 both인 줄에서 입력칸에 보일 몫. */
  manualQty: Map<string, number>;
  /** 집용 스프레이별로 칠한 횟수. 스프레이 줄 옆에 "N회 칠함"으로 보여준다. */
  sprayUsage?: { key: string; times: number }[];
  onRemove: (key: string) => void;
  onChangeQty: (key: string, qty: number) => void;
  onClear: () => void;
  onGoToRegion: (regionId: string) => void;
  onBrowse?: () => void;
  /** 코디 탭 안에 함께 놓일 때. 빈 상태를 작게 보여준다. */
  embedded?: boolean;
}

export default function ShoppingCart({
  cart,
  manualQty,
  sprayUsage,
  onRemove,
  onChangeQty,
  onClear,
  onGoToRegion,
  onBrowse,
  embedded,
}: Props) {
  const [startId, setStartId] = useState("");

  const plan = useMemo(() => buildPlan(cart, startId || undefined), [cart, startId]);

  // PlanLine 에는 source 가 없어서, 장바구니 줄에서 키로 찾아 쓴다.
  const sourceByKey = useMemo(
    () => new Map(cart.map((l) => [l.key, l.source])),
    [cart],
  );

  // 스프레이 키별 칠한 횟수. 수량칸에 "N회 칠함"으로 덧붙인다.
  const timesByKey = useMemo(
    () => new Map((sprayUsage ?? []).map((u) => [u.key, u.times])),
    [sprayUsage],
  );

  if (cart.length === 0) {
    return (
      <div className={embedded ? styles.cartEmptyEmbed : styles.emptyState}>
        <p className={styles.emptyTitle}>장바구니가 비어 있어요</p>
        <p className={styles.emptySub}>
          아이템 탭에서 담거나, 왼쪽에서 코디를 맞춰 담으면 최저가와 동선을 계산해 드려요.
        </p>
        {onBrowse && (
          <button type="button" className={styles.primaryBtn} onClick={onBrowse}>
            아이템 보러 가기
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={embedded ? styles.cartEmbed : styles.cartTab}>
      <section className={styles.cartMain}>
        <div className={styles.cartHead}>
          <h2 className={styles.sectionTitle}>장바구니 {cart.length}개</h2>
          <button type="button" className={styles.ghostBtn} onClick={onClear}>
            비우기
          </button>
        </div>

        <ul className={styles.cartList}>
          {plan.lines.map((line) => {
            const { item, seller } = line;
            const source = sourceByKey.get(item.key) ?? "manual";
            // both(손으로도 담고 방에도 놓음)는 합친 수량이 아니라 손으로 담은
            // 몫만 입력칸에 보여준다 — 합친 수량을 그대로 보여주면 고칠 때마다
            // 방 몫이 다시 얹혀 수량이 계속 불어난다. 나머지(방 몫)는 옆에 글로.
            const manualAmount = manualQty.get(item.key) ?? line.qty;
            const roomAmount = line.qty - manualAmount;
            return (
              <li key={item.key} className={styles.cartItem}>
                <span className={styles.cartThumb}>
                  {item.swatch ? (
                    <span className={styles.swatch} style={{ background: item.swatch }} />
                  ) : item.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className={styles.thumb} src={item.image} alt="" loading="lazy" />
                  ) : null}
                </span>
                <span className={styles.cartName}>
                  {item.name}
                  <span className={styles.cartKind}>{kindLabel(item.kind)}</span>
                </span>
                <span className={styles.cartWhere}>
                  {seller?.region ? (
                    <button
                      type="button"
                      className={styles.link}
                      onClick={() => onGoToRegion(seller.region!.id)}
                    >
                      {seller.machine} · {seller.region.name ?? seller.region.id}
                    </button>
                  ) : (
                    <span className={styles.muted}>살 수 있는 곳 미상</span>
                  )}
                </span>
                <span className={styles.cartQty}>
                  {source === "room" ? (
                    // 배치에서 온 수량은 방 탭에서 가구를 더 놓거나 지워야 바뀐다.
                    <span className={styles.qtyFixed} title="방에 놓은 개수입니다">
                      ×{line.qty}
                      {timesByKey.has(item.key) && (
                        <span
                          className={styles.dim}
                          title="캔 하나로 몇 번 칠할 수 있는지는 게임에서 확인하세요"
                        >
                          {" "}
                          · {timesByKey.get(item.key)}회 칠함
                        </span>
                      )}
                    </span>
                  ) : (
                    <>
                      <input
                        type="number"
                        min={1}
                        value={manualAmount}
                        aria-label={`${item.name} 개수`}
                        onChange={(e) => {
                          // 숫자를 지우고 다시 입력하는 중(빈 문자열 → NaN)에는 아직
                          // 반영하지 않는다. 그 순간 수량 0으로 잘못 전달되면 줄이
                          // 사라져 버린다 — 지우는 동안은 현재 값을 유지한다.
                          const next = Number(e.target.value);
                          if (Number.isFinite(next) && next >= 1) {
                            onChangeQty(item.key, next);
                          }
                        }}
                      />
                      {source === "both" && (
                        <span className={styles.qtyRoomNote} title="방에 놓은 개수가 더해져 있어요">
                          + 방 {roomAmount}개
                        </span>
                      )}
                      {timesByKey.has(item.key) && (
                        <span
                          className={styles.dim}
                          title="캔 하나로 몇 번 칠할 수 있는지는 게임에서 확인하세요"
                        >
                          {" "}
                          · {timesByKey.get(item.key)}회 칠함
                        </span>
                      )}
                    </>
                  )}
                </span>
                <span className={styles.cartPrice}>
                  {line.lineTotal !== null ? `${line.lineTotal.toLocaleString()}T` : "미상"}
                </span>
                <button
                  type="button"
                  className={styles.cartRemove}
                  aria-label="빼기"
                  onClick={() => onRemove(item.key)}
                >
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <aside className={styles.cartSide}>
        <div className={styles.totalCard}>
          <span className={styles.totalLabel}>최저가 합계</span>
          <span className={styles.totalValue}>{plan.total.toLocaleString()}T</span>
          {(plan.unknownCount > 0 || plan.unbuyableCount > 0) && (
            <p className={styles.totalNote}>
              {plan.unknownCount > 0 && `가격 미상 ${plan.unknownCount}개`}
              {plan.unknownCount > 0 && plan.unbuyableCount > 0 && " · "}
              {plan.unbuyableCount > 0 && `살 곳 미상 ${plan.unbuyableCount}개`}
            </p>
          )}
        </div>

        <h3 className={styles.sideTitle}>쇼핑 동선</h3>
        <label className={styles.startRow}>
          출발
          <select value={startId} onChange={(e) => setStartId(e.target.value)}>
            <option value="">자동(가까운 곳부터)</option>
            {SELECTABLE_REGIONS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>

        {plan.stops.length === 0 ? (
          <p className={styles.muted}>들를 곳이 없어요.</p>
        ) : (
          <ol className={styles.routeStops}>
            {plan.stops.map((stop, i) => (
              <li key={stop.regionId} className={styles.routeStop}>
                {i > 0 && plan.legs[i - 1] && (
                  <div className={styles.routeLeg}>
                    {plan.legs[i - 1].steps.map((s) => DIR_ARROW[s.direction]).join(" ")}
                    <span className={styles.routeLegCount}>
                      {plan.legs[i - 1].steps.length}걸음
                    </span>
                  </div>
                )}
                <div className={styles.routeStopHead}>
                  <span className={styles.routeStopNo}>{i + 1}</span>
                  <button
                    type="button"
                    className={styles.link}
                    onClick={() => onGoToRegion(stop.regionId)}
                  >
                    {stop.regionName}
                  </button>
                </div>
                <ul className={styles.routeStopItems}>
                  {stop.lines.map((l) => (
                    <li key={l.item.key}>
                      {l.item.name}
                      {l.qty > 1 && <span className={styles.dim}> ×{l.qty}</span>}
                      <span className={styles.dim}>
                        {l.lineTotal !== null ? ` ${l.lineTotal.toLocaleString()}T` : " 미상"}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </aside>
    </div>
  );
}
