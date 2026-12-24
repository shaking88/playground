import { BROKEN_AFTER_FAILURES, QUERY, WATCH_UNTIL } from "./config";
import { cheapest, cheapestBySource, cheapestLegQuote, filterLegQuotes, filterQuotes } from "./filter";
import { isNewLowest, recordRun, type History, type RunRecord } from "./history";
import { buildBody, buildBrokenBody, buildBrokenSubject, buildSubject } from "./mail";
import type { LegQuote, Quote, SearchQuery, Source, SourceName, SourceResult } from "./types";

/** 바깥 세계는 전부 주입받는다. 덕분에 네트워크·파일·메일 없이 흐름을 테스트한다 */
export interface RunDeps {
  sources: Source[];
  now: () => Date;
  readHistory: () => History;
  writeHistory: (h: History) => void;
  sendMail: (subject: string, body: string) => Promise<void>;
  log: (msg: string) => void;
}

/** 지금 시각을 KST ISO 로. 머신 시간대와 무관하게 늘 +09:00 으로 찍는다 */
function nowKst(now: Date): string {
  const k = new Date(now.getTime() + 9 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())}` +
    `T${p(k.getUTCHours())}:${p(k.getUTCMinutes())}:${p(k.getUTCSeconds())}+09:00`
  );
}

/**
 * 소스를 차례로 조회한다. 예외를 값으로 바꿔 담아서, 하나가 터져도 나머지가 돈다.
 * 브라우저 소스들이 창 하나를 돌려쓰므로 병렬로 돌리지 않는다.
 */
export async function collect(sources: Source[], q: SearchQuery): Promise<SourceResult[]> {
  const out: SourceResult[] = [];
  for (const source of sources) {
    try {
      out.push({ source: source.name, quotes: await source.fetchQuotes(q) });
    } catch (e) {
      out.push({
        source: source.name,
        quotes: [],
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return out;
}

/**
 * fetchLegQuotes 를 구현한 소스만 한 방향을 조회한다. 구현하지 않은 소스는 조용히
 * 건너뛴다 (선택 구현이라서다 — Task 16 이전까지는 아무 소스도 구현하지 않는다).
 * 편도 조회 실패는 왕복 결과로 진행해야 하므로 예외를 삼킨다 — collect 와 달리
 * failures 목록에 올리지 않는다. 편도는 왕복에 "추가로" 더 싼 길이 있는지 보는
 * 보너스 경로이지, 핵심 조회가 아니다.
 */
async function collectLegs(
  sources: Source[],
  q: SearchQuery,
  direction: "out" | "in",
): Promise<LegQuote[]> {
  const out: LegQuote[] = [];
  for (const source of sources) {
    if (!source.fetchLegQuotes) continue;
    try {
      out.push(...(await source.fetchLegQuotes(q, direction)));
    } catch {
      // 무시하고 다음 소스로. 왕복 결과는 이것과 무관하게 진행된다
    }
  }
  return out;
}

/**
 * 조건을 통과한 가는 편·오는 편 최저가를 "같은 소스 안에서만" 합쳐 Quote 를 만든다.
 * 소스를 섞지 않는다 — 네이버 가는 편 + 트립닷컴 오는 편처럼 서로 다른 사이트에서
 * 한 장씩 사는 것도 실제로는 가능하지만, 그러면 "어디서 사라"가 두 곳이 되어
 * 메일이 복잡해진다. 1차는 소스 교차 합성을 하지 않는다.
 */
function composeOneways(outs: LegQuote[], ins: LegQuote[]): Quote[] {
  const sources = new Set([...outs, ...ins].map((l) => l.source));
  const quotes: Quote[] = [];
  for (const source of sources) {
    const out = cheapestLegQuote(outs.filter((l) => l.source === source));
    const inn = cheapestLegQuote(ins.filter((l) => l.source === source));
    if (out === null || inn === null) continue;
    quotes.push({
      source,
      structure: "oneways",
      // 사용자가 실제로 지불할 금액이다 — 반올림 없이 두 편도 가격을 그대로 더한다
      totalPrice: out.totalPrice + inn.totalPrice,
      outbound: out.leg,
      inbound: inn.leg,
      legPrices: { out: out.totalPrice, in: inn.totalPrice },
      outboundDeepLink: out.deepLink,
      inboundDeepLink: inn.deepLink,
    });
  }
  return quotes;
}

export async function runCheck(deps: RunDeps): Promise<void> {
  const at = nowKst(deps.now());

  if (at.slice(0, 10) > WATCH_UNTIL) {
    deps.log(`감시 종료일(${WATCH_UNTIL})이 지났습니다. 아무것도 하지 않습니다.`);
    return;
  }

  const results = await collect(deps.sources, QUERY);
  const failures = results.filter((r) => r.error).map((r) => r.source);
  for (const r of results) {
    deps.log(r.error ? `${r.source}: 실패 — ${r.error}` : `${r.source}: ${r.quotes.length}건`);
  }

  const matched = filterQuotes(results.flatMap((r) => r.quotes));
  const roundtripBest = cheapest(matched);

  // 편도 2장 비교. 왕복 조회와 완전히 별개 경로다 — 편도 조회가 없거나 실패해도
  // 위의 matched/roundtripBest 는 전혀 영향받지 않는다
  const outLegs = filterLegQuotes(await collectLegs(deps.sources, QUERY, "out"));
  const inLegs = filterLegQuotes(await collectLegs(deps.sources, QUERY, "in"));
  const onewayQuotes = composeOneways(outLegs, inLegs);

  // 왕복과 편도 조합을 한 묶음으로 보고 최저가를 고른다 — 어느 구조든 싼 쪽이 이긴다
  const best = cheapest([...matched, ...onewayQuotes]);
  deps.log(
    `조건 충족 ${matched.length}건(편도 조합 ${onewayQuotes.length}건)` +
      `${best ? `, 최저가 ${best.totalPrice}(${best.structure})` : ""}`,
  );

  const history = deps.readHistory();
  const prev = history.lowest?.quote.totalPrice ?? null;
  const beats = best !== null && isNewLowest(history, best.totalPrice);

  const run: RunRecord = {
    at,
    best,
    // 왕복·편도 Quote[] 를 합친 전체에서 소스별 최저가를 뽑는다. matched 만 보면
    // 편도 조합이 더 싼 소스도 (더 비싼) 왕복 가격으로 표에 찍혀서, 헤드라인이
    // 말하는 가격과 표의 같은 소스 가격이 서로 달라지는 모순이 생긴다.
    perSource: cheapestBySource([...matched, ...onewayQuotes]),
    failures,
    attempted: deps.sources.length,
  };
  // recordRun 은 lowest 를 이번 값으로 올려버린 "성공했다고 가정한" 기록이다.
  // 메일이 실제로 도착해야만 이 값을 쓴다 — 메일이 실패했는데 lowest 를 올려버리면
  // 다음 실행이 "이미 역대 최저가" 로 보고 영영 다시 알리지 않는다.
  let next = recordRun(history, run);
  // 메일이 실패하면 이걸로 되돌린다: 이번 run 은 기록에 남기되 lowest 는 이전 값 그대로 둔다.
  const heldLowest = history.lowest;

  // 메일 실패는 즉시 던지지 않고 기록까지 다 쓴 뒤에 던진다. 그래야 가격·실패 둘 다
  // 기록에 남고, 스케줄러의 LastTaskResult 에도 실패가 보인다.
  let mailError: unknown;

  const allFailed = run.attempted > 0 && failures.length === run.attempted;
  const shouldWarn =
    allFailed &&
    next.consecutiveTotalFailures >= BROKEN_AFTER_FAILURES &&
    next.brokenNotifiedAt === undefined;

  if (shouldWarn) {
    try {
      await deps.sendMail(buildBrokenSubject(), buildBrokenBody(failures, at));
      next = { ...next, brokenNotifiedAt: at };
      deps.log("조회가 깨졌다는 경고를 보냈습니다.");
    } catch (e) {
      // 경고 메일이 실패했다. brokenNotifiedAt 을 찍지 않아야 다음 실행에서 다시 경고를
      // 시도한다 — 찍어버리면 실제로는 전달되지 않은 경고가 영영 재발송되지 않는다.
      deps.log(`조회 깨짐 경고 메일 발송 실패 — 기록은 남기고 다음에 다시 시도합니다: ${msg(e)}`);
      mailError = e;
    }
  } else if (!allFailed && next.brokenNotifiedAt !== undefined) {
    // 복구됐으니 경고 기록을 지운다. 다음에 또 깨지면 다시 알려야 한다
    const { brokenNotifiedAt: _dropped, ...rest } = next;
    next = rest;
  }

  if (beats && best !== null) {
    try {
      await deps.sendMail(
        buildSubject(best.totalPrice, prev, best.structure),
        buildBody({ best, prev, roundtripPrice: roundtripBest?.totalPrice ?? null, perSource: run.perSource, failures, at }),
      );
      deps.log(`메일을 보냈습니다: ${best.totalPrice}`);
    } catch (e) {
      // 가격 메일이 실패했다. lowest 를 heldLowest 로 되돌려 이번 신기록을 "아직 못 알림"
      // 상태로 남긴다 — 다음 실행이 같은 값을 다시 신기록으로 보고 재시도하게 된다.
      next = { ...next, lowest: heldLowest };
      deps.log(`최저가 메일 발송 실패 — 기록은 남기고 다음에 다시 시도합니다: ${msg(e)}`);
      mailError = e;
    }
  } else if (best !== null) {
    deps.log(`역대 최저가(${prev})보다 싸지 않아 메일을 보내지 않습니다.`);
  }

  // 메일 성공/실패와 무관하게 이번 run 은 항상 기록한다 — 이게 이번 수정의 핵심이다.
  deps.writeHistory(next);

  // 기록은 다 썼으니 이제 던진다. 프로세스가 비정상 종료해야 스케줄러가 실패를 알아챈다.
  if (mailError !== undefined) throw mailError;
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
