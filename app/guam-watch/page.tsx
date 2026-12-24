import { EARLIEST_DEPART_MIN, HISTORY_PATH, LATEST_ARRIVE_MIN, QUERY } from "./lib/config";
import { readHistory } from "./lib/history";
import { summarize } from "./lib/summary";
import type { Quote, SourceName } from "./lib/types";
import styles from "./guam-watch.module.css";

export const dynamic = "force-dynamic";

const SOURCE_LABEL: Record<SourceName, string> = {
  naver: "네이버",
  skyscanner: "스카이스캐너",
  trip: "트립닷컴",
  google: "구글",
};

function won(n: number): string {
  return `₩${n.toLocaleString("ko-KR")}`;
}

/** 자정부터의 분을 "HH:MM" 으로 */
function hm(min: number): string {
  const h = String(Math.floor(min / 60)).padStart(2, "0");
  const m = String(min % 60).padStart(2, "0");
  return `${h}:${m}`;
}

/**
 * 가격 한 줄에 구조를 같이 적는다. 금액만 보여주면 왕복인지 편도 2장인지
 * 알 수 없어서, 이 줄만 읽고 체크아웃했다가 더 비싼 왕복을 사게 될 수
 * 있다 — 메일에서 이미 한 번 지적된 문제라 화면에서도 같은 원칙을 쓴다.
 */
function structureLine(quote: Quote): string {
  if (quote.structure === "oneways" && quote.legPrices) {
    return `편도 2장 (가는 편 ${won(quote.legPrices.out)} + 오는 편 ${won(quote.legPrices.in)})`;
  }
  return "왕복 1장";
}

export default function GuamWatchPage() {
  const history = readHistory(HISTORY_PATH);
  const days = summarize(history);
  const latest = history.runs.at(-1);

  return (
    <main className={styles.page}>
      <h1>괌 항공권 감시</h1>
      <p className={styles.query}>
        {QUERY.from}–{QUERY.to} 왕복 {QUERY.nonstopOnly ? "직항" : "경유 포함"} ·{" "}
        {QUERY.departDate} ~ {QUERY.returnDate} · 성인 {QUERY.adults} 소아 {QUERY.children}
        <br />
        양쪽 편 {hm(EARLIEST_DEPART_MIN)} 이후 출발 / {hm(LATEST_ARRIVE_MIN)} 이전 도착 (모두 한국
        시간 — 괌 현지 시각은 1시간 늦습니다)
      </p>

      <section>
        <h2>역대 최저가</h2>
        {history.lowest ? (
          <p className={styles.lowest}>
            {won(history.lowest.quote.totalPrice)}
            <span className={styles.structureTag}> · {structureLine(history.lowest.quote)}</span>
            <br />
            <span className={styles.when}>
              {history.lowest.at.slice(0, 16).replace("T", " ")} · {SOURCE_LABEL[history.lowest.quote.source]}
            </span>
          </p>
        ) : (
          <p>아직 조건에 맞는 편을 찾지 못했습니다.</p>
        )}
      </section>

      <section>
        <h2>날짜별 최저가</h2>
        {days.length === 0 ? (
          <p>기록이 없습니다.</p>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>날짜</th>
                <th>최저가</th>
                <th>조회</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.date}>
                  <td>{d.date}</td>
                  <td>
                    {d.lowest === null ? (
                      "조건 충족 없음"
                    ) : (
                      <>
                        {won(d.lowest)}
                        {d.lowestStructure === "oneways" && (
                          <span className={styles.structureTag}> (편도 2장)</span>
                        )}
                      </>
                    )}
                  </td>
                  <td>
                    {d.runCount}회{d.emptyRuns > 0 ? ` (0건 ${d.emptyRuns}회)` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {latest && (
        <section>
          <h2>마지막 조회 — {latest.at.slice(0, 16).replace("T", " ")}</h2>
          <p className={styles.note}>사이트별 최저가 (왕복 1장 기준 — 편도 2장 비교는 위 역대 최저가만 반영합니다)</p>
          <ul className={styles.sources}>
            {(Object.keys(SOURCE_LABEL) as SourceName[]).map((name) => {
              const failed = latest.failures.includes(name);
              const price = latest.perSource[name];
              return (
                <li key={name}>
                  {SOURCE_LABEL[name]}:{" "}
                  {failed ? (
                    <span className={styles.failed}>조회 실패</span>
                  ) : price == null ? (
                    <span className={styles.noMatch}>조건에 맞는 편 없음</span>
                  ) : (
                    won(price)
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </main>
  );
}
