"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import styles from "./glass-city.module.css";
import CityMap from "./CityMap";
import ItemBrowser from "./ItemBrowser";
import OutfitBuilder from "./OutfitBuilder";
import { ALL_ITEMS, REGIONS } from "./lib/game-data";
import {
  addToCart as addLines,
  parseStoredCart,
  setQty as setLineQty,
  toggleCart as toggleLine,
} from "./lib/room";
import type { CartLine } from "./lib/room";

type Tab = "map" | "items" | "outfit";

const CART_STORAGE_KEY = "glass-city-cart";

export default function GlassCityPage() {
  const [tab, setTab] = useState<Tab>("map");
  const [selectedRegion, setSelectedRegion] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);

  // 장바구니는 새로고침해도 남도록 브라우저에 저장한다. 서버 렌더와 어긋나지 않게
  // 빈 값으로 시작하고, 마운트된 뒤 저장소 값을 한 번 불러온다.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCart(parseStoredCart(localStorage.getItem(CART_STORAGE_KEY)));
    } catch {
      /* 저장소를 못 써도 앱은 돈다 */
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      /* 무시 */
    }
  }, [cart]);

  const cartSet = useMemo(() => new Set(cart.map((l) => l.key)), [cart]);

  const toggleCart = useCallback((key: string) => {
    setCart((prev) => toggleLine(prev, key));
  }, []);

  const addToCart = useCallback((keys: string[]) => {
    setCart((prev) => addLines(prev, keys));
  }, []);

  const changeQty = useCallback((key: string, qty: number) => {
    setCart((prev) => setLineQty(prev, key, qty));
  }, []);

  const goToRegion = useCallback((regionId: string) => {
    setSelectedRegion(regionId);
    setTab("map");
  }, []);

  const itemCount = useMemo(() => ALL_ITEMS.filter((i) => !i.notSold).length, []);

  const TABS: { id: Tab; label: string; badge?: number }[] = [
    { id: "map", label: "지도", badge: REGIONS.length },
    { id: "items", label: "아이템", badge: itemCount },
    { id: "outfit", label: "코디·장바구니", badge: cart.length || undefined },
  ];

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.brand}>
          <span className={styles.brandMark} aria-hidden>
            🏙️
          </span>
          <div>
            <h1 className={styles.title}>퍼니즈 시티 가이드</h1>
            <p className={styles.subtitle}>지도 · 아이템 · 코디 · 쇼핑 플래너</p>
          </div>
        </div>
        <nav className={styles.tabs}>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={tab === t.id ? styles.tabOn : styles.tab}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.badge !== undefined && <span className={styles.count}>{t.badge}</span>}
            </button>
          ))}
        </nav>
      </header>

      <main className={styles.main}>
        {tab === "map" && <CityMap selectedId={selectedRegion} onSelect={setSelectedRegion} />}
        {tab === "items" && (
          <ItemBrowser
            onGoToRegion={goToRegion}
            cart={cartSet}
            onToggleCart={toggleCart}
          />
        )}
        {tab === "outfit" && (
          <OutfitBuilder
            onGoToRegion={goToRegion}
            cart={cart}
            onAddToCart={addToCart}
            onRemoveFromCart={toggleCart}
            onChangeQty={changeQty}
            onClearCart={() => setCart([])}
          />
        )}
      </main>
    </div>
  );
}
