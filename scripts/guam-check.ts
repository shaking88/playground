// 작업 스케줄러가 부르는 진입점. 실제 의존성을 모아 runCheck 에 넘기기만 한다.
import { HISTORY_PATH } from "../app/guam-watch/lib/config";
import { readHistory, writeHistory } from "../app/guam-watch/lib/history";
import { sendMail } from "../app/guam-watch/lib/mail";
import { runCheck } from "../app/guam-watch/lib/run";
import { allSources } from "../app/guam-watch/lib/sources";

/** 같은 시각에 같은 패턴으로 움직이면 봇으로 잡힌다. 0~20분 무작위로 늦춘다 */
async function jitter(): Promise<void> {
  if (process.argv.includes("--now")) return;
  const ms = Math.floor(Math.random() * 20 * 60_000);
  console.log(`${Math.round(ms / 60_000)}분 뒤에 시작합니다.`);
  await new Promise((r) => setTimeout(r, ms));
}

async function main(): Promise<void> {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    console.error("GMAIL_USER / GMAIL_APP_PASSWORD 가 비어 있습니다 (.env.local 확인)");
    process.exit(1);
  }

  await jitter();

  await runCheck({
    sources: allSources(),
    now: () => new Date(),
    readHistory: () => readHistory(HISTORY_PATH),
    writeHistory: (h) => writeHistory(HISTORY_PATH, h),
    sendMail,
    log: (m) => console.log(m),
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
