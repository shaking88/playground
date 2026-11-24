"use client";

import { useState } from "react";
import styles from "./glass-city.module.css";
import CityMap from "./CityMap";
import ItemBrowser from "./ItemBrowser";
import { PRODUCTS, REGIONS } from "./lib/game-data";

type Tab = "map" | "items";

export default function GlassCityPage() {
  const [tab, setTab] = useState<Tab>("map");
  const [selectedRegion, setSelectedRegion] = useState<string | null>(null);

  function goToRegion(regionId: string) {
    setSelectedRegion(regionId);
    setTab("map");
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>퍼니즈 시티 자료집</h1>
        <nav className={styles.tabs}>
          <button
            type="button"
            className={tab === "map" ? styles.tabOn : styles.tab}
            onClick={() => setTab("map")}
          >
            지도 <span className={styles.count}>{REGIONS.length}</span>
          </button>
          <button
            type="button"
            className={tab === "items" ? styles.tabOn : styles.tab}
            onClick={() => setTab("items")}
          >
            아이템 <span className={styles.count}>{PRODUCTS.length}</span>
          </button>
        </nav>
      </header>

      {tab === "map" ? (
        <CityMap selectedId={selectedRegion} onSelect={setSelectedRegion} />
      ) : (
        <ItemBrowser onGoToRegion={goToRegion} />
      )}
    </div>
  );
}
