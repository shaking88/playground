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
  let next = recordRun(history, run);

  const allFailed = run.attempted > 0 && failures.length === run.attempted;
  const shouldWarn =
    allFailed &&
    next.consecutiveTotalFailures >= BROKEN_AFTER_FAILURES &&
    next.brokenNotifiedAt === undefined;

  if (shouldWarn) {
    await deps.sendMail(buildBrokenSubject(), buildBrokenBody(failures, at));
    next = { ...next, brokenNotifiedAt: at };
    deps.log("조회가 깨졌다는 경고를 보냈습니다.");
  } else if (!allFailed && next.brokenNotifiedAt !== undefined) {
    // 복구됐으니 경고 기록을 지운다. 다음에 또 깨지면 다시 알려야 한다
    const { brokenNotifiedAt: _dropped, ...rest } = next;
    next = rest;
  }

  if (beats && best !== null) {
    await deps.sendMail(
      buildSubject(best.totalPrice, prev),
      buildBody({ best, prev, perSource: run.perSource, failures, at }),
    );
    deps.log(`메일을 보냈습니다: ${best.totalPrice}`);
  } else if (best !== null) {
    deps.log(`역대 최저가(${prev})보다 싸지 않아 메일을 보내지 않습니다.`);
  }

  deps.writeHistory(next);
}
