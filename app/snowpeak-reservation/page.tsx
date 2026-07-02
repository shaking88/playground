"use client";

import { useMemo, useState } from "react";
import styles from "./snowpeak.module.css";
import { FIELD_LABELS } from "./lib/campfields";
import { runSearch } from "./lib/search";
import type { ResultMap, Weekend } from "./lib/types";

const MONTH_OPTIONS = [
  "2026-04",
  "2026-05",
  "2026-06",
  "2026-07",
  "2026-08",
  "2026-09",
  "2026-10",
  "2026-11",
];

function monthLabel(ym: string): string {
  const [y, m] = ym.split("-");
  return `${y}년 ${Number(m)}월`;
}

export default function SnowPeakPage() {
  const [month, setMonth] = useState(MONTH_OPTIONS[0]);
  const [searching, setSearching] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [weekends, setWeekends] = useState<Weekend[]>([]);
  const [resultMap, setResultMap] = useState<ResultMap>({});
  const [searched, setSearched] = useState(false);

  const totalAvailable = useMemo(
    () =>
      Object.values(resultMap).reduce(
        (sum, byField) =>
          sum + Object.values(byField).reduce((s, items) => s + items.length, 0),
        0,
      ),
    [resultMap],
  );

  async function handleSearch() {
    setSearching(true);
    setSearched(false);
    setResultMap({});
    setWeekends([]);
    setProgress({ done: 0, total: 0 });

    const { weekends, resultMap } = await runSearch(month, (done, total) =>
      setProgress({ done, total }),
    );

    setWeekends(weekends);
    setResultMap(resultMap);
    setSearched(true);
    setSearching(false);
  }

  const pct = progress.total > 0 ? (progress.done / progress.total) * 100 : 0;

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Snow Peak 캠핑장 빈자리 조회</h1>

      <div className={styles.controls}>
        <label htmlFor="monthSelect">조회 월:</label>
        <select
          id="monthSelect"
          className={styles.select}
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          disabled={searching}
        >
          {MONTH_OPTIONS.map((ym) => (
            <option key={ym} value={ym}>
              {monthLabel(ym)}
            </option>
          ))}
        </select>
        <button className={styles.button} onClick={handleSearch} disabled={searching}>
          조회하기
        </button>
      </div>

      {searching && (
        <div className={styles.progress}>
          <div>조회 중... ({progress.done}/{progress.total})</div>
          <div className={styles.progressBar}>
            <div className={styles.progressBarFill} style={{ width: `${pct.toFixed(1)}%` }} />
          </div>
        </div>
      )}

      {searched && (
        <div className={styles.summary}>
          총 {totalAvailable}개의 예약 가능한 자리를 찾았습니다!
        </div>
      )}

      {searched && weekends.length === 0 && (
        <p className={styles.noResult}>조회 가능한 주말이 없습니다.</p>
      )}

      <div className={styles.results}>
        {weekends.map((wk) => {
          const byField = resultMap[wk.label];
          const hasResult = byField && Object.keys(byField).length > 0;
          return (
            <div key={wk.label} className={styles.weekendGroup}>
              <h2>{wk.label}</h2>
              {!hasResult ? (
                <p className={styles.noResult}>예약 가능한 자리가 없습니다.</p>
              ) : (
                Object.entries(byField).map(([field, items]) => (
                  <div key={field}>
                    <h3>
                      {FIELD_LABELS[field] || field} ({field})
                    </h3>
                    <div className={styles.availableList}>
                      {items.map((item) => (
                        <span key={item.prodNo} className={styles.chip}>
                          {item.displayNm}
                          <span className={styles.price}>
                            {(item.totalPrice / 10000).toFixed(0)}만원
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
