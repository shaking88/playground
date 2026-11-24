"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./glass-city.module.css";
import {
  ALL_ITEMS,
  ALL_KINDS,
  ALL_SHOPS,
  MAX_PRICE,
  isSprayable,
  kindLabel,
} from "./lib/game-data";
import type { CatalogItem } from "./lib/game-data";

type SortKey = "price-asc" | "price-desc" | "name" | "sellers";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "price-asc", label: "싼 순" },
  { key: "price-desc", label: "비싼 순" },
  { key: "name", label: "이름순" },
  { key: "sellers", label: "파는 곳 많은 순" },
];

/** 가격을 모르는 물건은 어느 정렬에서든 끝으로 보낸다. */
function byPrice(a: CatalogItem, b: CatalogItem, dir: 1 | -1): number {
  if (a.price === null) return 1;
  if (b.price === null) return -1;
  return (a.price - b.price) * dir || a.name.localeCompare(b.name);
}

function compare(a: CatalogItem, b: CatalogItem, sort: SortKey): number {
  if (sort === "price-asc") return byPrice(a, b, 1);
  if (sort === "price-desc") return byPrice(a, b, -1);
  if (sort === "name") return a.name.localeCompare(b.name);
  return b.sellers.length - a.sellers.length || byPrice(a, b, 1);
}

interface Props {
  onGoToRegion: (regionId: string) => void;
  cart: Set<string>;
  onToggleCart: (key: string) => void;
}

