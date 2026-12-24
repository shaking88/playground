import { EARLIEST_DEPART_MIN, HISTORY_PATH, LATEST_ARRIVE_MIN, QUERY } from "./lib/config";
import { readHistory } from "./lib/history";
import { perPersonLabel } from "./lib/people";
import { headlineState, structureLine, summarize } from "./lib/summary";
import type { SourceName } from "./lib/types";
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

/** KST ISO "YYYY-MM-DDTHH:MM:ss+09:00" 에서 "YYYY-MM-DD HH:MM" 만 뽑는다 */
function stamp(at: string): string {
  return at.slice(0, 16).replace("T", " ");
}

export default function GuamWatchPage() {
  const history = readHistory(HISTORY_PATH);
  const days = summarize(history);
  const headline = headlineState(history);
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
        {headline.kind === "none" ? (
          <p>아직 조건에 맞는 편을 찾지 못했습니다.</p>
        ) : (
          <p className={styles.lowest}>
            {won(headline.sighting.quote.totalPrice)}
            <span className={styles.structureTag}> · {structureLine(headline.sighting.quote)}</span>
            <span className={styles.structureTag}> · {perPersonLabel(headline.sighting.quote.totalPrice)}</span>
            <br />
            <span className={styles.when}>
              {stamp(headline.sighting.at)} · {SOURCE_LABEL[headline.sighting.quote.source]}
            </span>
            {headline.kind === "unconfirmed" && (
              <>
                <br />
                <span className={styles.unconfirmed}>
                  아직 확정되지 않았습니다 — 알림 메일이 나가야 역대 최저가로 확정됩니다. 다음 조회에서 메일이 보내지면 이 값이 그대로 확정됩니다.
                </span>
              </>
            )}
          </p>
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
                        <span className={styles.structureTag}> · {perPersonLabel(d.lowest)}</span>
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
          <h2>마지막 조회 — {stamp(latest.at)}</h2>
          <p className={styles.note}>사이트별 최저가 (왕복·편도 중 더 싼 쪽)</p>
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
                    <>
                      {won(price)}
                      <span className={styles.structureTag}> · {perPersonLabel(price)}</span>
                    </>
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
