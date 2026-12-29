import { EARLIEST_DEPART_MIN, HISTORY_PATH, LATEST_ARRIVE_MIN, QUERY } from "./lib/config";
import { readHistory, type RunRecord } from "./lib/history";
import { perPersonAverage } from "./lib/people";
import {
  buySignal,
  headlineState,
  structureLine,
  summarize,
  type DaySummary,
} from "./lib/summary";
import type { Leg, Quote, SourceName } from "./lib/types";
import CheckButton from "./CheckButton";
import styles from "./guam-watch.module.css";

export const dynamic = "force-dynamic";

const SOURCE_LABEL: Record<SourceName, string> = {
  naver: "네이버",
  skyscanner: "스카이스캐너",
  trip: "트립닷컴",
  google: "구글 항공권",
};

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

/** 07:00 / 22:00 같은 조건 문구용 */
const minuteLabel = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** "2027-02-23" → "2027.02.23" */
const dotted = (d: string) => d.replace(/-/g, ".");

/** "2027-02-23" → "02.28" 처럼 연도를 뺀 짧은 표기 */
const shortDate = (d: string) => d.slice(5).replace("-", ".");

/**
 * "2026-12-29T09:12:56+09:00" → "12.29 09:12"
 *
 * 기록 시각은 전부 +09:00 오프셋을 달고 저장되므로 문자열을 잘라 쓴다. Date 로
 * 파싱하면 이 화면을 띄운 기계의 시간대에 따라 다른 시각이 찍힌다.
 */
const stamp = (iso: string) => `${shortDate(iso.slice(0, 10))} ${iso.slice(11, 16)}`;

/** 두 날짜 사이의 박·일 수 */
function nights(from: string, to: string): { nights: number; days: number } {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  const n = Math.round(ms / 86_400_000);
  return { nights: n, days: n + 1 };
}

/** 차트 Y축용 — 2247800 → "224.8만" */
const manLabel = (n: number) => `${(n / 10_000).toFixed(1)}만`;

// ── 아이콘 (인라인 SVG — 외부 의존성 없이 또렷하게) ──────────────

const Plane = ({ className }: { className?: string }) => (
  <svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z" />
  </svg>
);

const Takeoff = ({ className }: { className?: string }) => (
  <svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M2.5 19h19v2h-19zM22.07 9.64c-.21-.8-1.03-1.27-1.83-1.06L14.92 10l-6.9-6.43-1.93.51 4.14 7.17-4.97 1.33-1.97-1.54-1.45.39 1.82 3.16.5.87 1.05-.28 5.3-1.42 4.35-1.16 5.32-1.43c.81-.22 1.28-1.04 1.07-1.83z" />
  </svg>
);

const Landing = ({ className }: { className?: string }) => (
  <svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M2.5 19h19v2h-19zM22.07 14.64c.21-.8-.26-1.62-1.07-1.83l-5.32-1.43-2.76-9.17L10.99 2v8.28l-4.97-1.33-.93-2.32-1.45-.39v5.17l1.05.28 5.3 1.42 4.35 1.17 5.32 1.42c.8.21 1.62-.26 1.83-1.06z" />
  </svg>
);

const Clock = ({ className }: { className?: string }) => (
  <svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" strokeLinecap="round" />
  </svg>
);

const CheckIcon = ({ className }: { className?: string }) => (
  <svg className={className} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
    <path d="M20 6 9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const XIcon = ({ className }: { className?: string }) => (
  <svg className={className} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
    <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
  </svg>
);

const InfoIcon = ({ className }: { className?: string }) => (
  <svg className={className} width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5" strokeLinecap="round" />
    <circle cx="12" cy="7.75" r="1" fill="currentColor" stroke="none" />
  </svg>
);

const DashIcon = ({ className }: { className?: string }) => (
  <svg className={className} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
    <path d="M5 12h14" strokeLinecap="round" />
  </svg>
);

// ── 추이 그래프 ──────────────────────────────────────────────

/**
 * 날짜별 최저가 추이. 계열이 하나뿐이라 범례가 필요 없고, 표(아래 날짜별 표)가
 * 그래프를 못 읽는 경우의 대체 뷰 역할을 한다.
 */