export default function ItemBrowser({ onGoToRegion, cart, onToggleCart }: Props) {
  const [query, setQuery] = useState("");
  const [kinds, setKinds] = useState<string[]>([]);
  const [shop, setShop] = useState("");
  const [minPrice, setMinPrice] = useState(0);
  const [maxPrice, setMaxPrice] = useState(MAX_PRICE);
  const [soldFilter, setSoldFilter] = useState<"all" | "sold" | "notsold">("all");
  const [sort, setSort] = useState<SortKey>("price-asc");
  const tableRef = useRef<HTMLDivElement>(null);

  function toggleKind(kind: string) {
    setKinds((prev) =>
      prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind],
    );
  }

  const rows = useMemo(() => {
    const q = query.trim();
    return ALL_ITEMS.filter(
      (item) =>
        (!q || item.name.includes(q)) &&
        (kinds.length === 0 || kinds.includes(item.kind)) &&
        (soldFilter === "all" ||
          (soldFilter === "sold" && !item.notSold) ||
          (soldFilter === "notsold" && item.notSold)) &&
        (!shop || item.sellers.some((s) => (s.shop ?? s.machine) === shop)) &&
        (item.price === null || (item.price >= minPrice && item.price <= maxPrice)),
    ).sort((a, b) => compare(a, b, sort));
  }, [query, kinds, shop, minPrice, maxPrice, soldFilter, sort]);

  // 조건을 바꾸면 보던 자리가 아니라 새 목록의 처음을 보여준다.
  useEffect(() => {
    tableRef.current?.scrollTo({ top: 0 });
  }, [rows]);

  const prices = rows.map((r) => r.price).filter((p): p is number => p !== null);
  const unknown = rows.filter((r) => r.price === null).length;

  const filtered =
    query ||
    kinds.length > 0 ||
    shop ||
    minPrice > 0 ||
    maxPrice < MAX_PRICE ||
    soldFilter !== "all";

  function reset() {
    setQuery("");
    setKinds([]);
    setShop("");
    setMinPrice(0);
    setMaxPrice(MAX_PRICE);
    setSoldFilter("all");
  }

  return (
    <div className={styles.itemTab}>
      <div className={styles.filters}>
        <div className={styles.filterRow}>
          <input
            className={styles.search}
            type="search"
            placeholder="아이템 이름 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          <select value={shop} onChange={(e) => setShop(e.target.value)}>
            <option value="">파는 곳 전체</option>
            {ALL_SHOPS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={soldFilter}
            onChange={(e) => setSoldFilter(e.target.value as typeof soldFilter)}
          >
            <option value="all">전체(미판매 포함)</option>
            <option value="sold">파는 것만</option>
            <option value="notsold">백화점 미판매만</option>
          </select>

          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>

          {filtered && (
            <button type="button" className={styles.reset} onClick={reset}>
              초기화
            </button>
          )}
        </div>

        <div className={styles.filterRow}>
          <div className={styles.chips}>
            {ALL_KINDS.map((k) => (
              <button
                type="button"
                key={k}
                className={kinds.includes(k) ? styles.chipOn : styles.chip}
                onClick={() => toggleKind(k)}
              >
                {kindLabel(k)}
              </button>
            ))}
          </div>

          <div className={styles.priceFilter}>
            <span className={styles.priceLabel}>
              {minPrice.toLocaleString()}T ~ {maxPrice.toLocaleString()}T
            </span>
            <div className={styles.rangeSlider}>
              <div className={styles.rangeTrack} />
              <div
                className={styles.rangeFill}
                style={{
                  left: `${(minPrice / MAX_PRICE) * 100}%`,
                  right: `${100 - (maxPrice / MAX_PRICE) * 100}%`,
                }}
              />
              <input
                type="range"
                className={styles.rangeInput}
                min={0}
                max={MAX_PRICE}
                step={5}
                value={minPrice}
                onChange={(e) => setMinPrice(Math.min(Number(e.target.value), maxPrice))}
              />
              <input
                type="range"
                className={styles.rangeInput}
                min={0}
                max={MAX_PRICE}
                step={5}
                value={maxPrice}
                onChange={(e) => setMaxPrice(Math.max(Number(e.target.value), minPrice))}
              />
            </div>
          </div>
        </div>

        <p className={styles.summary}>
          {rows.length.toLocaleString()}개
          {prices.length > 0 && (
            <>
              {" · "}
              {Math.min(...prices).toLocaleString()}T ~ {Math.max(...prices).toLocaleString()}T
            </>
          )}
          {unknown > 0 && <> · 가격 미상 {unknown}개</>}
        </p>
      </div>

      <div className={styles.tableWrap} ref={tableRef}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th className={styles.thumbCol} />
              <th>이름</th>
              <th>종류</th>
              <th className={styles.numCol}>최저가</th>
              <th>파는 곳</th>
              <th>그 외 정보</th>
              <th className={styles.cartCol} />
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr key={item.key}>
                <td className={styles.thumbCol}>
                  {item.swatch ? (
                    // 스프레이는 그림이 공용이라 색을 직접 칠해 보여준다.
                    <span
                      className={styles.swatch}
                      style={{ background: item.swatch }}
                      aria-label="색상"
                    />
                  ) : (
                    item.image && (
                      // 퍼니즈 서버의 썸네일을 그대로 쓴다. next/image 를 쓰려면 외부 호스트
                      // 설정이 필요한데, 이 페이지 하나 때문에 건드릴 일은 아니다.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className={styles.thumb} src={item.image} alt="" loading="lazy" />
                    )
                  )}
                </td>
                <td>
                  {/^[a-z0-9-]+$/.test(item.name) ? (
                    <span className={styles.rawName}>{item.name}</span>
                  ) : (
                    item.name
                  )}
                </td>
                <td>
                  <span className={styles.tag}>{kindLabel(item.kind)}</span>
                </td>
                <td className={styles.numCol}>
                  {item.price === null ? (
                    <span className={styles.muted}>미상</span>
                  ) : (
                    `${item.price.toLocaleString()}T`
                  )}
                </td>
                <td>
                  {item.notSold && (
                    <span className={styles.notSoldTag}>백화점·자판기 미판매</span>
                  )}
                  <ul className={styles.sellerList}>
                    {item.sellers.map((s) => {
                      // 판매처마다 값이 다를 때만 가격을 보여준다(가격 열과 중복 방지).
                      const prices = item.sellers.map((x) => x.price);
                      const showPrice =
                        new Set(prices.filter((p) => p !== null)).size > 1;
                      const isCheapest = s.price !== null && s.price === item.price;
                      return (
                      <li key={s.machine}>
                        <span className={styles.sellerMachine}>{s.machine}</span>
                        {s.region && (
                          <button
                            type="button"
                            className={styles.link}
                            onClick={() => onGoToRegion(s.region!.id)}
                          >
                            {s.region.name ?? s.region.id}
                            {s.floor && <span className={styles.floor}>{s.floor}</span>}
                          </button>
                        )}
                        {showPrice && s.price !== null && (
                          <span className={isCheapest ? styles.sellerBest : styles.sellerPrice}>
                            {s.price.toLocaleString()}T
                          </span>
                        )}
                        {s.priceUnknown && (
                          <span className={styles.unknownTag}>가격 미상</span>
                        )}
                      </li>
                      );
                    })}
                  </ul>
                </td>
                <td>
                  {isSprayable(item.kind) && (
                    <span className={styles.sprayTag} title="스프레이로 색을 바꿀 수 있어요">
                      스프레이로 색 변경 가능
                    </span>
                  )}
                </td>
                <td className={styles.cartCol}>
                  {!item.notSold && (
                    <button
                      type="button"
                      className={cart.has(item.key) ? styles.cartBtnOn : styles.cartBtn}
                      onClick={() => onToggleCart(item.key)}
                      aria-label={cart.has(item.key) ? "장바구니에서 빼기" : "장바구니에 담기"}
                    >
                      {cart.has(item.key) ? "담김" : "담기"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {rows.length === 0 && <p className={styles.empty}>조건에 맞는 물건이 없습니다.</p>}
      </div>
    </div>
  );
}
