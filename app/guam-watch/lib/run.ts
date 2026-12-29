import { BROKEN_AFTER_FAILURES, QUERY, WATCH_UNTIL } from "./config";
import { cheapest, cheapestBySource, cheapestLegQuote, filterLegQuotes, filterQuotes } from "./filter";
import { isNewLowest, recordRun, type History, type RunRecord } from "./history";
import { buildBody, buildBrokenBody, buildBrokenSubject, buildSubject } from "./mail";
import type {
  LegQuote,
  Quote,
  ReferencePrice,
  ReferenceSource,
  SearchQuery,
  Source,
  SourceName,
  SourceResult,
} from "./types";

/** 바깥 세계는 전부 주입받는다. 덕분에 네트워크·파일·메일 없이 흐름을 테스트한다 */
export interface RunDeps {
  sources: Source[];
  /**
   * 조건을 끝까지 검증하지 못한 참고가만 내놓는 소스(구글). sources 와 일부러 다른
   * 칸이다 — 한 배열에 섞으면 언젠가 참고가가 최저가 판정으로 흘러들어간다.
   * 비워두면 참고가를 아예 보지 않는다.
   */
  referenceSources?: ReferenceSource[];
  now: () => Date;
  readHistory: () => History;
  writeHistory: (h: History) => void;
  sendMail: (subject: string, body: string) => Promise<void>;
  log: (msg: string) => void;
}

/**
 * 지금 시각을 KST ISO 로. 머신 시간대와 무관하게 늘 +09:00 으로 찍는다.
 * export 한 이유(Task 18 Fix 5): data/guam-check.log 가 toISOString()(UTC) 을 써서
 * history.json 과 9시간 어긋나 있었다. 같은 KST 포매터를 scripts/guam-check.ts 가
 * 재사용하도록 여기서 내보낸다 — 포매터를 두 번 짜면 언젠가 둘이 어긋난다.
 */
