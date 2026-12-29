import nodemailer from "nodemailer";
import { MAIL_TO, QUERY } from "./config";
import { perPersonLabel } from "./people";
import type { Quote, SourceName } from "./types";

/** 메일에 쓰는 소스 표시 이름 */
const SOURCE_LABEL: Record<SourceName, string> = {
  naver: "네이버 항공권",
  skyscanner: "스카이스캐너",
  trip: "트립닷컴",
  google: "구글 항공권",
};

/**
 * 메일의 "사이트별 최저가" 에 싣는 소스들. 구글은 없다 — 조건을 검증 못 한
 * 참고가만 내놓기 때문이다(sources/google.ts 상단 설명). 메일은 "이 값으로 사라"
 * 는 문서라서, 검증 못 한 값은 한 줄도 끼면 안 된다. 참고가는 화면에만 둔다.
 */
const MAIL_SOURCES: SourceName[] = ["naver", "skyscanner", "trip"];

const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];

function won(n: number): string {
  return `₩${n.toLocaleString("ko-KR")}`;
}

/** KST ISO 에서 "MM-DD(요일) HH:MM" 을 뽑는다. 머신 시간대와 무관하게 문자열만 읽는다 */
function stamp(iso: string): string {
  const [date, time] = iso.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const wd = WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${date.slice(5)}(${wd}) ${time.slice(0, 5)}`;
}

function legLine(iso1: string, from: string, iso2: string, to: string, carrier: string, stops: number): string {
  const [, time2] = iso2.split("T");
  const connectionStr = stops === 0 ? "직항" : `경유 ${stops}회`;
  return `  ${stamp(iso1)} ${from} → ${time2.slice(0, 5)} ${to}  ${carrier} ${connectionStr}`;
}

export interface MailArgs {
  best: Quote;
  /** 직전 역대 최저가. 첫 실행이면 null */
  prev: number | null;
  /**
   * 같은 비교에서 나온 왕복 1장의 최저가. best.structure 가 "oneways" 일 때
   * "왕복으로 사면 얼마인지"를 보여주는 데만 쓴다. 왕복 쪽에 조건에 맞는 편이
   * 없으면 null — 그때는 비교 문구를 생략한다.
   */
  roundtripPrice?: number | null;
  perSource: Partial<Record<SourceName, number | null>>;
  failures: SourceName[];
  /** 실행 시각 KST ISO */
  at: string;
}

/**
 * 제목은 알림 미리보기에서 가장(때로는 유일하게) 보이는 자리다. structure 를
 * 안 주면 왕복 그대로다 — 기존 호출부·테스트와 바이트 단위로 같아야 한다.
 * oneways 면 "(편도 2장)" 을 금액 바로 뒤에 넣는다 — 미리보기가 중간에서
 * 잘려도 "금액 + 편도 2장" 까지는 살아남아야 왕복으로 오인하지 않는다.
 */
export function buildSubject(
  price: number,
  prev: number | null,
  structure: Quote["structure"] = "roundtrip",
): string {
  const tag = structure === "oneways" ? " (편도 2장)" : "";
  if (prev === null) return `[괌 항공권] 감시 시작 ${won(price)}${tag}`;
  return `[괌 항공권] 최저가 갱신 ${won(price)}${tag} (이전 ${won(prev)})`;
}

/**
 * structure 가 "oneways" 일 때만 쓴다. 본문 맨 위, 제목 바로 아래에 둔다 —
 * 제목은 금액이 핵심이라 구조까지 넣지 않지만, 본문은 이 줄을 안 읽고 그냥
 * 왕복 1장을 결제하면 48,600원(실측 기준) 더 비싼 쪽을 사게 된다. 그게 이
 * 기능이 존재하는 이유이므로 가장 먼저, 가장 눈에 띄게 적는다.
 */
function onewayNoticeLines(best: Quote, roundtripPrice: number | null): string[] {
  const legs = best.legPrices;
  if (!legs) return [];
  const lines: string[] = [];
  if (roundtripPrice !== null) {
    const diff = roundtripPrice - best.totalPrice;
    lines.push(
      `★ 편도 2장을 따로 사야 이 가격입니다 (왕복 1장이면 ${won(roundtripPrice)}, ${diff.toLocaleString("ko-KR")}원 비쌈)`,
    );
  } else {
    lines.push("★ 편도 2장을 따로 사야 이 가격입니다 (같은 소스에 조건에 맞는 왕복 편이 없었습니다)");
  }
  lines.push(`  가는 편 ${won(legs.out)}`);
  lines.push(`  오는 편 ${won(legs.in)}`);
  return lines;
}

export function buildBody(a: MailArgs): string {
  const lines: string[] = [];

  // 첫 줄은 미리보기에서 혼자 읽힐 수 있다 — "왕복"을 티켓 종류로 말하면
  // 편도 2장 합계인데 왕복 가격처럼 읽혀서, 이 메일이 막으려던 실수(더 비싼
  // 왕복 결제)를 그대로 유발한다. structure 별로 문구 자체를 다르게 둔다
  const totalLabel = a.best.structure === "oneways" ? "편도 2장 합계" : "왕복 직항 총액";
  lines.push(`성인 2 · 소아 1, ${totalLabel} ${won(a.best.totalPrice)}`);
  // 1인당 평균가는 총액 줄 "다음" 줄에 둔다 — 총액 줄은 미리보기에서 혼자
  // 읽혀 바이트 단위로 고정돼 있고(테스트로 보장), 편도 2장일 때는 "★" 경고
  // 줄보다 먼저 보여야 사이트가 거는 1인당 수치와 바로 비교할 수 있다
  lines.push(perPersonLabel(a.best.totalPrice));
  if (a.best.structure === "oneways") {
    lines.push(...onewayNoticeLines(a.best, a.roundtripPrice ?? null));
  }
  if (a.prev !== null) {
    lines.push(`이전 최저가보다 ${(a.prev - a.best.totalPrice).toLocaleString("ko-KR")}원 내렸습니다.`);
  } else {
    lines.push("감시를 시작합니다. 앞으로는 이 값보다 쌀 때만 메일이 옵니다.");
  }
  lines.push("");

  lines.push("일정 (모두 한국 시간 기준)");
  lines.push(
    legLine(a.best.outbound.departAt, QUERY.from, a.best.outbound.arriveAt, QUERY.to, a.best.outbound.carrier, a.best.outbound.stops),
  );
  lines.push(
    legLine(a.best.inbound.departAt, QUERY.to, a.best.inbound.arriveAt, QUERY.from, a.best.inbound.carrier, a.best.inbound.stops),
  );
  lines.push("");

  lines.push(`찾은 곳: ${SOURCE_LABEL[a.best.source]}`);
  if (a.best.deepLink) lines.push(a.best.deepLink);
  // 편도 2장은 링크도 두 개다 — 왕복용 deepLink 하나만 주면 사용자가 어디서
  // 오는 편을 살지 알 수 없다
  if (a.best.outboundDeepLink) lines.push(`  가는 편: ${a.best.outboundDeepLink}`);
  if (a.best.inboundDeepLink) lines.push(`  오는 편: ${a.best.inboundDeepLink}`);
  lines.push("");

  // perSource 는 이제 왕복·편도 2장 중 그 소스에서 더 싼 쪽이다(run.ts 참고).
  // 제목을 "사이트별 최저가"로만 두면, 독자는 이게 전부 왕복 가격인 줄 알고
  // 헤드라인(편도 2장 합계일 수 있다)과 숫자가 다르면 둘 중 하나가 틀렸다고
  // 의심한다 — 폰에서 훑어볼 때 가장 오독하기 쉬운 지점이라 제목에서부터
  // "구조 안 가리고 더 싼 쪽"임을 밝힌다. 행마다 "(편도)" 를 다는 대신
  // 제목 한 줄로 설명하는 쪽을 골랐다 — 대부분의 소스는 아직 왕복만 있어서
  // 행마다 달면 거의 다 "(왕복)" 으로 도배돼 오히려 훑어보기 어려워진다.
  lines.push("사이트별 최저가 (왕복·편도 중 더 싼 쪽)");
  for (const name of MAIL_SOURCES) {
    const price = a.perSource[name];
    const isFailed = a.failures.includes(name);
    if (isFailed) {
      lines.push(`  ${SOURCE_LABEL[name]}: 조회 실패`);
    } else if (price == null) {
      lines.push(`  ${SOURCE_LABEL[name]}: 없음`);
    } else {
      lines.push(`  ${SOURCE_LABEL[name]}: ${won(price)} (${perPersonLabel(price)})`);
    }
  }

  if (a.failures.length > 0) {
    lines.push("");
    lines.push(`조회 실패: ${a.failures.map((f) => SOURCE_LABEL[f]).join(", ")}`);
    lines.push("해당 사이트는 이번 비교에서 빠졌습니다.");
  }

  return lines.join("\n");
}

export function buildBrokenSubject(): string {
  return "[괌 항공권] 조회가 깨졌습니다";
}

export function buildBrokenBody(failures: SourceName[], since: string): string {
  return [
    `${since.slice(0, 10)} 부터 모든 사이트가 연속으로 조회에 실패하고 있습니다.`,
    "",
    `실패한 곳: ${failures.map((f) => SOURCE_LABEL[f]).join(", ")}`,
    "",
    "사이트가 개편됐거나 봇 차단에 걸렸을 가능성이 큽니다.",
    "복구될 때까지 이 메일은 다시 보내지 않습니다.",
  ].join("\n");
}

/**
 * Gmail SMTP 로 보낸다. 접속 정보는 .env.local 에서 온다.
 * 값이 없으면 조회를 시작하기 전에 알아야 하므로 여기서 바로 던진다.
 */
export async function sendMail(subject: string, body: string): Promise<void> {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) {
    throw new Error("GMAIL_USER / GMAIL_APP_PASSWORD 가 비어 있습니다 (.env.local 확인)");
  }

  const transport = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
  });

  await transport.sendMail({ from: user, to: MAIL_TO, subject, text: body });
}
