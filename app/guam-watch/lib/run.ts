import { BROKEN_AFTER_FAILURES, QUERY, WATCH_UNTIL } from "./config";
import { cheapest, cheapestBySource, filterQuotes } from "./filter";
import { isNewLowest, recordRun, type History, type RunRecord } from "./history";
import { buildBody, buildBrokenBody, buildBrokenSubject, buildSubject } from "./mail";
import type { SearchQuery, Source, SourceName, SourceResult } from "./types";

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
  const best = cheapest(matched);
  deps.log(`조건 충족 ${matched.length}건${best ? `, 최저가 ${best.totalPrice}` : ""}`);

  const history = deps.readHistory();
  const prev = history.lowest?.quote.totalPrice ?? null;
  const beats = best !== null && isNewLowest(history, best.totalPrice);

  const run: RunRecord = {
    at,
    best,
    perSource: cheapestBySource(matched),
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
        buildSubject(best.totalPrice, prev),
        buildBody({ best, prev, perSource: run.perSource, failures, at }),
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
