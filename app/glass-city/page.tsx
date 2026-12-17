"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import styles from "./glass-city.module.css";
import CityMap from "./CityMap";
import ItemBrowser from "./ItemBrowser";
import OutfitBuilder from "./OutfitBuilder";
import RoomBuilder from "./RoomBuilder";
import { ALL_ITEMS, HOME_SPRAYS, REGIONS } from "./lib/game-data";
import {
  addToCart as addLines,
  cartFromPlacements,
  cartFromSprays,
  mergeCart,
  parseStoredCart,
  setQty as setLineQty,
  sprayUsage,
  toggleCart as toggleLine,
} from "./lib/room";
import { normalizePlacements } from "./lib/room";
import type { CartLine, Placement } from "./lib/room";
import type { RoomColors } from "./lib/room-render";

type Tab = "map" | "items" | "outfit" | "room";

const CART_STORAGE_KEY = "glass-city-cart";
const ROOM_STORAGE_KEY = "glass-city-room";

export default function GlassCityPage() {
  const [tab, setTab] = useState<Tab>("map");
  const [selectedRegion, setSelectedRegion] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [roomColors, setRoomColors] = useState<RoomColors>({ wall: null, floor: null });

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

  // 방 배치도 새로고침해도 남도록 저장한다.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(ROOM_STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (Array.isArray(parsed?.placements)) setPlacements(normalizePlacements(parsed.placements));
      if (parsed?.colors) setRoomColors(parsed.colors);
    } catch {
      /* 저장소를 못 써도 앱은 돈다 */
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        ROOM_STORAGE_KEY,
        JSON.stringify({ placements, colors: roomColors }),
      );
    } catch {
      /* 무시 */
    }
  }, [placements, roomColors]);

  const cartSet = useMemo(() => new Set(cart.map((l) => l.key)), [cart]);

  // 벽지·바닥·가구에 쓴 집용 스프레이 색과 칠한 횟수.
  const sprayLines = useMemo(() => {
    const sprays = HOME_SPRAYS.map((s) => ({ key: s.key, colorMap: s.colorMap }));
    return sprayUsage(placements, roomColors, sprays);
  }, [placements, roomColors]);

  // 장바구니는 손으로 담은 것과 배치·칠한 색에서 파생된 것을 합쳐 보여준다.
  const fullCart = useMemo(
    () =>
      mergeCart(cart, [...cartFromPlacements(placements), ...cartFromSprays(sprayLines)]),
    [cart, placements, sprayLines],
  );

  // source가 "both"인 줄(손으로도 담고 방에도 놓은 아이템)은 합친 수량이 아니라
  // 손으로 담은 수량만 입력칸에 보여줘야 한다 — ShoppingCart 가 그 몫을 가려 쓴다.
  const manualQty = useMemo(() => new Map(cart.map((l) => [l.key, l.qty])), [cart]);

  const toggleCart = useCallback((key: string) => {
    setCart((prev) => toggleLine(prev, key));
  }, []);

  const addToCart = useCallback((keys: string[]) => {
    setCart((prev) => addLines(prev, keys));
  }, []);

  const changeQty = useCallback((key: string, qty: number) => {
    setCart((prev) => setLineQty(prev, key, qty));
  }, []);

  // 장바구니 줄을 뺀다. 배치에서 온 줄(source === "room")은 여기서 뺄 수 있는
  // 수량이 아니라 방 탭에서 가구를 지워야 줄어드니, 방 탭으로 보내기만 한다.
  const removeFromCart = useCallback(
    (key: string) => {
      if (fullCart.find((l) => l.key === key)?.source === "room") {
        setTab("room");
        return;
      }
      toggleCart(key);
    },
    [fullCart, toggleCart],
  );

  const goToRegion = useCallback((regionId: string) => {
    setSelectedRegion(regionId);
    setTab("map");
  }, []);

  const itemCount = useMemo(() => ALL_ITEMS.filter((i) => !i.notSold).length, []);

  const TABS: { id: Tab; label: string; badge?: number }[] = [
    { id: "map", label: "지도", badge: REGIONS.length },
    { id: "items", label: "아이템", badge: itemCount },
    { id: "outfit", label: "코디·장바구니", badge: fullCart.length || undefined },
    { id: "room", label: "빌라 꾸미기", badge: placements.length || undefined },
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
            cart={fullCart}
            manualQty={manualQty}
            sprayUsage={sprayLines}
            onAddToCart={addToCart}
            onRemoveFromCart={removeFromCart}
            onChangeQty={changeQty}
            onClearCart={() => setCart([])}
          />
        )}
        {tab === "room" && (
          <RoomBuilder
            placements={placements}
            onChange={setPlacements}
            colors={roomColors}
            onColors={setRoomColors}
          />
        )}
      </main>
    </div>
  );
}