function TrendChart({ days }: { days: DaySummary[] }) {
  const points = days.filter((d): d is DaySummary & { lowest: number } => d.lowest !== null);
  if (points.length === 0) return null;

  const W = 640;
  const H = 200;
  const padL = 56;
  const padR = 16;
  const padT = 16;
  const padB = 28;

  const values = points.map((p) => p.lowest);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  // 값이 하나거나 전부 같으면 선이 평평해지므로 위아래로 여유를 준다
  const span = rawMax - rawMin || Math.max(rawMax * 0.01, 10_000);
  const min = rawMin - span * 0.25;
  const max = rawMax + span * 0.25;

  const x = (i: number) =>
    points.length === 1
      ? (padL + W - padR) / 2
      : padL + (i * (W - padL - padR)) / (points.length - 1);
  const y = (v: number) => padT + ((max - v) / (max - min)) * (H - padT - padB);

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(p.lowest)}`).join(" ");
  const area = `${line} L${x(points.length - 1)},${H - padB} L${x(0)},${H - padB} Z`;

  // 가로 눈금 4줄
  const ticks = [0, 1, 2, 3].map((k) => min + ((max - min) * k) / 3);
  const lowestValue = Math.min(...values);
  // 같은 값이 여러 날 이어지면 점은 전부 녹색이지만 라벨은 하나만 붙인다 —
  // 전부 붙이면 서로 겹쳐 읽을 수 없고, 기록을 처음 세운 날이 제일 의미 있다
  const bestIndex = values.indexOf(lowestValue);

  return (
    <div className={styles.chartWrap}>
      <svg
        className={styles.chart}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`날짜별 최저가 추이. ${points
          .map((p) => `${shortDate(p.date)} ${won(p.lowest)}`)
          .join(", ")}`}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line className={styles.chartGrid} x1={padL} y1={y(t)} x2={W - padR} y2={y(t)} />
            <text className={styles.chartLabel} x={padL - 8} y={y(t) + 3} textAnchor="end">
              {manLabel(t)}
            </text>
          </g>
        ))}

        {points.length > 1 && <path className={styles.chartArea} d={area} />}
        <path className={styles.chartLine} d={line} />

        {points.map((p, i) => (
          <g key={p.date}>
            <circle
              className={p.lowest === lowestValue ? styles.chartDotBest : styles.chartDot}
              cx={x(i)}
              cy={y(p.lowest)}
              r="5"
            >
              <title>{`${shortDate(p.date)} · ${won(p.lowest)}`}</title>
            </circle>
            {i === bestIndex && (
              <text
                className={styles.chartBestLabel}
                x={x(i)}
                y={y(p.lowest) + 19}
                textAnchor={
                  points.length === 1
                    ? "middle"
                    : i === 0
                      ? "start"
                      : i === points.length - 1
                        ? "end"
                        : "middle"
                }
              >
                역대 최저 {manLabel(p.lowest)}
              </text>
            )}
            <text className={styles.chartLabel} x={x(i)} y={H - 8} textAnchor="middle">
              {shortDate(p.date)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

// ── 항공권 구성 한 줄 ───────────────────────────────────────

/** "2027-02-23T09:50:00+09:00" → "09:50" (모두 KST 이므로 문자열만 자른다) */
const hhmm = (iso: string) => iso.slice(11, 16);

/** 도착이 출발보다 다음날이면 +1 을 붙인다. 지금 조건상 나올 수 없지만 데이터대로 적는다 */
const dayGap = (from: string, to: string) =>
  Math.round(
    (Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) /
      86_400_000,
  );

function LegRow({
  icon,
  label,
  from,
  to,
  leg,
  price,
}: {
  icon: React.ReactNode;
  label: string;
  from: string;
  to: string;
  leg: Leg;
  price: number | null;
}) {
  const gap = dayGap(leg.departAt, leg.arriveAt);

  return (
    <li className={styles.leg}>
      {icon}
      <span className={styles.legMain}>
        <span className={styles.legTop}>
          <span className={styles.legLabel}>{label}</span>
          <span className={styles.legCarrier}>{leg.carrier}</span>
          <span className={styles.legStops}>
            {leg.stops === 0 ? "직항" : `경유 ${leg.stops}회`}
          </span>
        </span>
        <span className={styles.legTime}>
          {shortDate(leg.departAt.slice(0, 10))} {hhmm(leg.departAt)} {from}
          <span className={styles.legArrow}>→</span>
          {hhmm(leg.arriveAt)} {to}
          {gap > 0 && <span className={styles.legNextDay}>+{gap}</span>}
        </span>
      </span>
      {price !== null && <span className={styles.legAmount}>{won(price)}</span>}
    </li>
  );
}

// ── 사이트별 비교 ────────────────────────────────────────────

/**
 * 가격을 서로 비교할 수 있는 소스들. 구글은 여기 없다 — 조건을 검증한 왕복 조합을
 * 못 받아서 같은 잣대로 비교할 수 없다. 대신 아래에 "참고가" 줄로 따로 나간다.
 */
const COMPARE_SOURCES: SourceName[] = ["naver", "skyscanner", "trip"];

function SourceTable({ latest, cheapest }: { latest: RunRecord; cheapest: number | null }) {
  const names = COMPARE_SOURCES;
  const reference = latest.reference;
  const googlePrice = reference?.prices.find((p) => p.source === "google") ?? null;
  const googleFailed = reference?.failures.includes("google") ?? false;

  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>사이트</th>
            <th className={styles.numCell}>{QUERY.adults + QUERY.children}인 총액</th>
            <th className={styles.numCell}>1인 평균</th>
            <th className={styles.numCell}>최저가 대비</th>
          </tr>
        </thead>
        <tbody>
          {names.map((name) => {
            const price = latest.perSource[name];
            const failed = latest.failures.includes(name);
            const isBest = typeof price === "number" && price === cheapest;
            const diff = typeof price === "number" && cheapest !== null ? price - cheapest : null;

            return (
              <tr key={name}>
                <td>
                  <span className={styles.srcName}>{SOURCE_LABEL[name]}</span>
                  {isBest && (
                    <span className={styles.bestTag}>
                      <CheckIcon className={styles.bestTagIcon} />
                      최저가
                    </span>
                  )}
                </td>
                {typeof price === "number" ? (
                  <>
                    <td className={styles.numCell}>{won(price)}</td>
                    <td className={`${styles.numCell} ${styles.subCell}`}>
                      {won(perPersonAverage(price))}
                    </td>
                    <td className={styles.numCell}>
                      {diff === null || diff === 0 ? (
                        <span className={styles.dash}>-</span>
                      ) : (
                        <span className={styles.diffUp}>+{won(diff)}</span>
                      )}
                    </td>
                  </>
                ) : (
                  <>
                    <td className={`${styles.numCell} ${failed ? styles.failText : styles.dash}`}>
                      {failed ? "조회 실패" : "조건 충족 없음"}
                    </td>
                    <td className={`${styles.numCell} ${styles.dash}`}>-</td>
                    <td className={`${styles.numCell} ${styles.dash}`}>-</td>
                  </>
                )}
              </tr>
            );
          })}

          {/*
           * 구글은 비교 대상이 아니라 "참고가"다. 가는 편 목록 첫 화면까지만 열려서
           * 오는 편이 우리 시각 조건을 지키는지 확인할 길이 없다 — 그 값을 다른
           * 사이트와 나란히 비교해 버리면 실제로는 살 수 없는 가격이 최저가처럼
           * 보인다. 그래서 금액은 보여주되 비교 칸(1인 평균·최저가 대비)은 비운다.
           */}
          <tr>
            <td>
              <span className={styles.srcName}>{SOURCE_LABEL.google}</span>
              <span className={styles.refTag}>참고</span>
            </td>
            <td className={styles.numCell}>
              {googlePrice !== null ? (
                <>
                  {won(googlePrice.totalPrice)}
                  <span
                    className={styles.info}
                    tabIndex={0}
                    role="note"
                    aria-label="참고가인 이유"
                    aria-describedby="google-reference-reason"
                  >
                    <InfoIcon className={styles.infoIcon} />
                    <span id="google-reference-reason" className={styles.tooltip}>
                      구글은 가는 편 목록까지만 열리고, 가는 편을 고르면 오류 화면을 돌려줍니다.
                      그래서 이 금액에 묶인 오는 편이 도착 조건({minuteLabel(LATEST_ARRIVE_MIN)}{" "}
                      이전)을 지키는지 확인할 수 없어 최저가 비교에서 뺐습니다. 인원 조회도 막혀
                      1인 요금에 {QUERY.adults + QUERY.children}을 곱한 값입니다.
                    </span>
                  </span>
                </>
              ) : (
                <span className={googleFailed ? styles.failText : styles.dash}>
                  {latest.reference === undefined
                    ? "조회 안 함"
                    : googleFailed
                      ? "조회 실패"
                      : "조건 충족 없음"}
                </span>
              )}
            </td>
            <td className={`${styles.numCell} ${styles.dash}`}>-</td>
            <td className={`${styles.numCell} ${styles.dash}`}>-</td>
          </tr>

          {/*
           * 대한항공은 소스 목록에 없다. 왜 없는지 표에 한 줄이라도 두지 않으면
           * "왜 빠졌지?" 라는 질문이 계속 돌아온다. 자동 조회가 막힌 것이지
           * 빠뜨린 것이 아니다.
           */}
          <tr>
            <td>
              <span className={styles.srcName}>대한항공</span>
            </td>
            <td className={`${styles.numCell} ${styles.dash}`}>
              자동 조회 불가
              {/*
               * 사유는 길어서 본문에 깔면 표가 지저분해진다. 아이콘에 숨기고 올리면 뜨게
               * 한다. aria-label 은 "짧은 이름"만 맡기고, 실제 설명은 aria-describedby 로
               * 연결한다 — aria-label 을 wrapper 에 달면 children 으로 계산되는 접근 가능한
               * 이름 전체를 덮어써서, 설명 span 의 텍스트가 스크린리더에 영영 안 읽히는
               * 버그가 있었다(리뷰 지적).
               */}
              <span
                className={styles.info}
                tabIndex={0}
                role="note"
                aria-label="자동 조회 불가 사유"
                aria-describedby="koreanair-unavailable-reason"
              >
                <InfoIcon className={styles.infoIcon} />
                <span id="koreanair-unavailable-reason" className={styles.tooltip}>
                  요금 조회 API 가 자동 접속에는 가짜 &ldquo;매진&rdquo; 응답만 돌려줍니다. 사람이
                  직접 열면 정상이니, 직판 특가가 궁금하면 koreanair.com 에서 가끔 확인해 보세요.
                </span>
              </span>
            </td>
            <td className={`${styles.numCell} ${styles.dash}`}>-</td>
            <td className={`${styles.numCell} ${styles.dash}`}>-</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// ── 페이지 ──────────────────────────────────────────────────

export default function GuamWatchPage() {
  const history = readHistory(HISTORY_PATH);
  const days = summarize(history);
  const latest = history.runs.at(-1) ?? null;
  const current: Quote | null = latest?.best ?? null;
  // 화면의 "역대 최저가"는 실제로 관측한 최저가다(headlineState 가 observedLowest
  // 로 구한다). history.lowest.notified 가 메일 성공 여부를 따로 말해주므로,
  // 메일이 늦어도(앱 비밀번호 만료 등) 금액 자체는 화면에서 사실과 다르지
  // 않다 — 대신 "아직 확정되지 않았다"는 사실을 함께 보여준다.
  const headline = headlineState(history);
  // 최상단 배너 — 지금 값이 지금껏 본 것 중 제일 쌀 때만 뜬다. 기준은
  // headline 과 같은 관측 최저가라 둘이 어긋나지 않는다
  const buy = buySignal(history);
  // 표에서 "최저가" 뱃지를 달 금액. 그래프 라벨은 겹침 때문에 하루에만 붙이지만,
  // 표는 줄마다 따로 읽히므로 그 금액에 도달한 날에 전부 단다 — 각 줄이
  // "이날이 여태까지 중 제일 쌌다"고 말하는 것이고, 그건 전부 사실이다
  const dayFloor = days.reduce<number | null>(
    (lo, d) => (d.lowest !== null && (lo === null || d.lowest < lo) ? d.lowest : lo),
    null,
  );
  const best = headline.kind === "none" ? null : headline.sighting;

  // 전부 실패했으면 "조건에 맞는 편이 없다"가 아니라 "아무것도 확인 못 했다"다
  // — 조용히 실패를 숨기지 않으려고 둘을 구분한다.
  const allSourcesFailed =
    latest !== null && latest.attempted > 0 && latest.failures.length === latest.attempted;

  const stay = nights(QUERY.departDate, QUERY.returnDate);
  const diff = current && best ? current.totalPrice - best.quote.totalPrice : null;
  const diffPct =
    diff !== null && best ? (Math.abs(diff) / best.quote.totalPrice) * 100 : null;
  // 헤더 배지 — 현재 최저가가 편도 2장 조합이면 "왕복"이라고 하면 거짓이다
  const structureTag = current?.structure === "oneways" ? "편도 2장" : "왕복";

  return (
    <main className={styles.page}>
      {buy && (
        <aside className={styles.buyBanner}>
          <CheckIcon className={styles.buyIcon} />
          <div>
            <p className={styles.buyHead}>
              지금이 역대 최저가입니다 —{" "}
              <span className={styles.buyAmount}>{won(buy.quote.totalPrice)}</span>
              <span className={styles.buyPer}>
                1인 {won(perPersonAverage(buy.quote.totalPrice))}
              </span>
            </p>
            <p className={styles.buyMeta}>
              {buy.isNewRecord
                ? `${stamp(buy.at)} 조회에서 신기록`
                : `${stamp(buy.since)}부터 유지 중 · ${stamp(buy.at)} 조회 기준`}
              {" · "}
              {buy.quote.structure === "oneways" ? "편도 2장" : "왕복 1장"}
            </p>
          </div>
        </aside>
      )}

      <header className={styles.header}>
        <h1 className={styles.wordmark}>
          <Plane className={styles.wordmarkIcon} />
          괌 항공권 가격 추적
        </h1>
        <span className={styles.tag}>
          {QUERY.nonstopOnly ? "직항" : "경유 포함"} {structureTag}
        </span>
      </header>

      <p className={styles.route}>
        인천 {QUERY.from} <span className={styles.routeArrow}>↔</span> 괌 {QUERY.to}
      </p>
      <p className={styles.routeMeta}>
        {dotted(QUERY.departDate)} ~ {shortDate(QUERY.returnDate)} · {stay.nights}박 {stay.days}일 ·
        성인 {QUERY.adults}명, 소아 {QUERY.children}명
      </p>

      <p className={styles.condition}>
        <Clock className={styles.conditionIcon} />
        {minuteLabel(EARLIEST_DEPART_MIN)} 이후 출발 · {minuteLabel(LATEST_ARRIVE_MIN)} 이전 도착
        (한국 시간)
      </p>

      <CheckButton />

      {/* 현재 vs 역대 */}
      <section className={styles.compare}>
        <div className={styles.compareCell}>
          <p className={styles.compareLabel}>
            현재 최저가{current ? ` · ${SOURCE_LABEL[current.source]}` : ""}
          </p>
          {current ? (
            <>
              <p className={styles.compareAmount}>{won(current.totalPrice)}</p>
              <p className={styles.comparePer}>
                1인 평균 {won(perPersonAverage(current.totalPrice))} · {structureLine(current)}
              </p>
              {diff !== null && diffPct !== null && diff !== 0 && (
                <p className={diff > 0 ? styles.deltaUp : styles.deltaDown}>
                  {diff > 0 ? "↑" : "↓"} {won(Math.abs(diff))} ({diffPct.toFixed(2)}%)
                </p>
              )}
            </>
          ) : allSourcesFailed ? (
            <p className={styles.compareNone}>
              전부 조회 실패 — 조건에 맞는 편이 있었는지 확인하지 못했습니다
            </p>
          ) : (
            <p className={styles.compareNone}>조건에 맞는 편이 없습니다</p>
          )}
        </div>

        <div className={styles.compareCell}>
          <p className={styles.compareLabel}>
            역대 최저가{best ? ` · ${shortDate(best.at.slice(0, 10))}` : ""}
          </p>
          {best ? (
            <>
              <p className={`${styles.compareAmount} ${styles.compareBest}`}>
                {won(best.quote.totalPrice)}
              </p>
              <p className={styles.comparePer}>
                1인 평균 {won(perPersonAverage(best.quote.totalPrice))} ·{" "}
                {structureLine(best.quote)}
              </p>
              {headline.kind === "unconfirmed" && (
                <p className={styles.compareWarn}>
                  <InfoIcon className={styles.compareWarnIcon} />
                  아직 확정되지 않았습니다 — 알림 메일이 나가야 역대 최저가로
                  확정됩니다. 다음 조회에서 메일 발송이 성공하면 이 값이 그대로
                  확정됩니다.
                </p>
              )}
            </>
          ) : (
            <p className={styles.compareNone}>아직 없습니다</p>
          )}
        </div>
      </section>

      {/* 구성 */}
      {current && (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>
            현재 최저가 항공권 구성 ·{" "}
            {current.structure === "oneways" ? "편도 조합" : "왕복 1장"}
          </h2>
          <ul className={styles.legs}>
            <LegRow
              icon={<Takeoff className={styles.legIcon} />}
              label="가는 편"
              from={QUERY.from}
              to={QUERY.to}
              leg={current.outbound}
              price={current.legPrices?.out ?? null}
            />
            <LegRow
              icon={<Landing className={styles.legIcon} />}
              label="오는 편"
              from={QUERY.to}
              to={QUERY.from}
              leg={current.inbound}
              price={current.legPrices?.in ?? null}
            />
          </ul>
          <p className={styles.legNote}>
            {current.structure === "oneways" ? (
              <>
                편도 2장을 <strong>따로</strong> 구매해야 이 가격입니다. 왕복 1장으로 사면 더
                비쌉니다.
              </>
            ) : (
              <>왕복 항공권 1장으로 구매합니다. 편도 2장으로 나눠 사는 쪽이 더 비쌉니다.</>
            )}
          </p>
        </section>
      )}

      {/* 사이트별 */}
      {latest && (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>사이트별 가격 비교</h2>
          <SourceTable latest={latest} cheapest={current?.totalPrice ?? null} />
          <p className={styles.tableFoot}>
            마지막 조회 · {latest.at.slice(5, 16).replace("T", " ")} · 왕복·편도 중 싼 쪽
          </p>
        </section>
      )}

      {/* 추이 */}
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>날짜별 최저가 추이</h2>
        {days.some((d) => d.lowest !== null) ? (
          <>
            <TrendChart days={days} />
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>날짜</th>
                    <th className={styles.numCell}>최저가</th>
                    <th className={styles.numCell}>1인 평균</th>
                    <th>구성</th>
                    <th className={styles.numCell}>조회</th>
                  </tr>
                </thead>
                <tbody>
                  {days.map((d) => (
                    <tr key={d.date}>
                      <td>
                        {shortDate(d.date)}
                        {d.lowest !== null && d.lowest === dayFloor && (
                          <span className={styles.bestTag}>
                            <CheckIcon className={styles.bestTagIcon} />
                            최저가
                          </span>
                        )}
                      </td>
                      <td className={styles.numCell}>
                        {d.lowest === null ? <span className={styles.barNone}>—</span> : won(d.lowest)}
                      </td>
                      <td className={`${styles.numCell} ${styles.subCell}`}>
                        {d.lowest === null ? "—" : won(perPersonAverage(d.lowest))}
                      </td>
                      <td className={styles.subCell}>
                        {d.lowestStructure === "oneways"
                          ? "편도 2장"
                          : d.lowestStructure === "roundtrip"
                            ? "왕복 1장"
                            : "—"}
                      </td>
                      <td className={`${styles.numCell} ${styles.subCell}`}>
                        {d.runCount}회{d.emptyRuns > 0 ? ` (0건 ${d.emptyRuns})` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className={styles.compareNone}>아직 조건에 맞는 편을 찾지 못했습니다.</p>
        )}
      </section>

      <p className={styles.footNote}>
        시각은 모두 한국 시간입니다 — 항공권 사이트가 보여주는 괌 현지 시각보다 1시간 이릅니다.
        금액은 {QUERY.adults + QUERY.children}명 합계이며, 사이트가 크게 띄우는 1인당 성인 운임보다
        높게 보입니다. 매일 09:30 에 자동으로 조회하고, 역대 최저가가 갱신될 때만 메일을 보냅니다.
      </p>
    </main>
  );
}
