import { chromium, type BrowserContext } from "playwright";
import { PROFILE_DIR } from "./config";

/**
 * 설치된 실제 Chrome 을 전용 프로필로 띄운다.
 * 프로필을 따로 두는 이유는 평소 쓰는 Chrome 이 켜져 있을 때 잠김 충돌이 나기 때문이다.
 * 브라우저 소스들은 이 창 하나를 돌려쓴다 — 셋을 동시에 띄우면 사람 같지 않다.
 */
export async function withBrowser<T>(
  fn: (ctx: BrowserContext) => Promise<T>,
): Promise<T> {
  const ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: "chrome",
    // headless: false 를 유지해야 한다 — 헤드리스 Chrome 이 봇 탐지에 훨씬 잘 걸린다.
    // 여기서 "고쳐서" headless: true 로 만들면 모든 브라우저 소스가 조용히 깨진다.
    headless: false,
    viewport: { width: 1440, height: 900 },
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
  });
  try {
    return await fn(ctx);
  } finally {
    await ctx.close();
  }
}

/** 사람이 화면을 보는 정도의 간격. 조작 사이에 끼운다 */
export async function humanPause(minMs = 1_200, maxMs = 3_500): Promise<void> {
  const ms = minMs + Math.random() * (maxMs - minMs);
  await new Promise((r) => setTimeout(r, ms));
}
