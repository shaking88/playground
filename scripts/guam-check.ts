// 작업 스케줄러가 부르는 진입점. 실제 의존성을 모아 runCheck 에 넘기기만 한다.
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { HISTORY_PATH } from "../app/guam-watch/lib/config";
import { readHistory, writeHistory } from "../app/guam-watch/lib/history";
import { sendMail } from "../app/guam-watch/lib/mail";
import { nowKst, runCheck } from "../app/guam-watch/lib/run";
import { allReferenceSources, allSources } from "../app/guam-watch/lib/sources";

/**
 * 작업 스케줄러로 돌 때는 콘솔 출력이 전부 버려진다(리다이렉트를 안 걸어뒀다).
 * 그래서 실행마다 무슨 일이 있었는지 남길 데가 history.json 뿐이었는데, 거기엔
 * "어느 소스가 몇 건 찾았는지"만 있고 "메일이 왜 실패했는지" 같은 에러 문구는
 * 없다. console.log/error 와 나란히 이 파일에도 같은 줄을 남겨, LastTaskResult
 * 가 0이 아닌데 history.json 만 봐서는 원인을 알 수 없는 상황을 없앤다.
 * 하루 한 번, 몇 줄씩만 쌓이므로(감시 종료일까지 다 합쳐도 수백 줄) 용량 걱정은
 * 안 해도 된다 — 언제든 지워도 된다.
 */
const LOG_PATH = "data/guam-check.log";

function log(msg: string): void {
  console.log(msg);
  appendLog(msg);
}

/** 에러 메시지를 콘솔(stderr)과 로그 파일에 같은 내용으로 남긴다 */
function logError(msg: string): void {
  console.error(msg);
  appendLog(msg);
}

/** 던져진 값을 사람이 읽을 수 있는 한 줄로 바꾼다 */
function describeError(e: unknown): string {
  return e instanceof Error ? (e.stack ?? e.message) : String(e);
}

/**
 * 로그 한 줄의 모양. history.json·메일이 전부 KST(+09:00) 인데 여기만
 * toISOString()(UTC, "...Z") 을 쓰면, 장애가 났을 때 로그와 history.json 을
 * 맞춰 보려고 사람이 9시간을 암산해야 한다 — run.ts 의 nowKst 를 그대로 재사용해
 * 포매터를 두 번 짜지 않는다(Task 18 Fix 5).
 */
export function formatLogLine(msg: string, now: Date): string {
  return `${nowKst(now)} ${msg}`;
}

function appendLog(msg: string): void {
  try {
    appendFileSync(LOG_PATH, `${formatLogLine(msg, new Date())}\n`, "utf8");
  } catch {
    // 로그 파일 쓰기가 실패해도(디스크 꽉 참 등) 조회 자체를 막으면 안 된다
  }
}

/** 같은 시각에 같은 패턴으로 움직이면 봇으로 잡힌다. 0~20분 무작위로 늦춘다 */
async function jitter(): Promise<void> {
  if (process.argv.includes("--now")) return;
  const ms = Math.floor(Math.random() * 20 * 60_000);
  log(`${Math.round(ms / 60_000)}분 뒤에 시작합니다.`);
  await new Promise((r) => setTimeout(r, ms));
}

async function main(): Promise<void> {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    logError("GMAIL_USER / GMAIL_APP_PASSWORD 가 비어 있습니다 (.env.local 확인)");
    process.exit(1);
  }

  await jitter();

  await runCheck({
    sources: allSources(),
    referenceSources: allReferenceSources(),
    now: () => new Date(),
    readHistory: () => readHistory(HISTORY_PATH),
    writeHistory: (h) => writeHistory(HISTORY_PATH, h),
    sendMail,
    log,
  });
}

// 이 파일이 스크립트로 직접 실행될 때만 main() 을 돌린다. 이 가드가 없으면
// 테스트 파일이 formatLogLine 하나를 쓰려고 import 만 해도 실제 조회·메일 발송이
// 시작돼 버린다(테스트 중 process.exit 까지 호출될 수 있다).
const isMain = import.meta.url === pathToFileURL(process.argv[1] ?? "").href;
if (isMain) {
  main().catch((e) => {
    logError(`실행이 처리되지 않은 에러로 끝났습니다: ${describeError(e)}`);
    process.exit(1);
  });
}