export function nowKst(now: Date): string {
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
 * 편도 조회 실패는 왕복 결과로 진행해야 하므로 예외를 삼켜 왕복 쪽 failures 목록엔
 * 올리지 않는다 — 편도는 왕복에 "추가로" 더 싼 길이 있는지 보는 보너스 경로이지,
 * 핵심 조회가 아니다. 다만 실패 자체를 완전히 숨기면(Task 18 이전) "편도를 조회했는데
 * 왕복이 이겼다"와 "편도 조회가 터져서 못 봤다"를 구분할 수 없다 — onFailure 로
 * 호출자에게 알린다.
 */
async function collectLegs(
  sources: Source[],
  q: SearchQuery,
  direction: "out" | "in",
  onFailure: (source: SourceName, reason: string) => void,
): Promise<LegQuote[]> {
  const out: LegQuote[] = [];
  for (const source of sources) {
    if (!source.fetchLegQuotes) continue;
    try {
      out.push(...(await source.fetchLegQuotes(q, direction)));
    } catch (e) {
      onFailure(source.name, e instanceof Error ? e.message : String(e));
    }
  }
  return out;
}

/**
 * 참고가 소스를 조회한다. 실패는 호출자에게 값으로 돌려준다 — 본 조회의 failures 에
 * 절대 섞지 않는다. 섞으면 참고가 하나가 깨졌을 뿐인데 화면·메일이 "사이트 조회
 * 실패"라고 말하고, 최악의 경우 "전부 실패" 경고까지 오염된다.
 */
async function collectReferences(
  sources: ReferenceSource[],
  q: SearchQuery,
  log: (msg: string) => void,
): Promise<{ prices: ReferencePrice[]; failures: SourceName[] }> {
  const prices: ReferencePrice[] = [];
  const failures: SourceName[] = [];
  for (const source of sources) {
    try {
      const found = await source.fetchReference(q);
      prices.push(...found);
      log(
        found.length === 0
          ? `${source.name} 참고가: 조건에 맞는 가는 편 없음`
          : `${source.name} 참고가: ${found[0].totalPrice}(조건 미검증, 최저가 판정 제외)`,
      );
    } catch (e) {
      failures.push(source.name);
      log(`${source.name} 참고가 조회 실패 — ${msg(e)}`);
    }
  }
  return { prices, failures };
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
  const onewayFailures = new Set<SourceName>();
  const onFailure = (direction: "out" | "in") => (source: SourceName, reason: string) => {
    onewayFailures.add(source);
    const label = direction === "out" ? "가는 편" : "오는 편";
    deps.log(`${source} 편도(${label}) 조회 실패 — ${reason}`);
  };
  const outLegs = filterLegQuotes(await collectLegs(deps.sources, QUERY, "out", onFailure("out")));
  const inLegs = filterLegQuotes(await collectLegs(deps.sources, QUERY, "in", onFailure("in")));
  const onewayQuotes = composeOneways(outLegs, inLegs);
  const onewayCheck: RunRecord["onewayCheck"] = {
    attempted: deps.sources.some((s) => s.fetchLegQuotes !== undefined),
    candidates: onewayQuotes.length,
    failures: [...onewayFailures],
  };

  // 참고가. 본 조회와 완전히 별개 경로다 — 아래 best 계산에 들어가지 않는다
  const referenceSources = deps.referenceSources ?? [];
  const reference = await collectReferences(referenceSources, QUERY, deps.log);

  // 왕복과 편도 조합을 한 묶음으로 보고 최저가를 고른다 — 어느 구조든 싼 쪽이 이긴다
  const best = cheapest([...matched, ...onewayQuotes]);
  deps.log(
    `조건 충족 ${matched.length}건(편도 조합 ${onewayQuotes.length}건)` +
      `${best ? `, 최저가 ${best.totalPrice}(${best.structure})` : ""}`,
  );

  const history = deps.readHistory();
  // "역대 최저가보다 싸지 않다" 로그(아래)는 관측된 lowest 와 비교한다 — 메일
  // 내용의 "이전" 과는 다른 축이므로 별도 변수로 둔다(바로 아래 prevNotified 참고).
  const observedPrev = history.lowest?.quote.totalPrice ?? null;
  const isNewLow = best !== null && isNewLowest(history, best.totalPrice);
  // 이번 run 이 신기록을 내지 못했어도, 아직 알리지 못한 더 싼 값이 남아 있으면
  // 그 값을 계속 재시도해야 한다 — "성공했다고 가정"한 롤백이 지키려던 목적이다.
  // (Task 18 Fix 1: 단, 관측값 자체는 이제 롤백하지 않는다)
  const pendingLowest = history.lowest !== null && !history.lowest.notified;
  const beats = isNewLow || pendingLowest;
  // 실제로 알릴 대상. 이번 run 이 신기록이면 이번 값, 아니면 아직 못 알린 예전
  // 관측값(history.lowest) 그대로다 — 이번 run 의 (신기록이 아닌) best 로 바꿔치기하면
  // "신기록이 아닌데 신기록처럼" 알리는, 이 Fix 가 고치려던 결함이 재발한다.
  const notifyQuote = isNewLow ? best : (history.lowest?.quote ?? null);
  // 메일 문구의 "이전 최저가" 는 history.lowest(관측값)가 아니라 "마지막으로 실제
  // 통보한 값" 이어야 한다. 재시도(pendingLowest) 때는 notifyQuote 가 바로
  // history.lowest.quote 와 같으므로, "이전" 에도 그걸 쓰면 "최저가 갱신 X원
  // (이전 X원)" 이라는 자기모순 메일이 나간다 — 2차 리뷰에서 지적된 결함
  // (Task 18 Finding 1). lastNotifiedPrice 는 그 둘을 분리해 둔 별도 필드다.
  const prevNotified = history.lastNotifiedPrice;

  const run: RunRecord = {
    at,
    best,
    // 왕복·편도 Quote[] 를 합친 전체에서 소스별 최저가를 뽑는다. matched 만 보면
    // 편도 조합이 더 싼 소스도 (더 비싼) 왕복 가격으로 표에 찍혀서, 헤드라인이
    // 말하는 가격과 표의 같은 소스 가격이 서로 달라지는 모순이 생긴다.
    perSource: cheapestBySource([...matched, ...onewayQuotes]),
    failures,
    attempted: deps.sources.length,
    onewayCheck,
    // 참고 소스를 하나도 돌리지 않았으면 칸 자체를 만들지 않는다 — "참고가가
    // 없었다"와 "참고가를 보지 않았다"는 다른 사실이다
    ...(referenceSources.length > 0 ? { reference } : {}),
  };
  // recordRun 은 관측값을 기준으로 lowest 를 전진시킨다 — notified 는 "성공했다고
  // 가정"하고 true 로 낙관적으로 채운다. 메일이 실제로 실패하면 아래에서 notified 만
  // false 로 고친다 — 관측값(quote) 자체는 메일 성공 여부와 무관하게 유지한다
  // (Task 18 Fix 1: 이전엔 lowest 전체를 롤백해서 더 싼 관측값을 영영 잃어버렸다).
  let next = recordRun(history, run);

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

  if (beats && notifyQuote !== null) {
    try {
      await deps.sendMail(
        buildSubject(notifyQuote.totalPrice, prevNotified, notifyQuote.structure),
        buildBody({
          best: notifyQuote,
          prev: prevNotified,
          roundtripPrice: roundtripBest?.totalPrice ?? null,
          perSource: run.perSource,
          failures,
          at,
        }),
      );
      // 성공했다 — next.lowest 가 이미 notified:true(낙관적 기본값)가 아니면(=이전
      // run 에서 실패해 false 로 남아있던 재시도였다면) 여기서 true 로 올려준다.
      if (next.lowest !== null && !next.lowest.notified) {
        next = { ...next, lowest: { ...next.lowest, notified: true } };
      }
      // 실제로 통보에 성공했으니 "마지막으로 통보한 값" 을 이번 값으로 갱신한다.
      // 다음에 또 재시도가 필요해지면, 그 "이전" 은 바로 이 값이어야 한다.
      next = { ...next, lastNotifiedPrice: notifyQuote.totalPrice };
      deps.log(`메일을 보냈습니다: ${notifyQuote.totalPrice}`);
    } catch (e) {
      // 가격 메일이 실패했다. lowest 의 관측값(quote)은 그대로 두고 notified 만
      // false 로 남긴다 — 다음 실행이 같은 값을 다시 "아직 못 알림"으로 보고 재시도한다.
      // (이전엔 lowest 전체를 롤백해서 이 관측값 자체를 잃어버렸다 — Task 18 Fix 1)
      // lastNotifiedPrice 는 건드리지 않는다 — 실제로 통보된 적이 없으므로
      // "마지막으로 통보한 값"은 바뀌지 않았다.
      if (next.lowest !== null) {
        next = { ...next, lowest: { ...next.lowest, notified: false } };
      }
      deps.log(`최저가 메일 발송 실패 — 기록은 남기고 다음에 다시 시도합니다: ${msg(e)}`);
      mailError = e;
    }
  } else if (best !== null) {
    deps.log(`역대 최저가(${observedPrev})보다 싸지 않아 메일을 보내지 않습니다.`);
  }

  // 메일 성공/실패와 무관하게 이번 run 은 항상 기록한다 — 이게 이번 수정의 핵심이다.
  deps.writeHistory(next);

  // 기록은 다 썼으니 이제 던진다. 프로세스가 비정상 종료해야 스케줄러가 실패를 알아챈다.
  if (mailError !== undefined) throw mailError;
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
