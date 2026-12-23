# 괌 항공권 최저가 감시 (guam-watch) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 2027-02-23~28 인천–괌 왕복 직항 최저가를 다섯 사이트에서 하루 한 번 조회해, 역대 최저가가 갱신됐을 때만 메일로 알린다.

**Architecture:** 다섯 소스가 `fetchQuotes(query) → Quote[]` 하나만 내놓는 공통 인터페이스 뒤에 있다. 거르기·최저가 판정·기록·메일은 소스를 모르는 순수 모듈이고, `runCheck(deps)`가 이들을 엮는다. 의존성을 전부 주입받으므로 네트워크 없이 전체 흐름을 테스트한다.

**Tech Stack:** TypeScript, Next.js 16 (기존 레포), Playwright (실제 Chrome 조종), nodemailer (Gmail SMTP), tsx (스크립트 실행), vitest (테스트)

**Spec:** `docs/superpowers/specs/2026-12-23-guam-flight-watch-design.md`

## Global Constraints

- 조회 조건: 인천(ICN) → 괌(GUM) 2027-02-23, 괌 → 인천 2027-02-28, 성인 2 · 소아 1
- 직항만 — 양쪽 편 모두 `stops === 0`
- 시각 조건 — 양쪽 편 모두 **07:00 이후 출발 / 22:00 이전 도착**
- **모든 시각은 KST.** 괌(UTC+10) 시각은 소스 어댑터가 `Quote`에 담기 전에 1시간을 뺀다. 그 뒤로는 전부 KST라고 전제한다
- 가격은 3인 총액, 세금·수수료 포함, KRW 정수
- 감시 종료일 `2027-02-08` — 지나면 아무것도 안 하고 종료
- 수신 메일 `sh.kim@suprema.co.kr`
- 수집 소스는 **다섯**: 네이버 항공권(API) · 스카이스캐너 · 트립닷컴 · 구글 항공권 · 대한항공(브라우저)
- 조회는 **하루 한 번** (KST 09:30, 스크립트 안에서 0~20분 무작위 지연)
- 테스트는 `tests/guam-watch/`, 실제 네트워크 호출 금지
- 주석·커밋 메시지는 한국어 (레포 관례)
- 기존 테스트가 깨지지 않아야 한다: `npm test`

---

## File Structure

| 파일 | 책임 |
|---|---|
| `app/guam-watch/lib/types.ts` | 공통 타입. 다른 모든 파일이 여기만 참조 |
| `app/guam-watch/lib/config.ts` | 조회 조건·임계값·경로 상수 |
| `app/guam-watch/lib/time.ts` | 괌→KST 환산, ISO 문자열에서 분 뽑기 |
| `app/guam-watch/lib/filter.ts` | 직항·시간대 거르기, 최저가 고르기 (순수) |
| `app/guam-watch/lib/history.ts` | 기록 파일 읽기·쓰기·역대 최저가 비교 |
| `app/guam-watch/lib/mail.ts` | 메일 제목·본문 만들기, Gmail 발송 |
| `app/guam-watch/lib/run.ts` | 전체 흐름. 의존성 주입받음 |
| `app/guam-watch/lib/browser.ts` | Playwright Chrome 기동 (전용 프로필) |
| `app/guam-watch/lib/parse.ts` | 화면 문자열 → 숫자·날짜. 브라우저 소스 셋이 공유 |
| `app/guam-watch/lib/sources/naver.ts` | 네이버 내부 API |
| `app/guam-watch/lib/sources/skyscanner.ts` | 스카이스캐너 (브라우저) |
| `app/guam-watch/lib/sources/trip.ts` | 트립닷컴 (브라우저) |
| `app/guam-watch/lib/sources/google.ts` | 구글 항공권 (브라우저) |
| `app/guam-watch/lib/sources/koreanair.ts` | 대한항공 직판 (브라우저) |
| `app/guam-watch/lib/sources/index.ts` | 소스 목록 |
| `app/guam-watch/page.tsx` | 가격 추이 보기 |
| `scripts/guam-check.ts` | 실행 진입점. 실제 의존성을 모아 `runCheck` 호출 |
| `data/guam-history.json` | 기록 (스크립트가 만듦) |

스펙에 없던 `run.ts`를 추가했다. 흐름을 `scripts/`에 두면 네트워크 없이 테스트할 수 없어서, 의존성을 주입받는 함수로 떼어냈다. `scripts/guam-check.ts`는 실제 구현을 꽂아주기만 하는 얇은 층이 된다.

**작업 순서의 핵심:** Task 6에서 가짜 소스로 전체 흐름을 먼저 완성한다. 그래야 Task 7~10·12의 실제 소스를 하나씩 꽂아 넣을 때, 깨지면 그 소스 문제임이 분명해진다.

**대한항공(Task 12)이 뒤에 있는 이유:** 다섯 번째 소스를 넣으면 `SourceName` 유니온이 커지고, 그걸 `Record<SourceName, …>` 로 쓰는 곳(`mail.ts`·`filter.test.ts`)이 전부 컴파일 에러로 드러난다. 그래서 소스 넷이 자리를 잡은 뒤 한 번에 확장하는 게 안전하다 — 타입 검사기가 빠뜨린 곳을 잡아준다. 다만 `filter.ts` 의 `ALL_SOURCES` 배열은 컴파일 에러가 안 나고 조용히 빠지므로 Task 12 가 반드시 직접 챙겨야 한다.

---

### Task 1: 의존성 설치와 타입·조건 정의

**Files:**
- Modify: `package.json`
- Create: `app/guam-watch/lib/types.ts`
- Create: `app/guam-watch/lib/config.ts`
- Modify: `.gitignore`

**Interfaces:**
- Consumes: 없음 (첫 작업)
- Produces: `SourceName`, `SearchQuery`, `Leg`, `Quote`, `SourceResult`, `Source` 타입. `QUERY`, `EARLIEST_DEPART_MIN`, `LATEST_ARRIVE_MIN`, `WATCH_UNTIL`, `HISTORY_PATH`, `PROFILE_DIR`, `MAIL_TO` 상수

- [ ] **Step 1: 의존성 설치**

```bash
npm i nodemailer
npm i -D playwright @types/nodemailer tsx
```

Playwright 브라우저는 내려받지 않는다. 이미 설치된 Chrome(`C:\Program Files\Google\Chrome\Application\chrome.exe`)을 `channel: "chrome"`으로 쓴다.

- [ ] **Step 2: `.gitignore`에 제외 항목 추가**

파일 끝에 덧붙인다. `.env*`는 이미 있으므로 다시 넣지 않는다.

```
# guam-watch
/data/chrome-profile/
```

기록 파일 `data/guam-history.json`은 **제외하지 않는다.** 역대 최저가가 거기 있어서 지워지면 안 된다.

- [ ] **Step 3: 타입 정의**

`app/guam-watch/lib/types.ts`:

```ts
// 괌 항공권 최저가 감시 도메인 타입

/** 수집 소스 이름 */
export type SourceName = "naver" | "skyscanner" | "trip" | "google";

/** 조회 조건 — 모든 소스가 같은 값을 받는다 */
export interface SearchQuery {
  /** 출발 공항 IATA 코드 */
  from: string;
  /** 도착 공항 IATA 코드 */
  to: string;
  /** 가는 날 "YYYY-MM-DD" */
  departDate: string;
  /** 오는 날 "YYYY-MM-DD" */
  returnDate: string;
  adults: number;
  /** 소아 (만 2~11세) */
  children: number;
  nonstopOnly: boolean;
}

/** 편도 한 구간 */
export interface Leg {
  /** 표시용 항공사 이름 (예: "대한항공") */
  carrier: string;
  /** 출발 시각. KST 환산 후 ISO 8601 (예: "2027-02-23T09:50:00+09:00") */
  departAt: string;
  /** 도착 시각. KST 환산 후 ISO 8601 */
  arriveAt: string;
  /** 경유 횟수. 직항은 0 */
  stops: number;
}

/** 한 사이트가 내놓은 왕복 요금 한 건 */
export interface Quote {
  source: SourceName;
  /** 3인 총액 KRW, 세금·수수료 포함 */
  totalPrice: number;
  /** 가는 편 */
  outbound: Leg;
  /** 오는 편 */
  inbound: Leg;
  /** 메일에 넣을 링크 */
  deepLink?: string;
}

/** 소스 한 개의 조회 결과. 실패해도 나머지가 돌아야 하므로 예외 대신 값으로 담는다 */
export interface SourceResult {
  source: SourceName;
  quotes: Quote[];
  /** 실패했을 때만 채워진다 */
  error?: string;
}

/** 모든 소스가 구현하는 유일한 계약 */
export interface Source {
  name: SourceName;
  fetchQuotes(q: SearchQuery): Promise<Quote[]>;
}
```

- [ ] **Step 4: 조건 정의**

`app/guam-watch/lib/config.ts`:

```ts
import type { SearchQuery } from "./types";

/** 이번 여행의 고정 조회 조건 */
export const QUERY: SearchQuery = {
  from: "ICN",
  to: "GUM",
  departDate: "2027-02-23",
  returnDate: "2027-02-28",
  adults: 2,
  children: 1,
  nonstopOnly: true,
};

/** 양쪽 편 모두 이 시각 이후에 출발해야 한다 (KST, 자정부터의 분) */
export const EARLIEST_DEPART_MIN = 7 * 60; // 07:00

/** 양쪽 편 모두 이 시각 이전에 도착해야 한다 (KST, 자정부터의 분) */
export const LATEST_ARRIVE_MIN = 22 * 60; // 22:00

/** 이 날짜(포함)까지만 감시한다. 지나면 스크립트가 바로 끝난다 */
export const WATCH_UNTIL = "2027-02-08";

/** 기록 파일. 레포 루트 기준 상대 경로 */
export const HISTORY_PATH = "data/guam-history.json";

/** 자동 조회 전용 Chrome 프로필. 평소 쓰는 프로필과 섞이면 잠김 충돌이 난다 */
export const PROFILE_DIR = "data/chrome-profile";

/** 전부 실패가 이 횟수만큼 연속되면 "조회가 깨졌다" 경고를 한 번 보낸다 */
export const BROKEN_AFTER_FAILURES = 3;

/** 알림 받을 주소 */
export const MAIL_TO = process.env.MAIL_TO ?? "sh.kim@suprema.co.kr";
```

- [ ] **Step 5: 타입 검사**

Run: `npx tsc --noEmit`
Expected: 오류 없음

- [ ] **Step 6: 커밋**

```bash
git add package.json package-lock.json .gitignore app/guam-watch/lib/types.ts app/guam-watch/lib/config.ts
git commit -m "guam-watch: 도메인 타입과 조회 조건 정의"
```

---

### Task 2: 괌→KST 시각 환산

**Files:**
- Create: `app/guam-watch/lib/time.ts`
- Test: `tests/guam-watch/time.test.ts`

**Interfaces:**
- Consumes: 없음
- Produces: `kst(date: string, hhmm: string): string`, `gumToKst(date: string, hhmm: string): string`, `minuteOfDay(iso: string): number`

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/guam-watch/time.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { gumToKst, kst, minuteOfDay } from "../../app/guam-watch/lib/time";

describe("kst — 인천 쪽 시각은 그대로 KST", () => {
  it("사이트 표기를 ISO 로 바꾼다", () => {
    expect(kst("2027-02-23", "09:50")).toBe("2027-02-23T09:50:00+09:00");
  });

  it("자정을 한 자리 없이 채운다", () => {
    expect(kst("2027-02-23", "00:05")).toBe("2027-02-23T00:05:00+09:00");
  });
});

describe("gumToKst — 괌(UTC+10) 시각에서 1시간을 뺀다", () => {
  // 스카이스캐너 2026-12-23 확인분: ICN 09:50 → GUM 15:05
  it("괌 도착 15:05 은 KST 14:05", () => {
    expect(gumToKst("2027-02-23", "15:05")).toBe("2027-02-23T14:05:00+09:00");
  });

  // 같은 확인분: GUM 16:50 → ICN 20:40
  it("괌 출발 16:50 은 KST 15:50", () => {
    expect(gumToKst("2027-02-28", "16:50")).toBe("2027-02-28T15:50:00+09:00");
  });

  it("자정 직후는 전날로 넘어간다", () => {
    expect(gumToKst("2027-02-24", "00:30")).toBe("2027-02-23T23:30:00+09:00");
  });

  it("월초 자정은 전달 말일로 넘어간다", () => {
    expect(gumToKst("2027-03-01", "00:30")).toBe("2027-02-28T23:30:00+09:00");
  });
});

describe("minuteOfDay — 필터가 쓰는 자정부터의 분", () => {
  it("09:50 은 590분", () => {
    expect(minuteOfDay("2027-02-23T09:50:00+09:00")).toBe(590);
  });

  it("00:00 은 0분", () => {
    expect(minuteOfDay("2027-02-23T00:00:00+09:00")).toBe(0);
  });

  it("22:00 은 1320분", () => {
    expect(minuteOfDay("2027-02-23T22:00:00+09:00")).toBe(1320);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npx vitest run tests/guam-watch/time.test.ts`
Expected: FAIL — `Failed to resolve import ".../lib/time"`

- [ ] **Step 3: 구현**

`app/guam-watch/lib/time.ts`:

```ts
// 시각은 전부 KST 로 통일한다. 괌은 UTC+10 이고 서머타임이 없어서
// 한국(UTC+9)과 늘 정확히 1시간 차이다.

/** 괌의 UTC 오프셋 (시간) */
const GUM_OFFSET_H = 10;
/** 한국의 UTC 오프셋 (시간) */
const KST_OFFSET_H = 9;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** UTC 밀리초를 KST ISO 문자열로 찍는다. 머신 시간대에 영향받지 않게 UTC 게터만 쓴다 */
function formatKst(utcMs: number): string {
  const k = new Date(utcMs + KST_OFFSET_H * 3_600_000);
  return (
    `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}` +
    `T${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}:00+09:00`
  );
}

function toUtcMs(date: string, hhmm: string, offsetH: number): number {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  return Date.UTC(y, m - 1, d, hh - offsetH, mm);
}

/**
 * 인천 쪽 시각. 이미 KST 라 환산 없이 ISO 모양만 맞춘다.
 * @param date "YYYY-MM-DD"
 * @param hhmm "HH:MM" (사이트 표기 그대로)
 */
export function kst(date: string, hhmm: string): string {
  return formatKst(toUtcMs(date, hhmm, KST_OFFSET_H));
}

/**
 * 괌 쪽 시각을 KST 로 환산한다. 결과는 1시간 이르다.
 * 00:00~00:59 는 전날로 넘어간다.
 * @param date 괌 현지 기준 "YYYY-MM-DD"
 * @param hhmm 괌 현지 기준 "HH:MM" (사이트 표기 그대로)
 */
export function gumToKst(date: string, hhmm: string): string {
  return formatKst(toUtcMs(date, hhmm, GUM_OFFSET_H));
}

/** KST ISO 문자열에서 자정부터의 분을 뽑는다. 필터의 시각 비교용 */
export function minuteOfDay(iso: string): number {
  const hh = Number(iso.slice(11, 13));
  const mm = Number(iso.slice(14, 16));
  return hh * 60 + mm;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npx vitest run tests/guam-watch/time.test.ts`
Expected: PASS — 9건 전부

- [ ] **Step 5: 커밋**

```bash
git add app/guam-watch/lib/time.ts tests/guam-watch/time.test.ts
git commit -m "guam-watch: 괌 시각을 KST 로 환산하는 유틸"
```

---

### Task 3: 직항·시간대 거르기와 최저가 고르기

**Files:**
- Create: `app/guam-watch/lib/filter.ts`
- Test: `tests/guam-watch/filter.test.ts`

**Interfaces:**
- Consumes: Task 1의 `Quote`·`Leg`·`SourceName`, `EARLIEST_DEPART_MIN`·`LATEST_ARRIVE_MIN`. Task 2의 `minuteOfDay`
- Produces: `filterQuotes(quotes: Quote[]): Quote[]`, `cheapest(quotes: Quote[]): Quote | null`, `cheapestBySource(quotes: Quote[]): Record<SourceName, number | null>`

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/guam-watch/filter.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  cheapest,
  cheapestBySource,
  filterQuotes,
} from "../../app/guam-watch/lib/filter";
import type { Leg, Quote, SourceName } from "../../app/guam-watch/lib/types";

function leg(departAt: string, arriveAt: string, stops = 0): Leg {
  return { carrier: "대한항공", departAt, arriveAt, stops };
}

/** 조건을 만족하는 기준 편 — 스카이스캐너 2026-12-23 확인분(KST 환산) */
function baseQuote(over: Partial<Quote> = {}): Quote {
  return {
    source: "skyscanner",
    totalPrice: 2_338_900,
    outbound: leg("2027-02-23T09:50:00+09:00", "2027-02-23T14:05:00+09:00"),
    inbound: leg("2027-02-28T15:50:00+09:00", "2027-02-28T20:40:00+09:00"),
    ...over,
  };
}

describe("filterQuotes — 출발 시각 경계", () => {
  it("07:00 출발은 통과한다", () => {
    const q = baseQuote({
      outbound: leg("2027-02-23T07:00:00+09:00", "2027-02-23T11:15:00+09:00"),
    });
    expect(filterQuotes([q])).toHaveLength(1);
  });

  it("06:59 출발은 걸러진다", () => {
    const q = baseQuote({
      outbound: leg("2027-02-23T06:59:00+09:00", "2027-02-23T11:14:00+09:00"),
    });
    expect(filterQuotes([q])).toHaveLength(0);
  });
});

describe("filterQuotes — 도착 시각 경계", () => {
  it("22:00 도착은 통과한다", () => {
    const q = baseQuote({
      inbound: leg("2027-02-28T17:10:00+09:00", "2027-02-28T22:00:00+09:00"),
    });
    expect(filterQuotes([q])).toHaveLength(1);
  });

  it("22:01 도착은 걸러진다", () => {
    const q = baseQuote({
      inbound: leg("2027-02-28T17:11:00+09:00", "2027-02-28T22:01:00+09:00"),
    });
    expect(filterQuotes([q])).toHaveLength(0);
  });
});

describe("filterQuotes — 직항", () => {
  it("가는 편이 경유면 걸러진다", () => {
    const q = baseQuote({
      outbound: leg("2027-02-23T09:50:00+09:00", "2027-02-23T18:05:00+09:00", 1),
    });
    expect(filterQuotes([q])).toHaveLength(0);
  });

  it("오는 편이 경유면 걸러진다", () => {
    const q = baseQuote({
      inbound: leg("2027-02-28T10:50:00+09:00", "2027-02-28T20:40:00+09:00", 1),
    });
    expect(filterQuotes([q])).toHaveLength(0);
  });
});

describe("filterQuotes — 한쪽 편만 조건을 만족하면 탈락", () => {
  it("가는 편은 되는데 오는 편이 새벽 출발이면 걸러진다", () => {
    const q = baseQuote({
      inbound: leg("2027-02-28T02:00:00+09:00", "2027-02-28T06:50:00+09:00"),
    });
    expect(filterQuotes([q])).toHaveLength(0);
  });
});

describe("filterQuotes — 다음날 도착", () => {
  // 인천 21:00 출발편은 출발 조건(07:00 이후)을 통과하지만 괌에 다음날 새벽 도착한다.
  // 시각만 비교하면 01:30 이 "22:00 이전" 으로 읽혀 조건 밖 항공편이 통과해 버린다.
  it("다음날 도착이면 걸러진다", () => {
    const q = baseQuote({
      outbound: leg("2027-02-23T21:00:00+09:00", "2027-02-24T01:30:00+09:00"),
    });
    expect(filterQuotes([q])).toHaveLength(0);
  });

  it("오는 편이 다음날 도착이어도 걸러진다", () => {
    const q = baseQuote({
      inbound: leg("2027-02-28T20:00:00+09:00", "2027-03-01T00:50:00+09:00"),
    });
    expect(filterQuotes([q])).toHaveLength(0);
  });
});

describe("filterQuotes — 정렬", () => {
  it("총액 오름차순으로 내놓는다", () => {
    const cheap = baseQuote({ totalPrice: 2_100_000 });
    const mid = baseQuote({ totalPrice: 2_338_900 });
    const dear = baseQuote({ totalPrice: 2_500_000 });
    const out = filterQuotes([dear, cheap, mid]);
    expect(out.map((q) => q.totalPrice)).toEqual([2_100_000, 2_338_900, 2_500_000]);
  });

  it("빈 목록은 빈 목록", () => {
    expect(filterQuotes([])).toEqual([]);
  });
});

describe("cheapest", () => {
  it("정렬 안 된 목록에서도 최저가를 고른다", () => {
    const out = cheapest([
      baseQuote({ totalPrice: 2_500_000 }),
      baseQuote({ totalPrice: 2_100_000 }),
      baseQuote({ totalPrice: 2_338_900 }),
    ]);
    expect(out?.totalPrice).toBe(2_100_000);
  });

  it("빈 목록이면 null", () => {
    expect(cheapest([])).toBeNull();
  });
});

describe("cheapestBySource", () => {
  it("소스별 최저가를 뽑고, 없는 소스는 null 로 채운다", () => {
    const out = cheapestBySource([
      baseQuote({ source: "naver", totalPrice: 2_400_000 }),
      baseQuote({ source: "naver", totalPrice: 2_200_000 }),
      baseQuote({ source: "google", totalPrice: 2_350_000 }),
    ]);
    const expected: Record<SourceName, number | null> = {
      naver: 2_200_000,
      skyscanner: null,
      trip: null,
      google: 2_350_000,
    };
    expect(out).toEqual(expected);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npx vitest run tests/guam-watch/filter.test.ts`
Expected: FAIL — `Failed to resolve import ".../lib/filter"`

- [ ] **Step 3: 구현**

`app/guam-watch/lib/filter.ts`:

```ts
import { EARLIEST_DEPART_MIN, LATEST_ARRIVE_MIN } from "./config";
import { minuteOfDay } from "./time";
import type { Leg, Quote, SourceName } from "./types";

const ALL_SOURCES: SourceName[] = ["naver", "skyscanner", "trip", "google"];

/**
 * 거르는 규칙은 여기 한 곳에만 둔다. 소스 어댑터는 거르지 않는다.
 * 시각은 전부 KST 라고 전제한다 (괌 환산은 어댑터가 이미 했다).
 */
function legOk(leg: Leg): boolean {
  if (leg.stops !== 0) return false;
  if (minuteOfDay(leg.departAt) < EARLIEST_DEPART_MIN) return false;
  // 다음날 도착은 시각만으로 판정하면 안 된다 — 01:30 도착이 "22:00 이전" 으로
  // 읽혀 야간편이 통과해 버린다. 출발과 같은 날 도착해야 한다
  if (leg.arriveAt.slice(0, 10) !== leg.departAt.slice(0, 10)) return false;
  if (minuteOfDay(leg.arriveAt) > LATEST_ARRIVE_MIN) return false;
  return true;
}

/** 조건에 맞는 것만 남기고 총액 오름차순으로 정렬한다 */
export function filterQuotes(quotes: Quote[]): Quote[] {
  return quotes
    .filter((q) => legOk(q.outbound) && legOk(q.inbound))
    .sort((a, b) => a.totalPrice - b.totalPrice);
}

/** 정렬 여부와 무관하게 최저가 한 건. 없으면 null */
export function cheapest(quotes: Quote[]): Quote | null {
  return quotes.reduce<Quote | null>(
    (best, q) => (best === null || q.totalPrice < best.totalPrice ? q : best),
    null,
  );
}

/** 소스별 최저가. 결과가 없는 소스는 null — 메일의 비교 표가 이걸 쓴다 */
export function cheapestBySource(quotes: Quote[]): Record<SourceName, number | null> {
  const out = {} as Record<SourceName, number | null>;
  for (const name of ALL_SOURCES) {
    out[name] = cheapest(quotes.filter((q) => q.source === name))?.totalPrice ?? null;
  }
  return out;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npx vitest run tests/guam-watch/filter.test.ts`
Expected: PASS — 14건 전부

- [ ] **Step 5: 커밋**

```bash
git add app/guam-watch/lib/filter.ts tests/guam-watch/filter.test.ts
git commit -m "guam-watch: 직항·시간대 필터와 최저가 선택"
```

---

### Task 4: 역대 최저가 기록

**Files:**
- Create: `app/guam-watch/lib/history.ts`
- Test: `tests/guam-watch/history.test.ts`

**Interfaces:**
- Consumes: Task 1의 `Quote`·`SourceName`
- Produces: `RunRecord`·`History` 타입, `emptyHistory(): History`, `readHistory(path: string): History`, `writeHistory(path: string, h: History): void`, `isNewLowest(h: History, price: number): boolean`, `recordRun(h: History, run: RunRecord): History`

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/guam-watch/history.test.ts`:

```ts
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  emptyHistory,
  isNewLowest,
  readHistory,
  recordRun,
  writeHistory,
  type History,
  type RunRecord,
} from "../../app/guam-watch/lib/history";
import type { Quote } from "../../app/guam-watch/lib/types";

function quote(totalPrice: number): Quote {
  return {
    source: "naver",
    totalPrice,
    outbound: {
      carrier: "대한항공",
      departAt: "2027-02-23T09:50:00+09:00",
      arriveAt: "2027-02-23T14:05:00+09:00",
      stops: 0,
    },
    inbound: {
      carrier: "대한항공",
      departAt: "2027-02-28T15:50:00+09:00",
      arriveAt: "2027-02-28T20:40:00+09:00",
      stops: 0,
    },
  };
}

function run(
  at: string,
  best: Quote | null,
  failures: RunRecord["failures"] = [],
  attempted = 4,
): RunRecord {
  return {
    at,
    best,
    perSource: { naver: best?.totalPrice ?? null, skyscanner: null, trip: null, google: null },
    failures,
    attempted,
  };
}

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "guam-watch-"));
  path = join(dir, "history.json");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("readHistory", () => {
  it("파일이 없으면 빈 기록으로 시작한다", () => {
    expect(readHistory(path)).toEqual(emptyHistory());
  });

  it("JSON 이 깨져 있어도 빈 기록으로 시작한다", () => {
    writeFileSync(path, "{ 망가진", "utf8");
    expect(readHistory(path)).toEqual(emptyHistory());
  });

  it("쓴 것을 그대로 읽어온다", () => {
    const h = recordRun(emptyHistory(), run("2026-12-23T21:30:00+09:00", quote(2_338_900)));
    writeHistory(path, h);
    expect(readHistory(path)).toEqual(h);
  });

  it("없는 디렉터리에도 쓸 수 있다", () => {
    const deep = join(dir, "nested", "history.json");
    writeHistory(deep, emptyHistory());
    expect(readHistory(deep)).toEqual(emptyHistory());
  });
});

describe("isNewLowest", () => {
  it("기록이 없으면 무조건 갱신이다 — 첫 실행은 기준점을 알려야 한다", () => {
    expect(isNewLowest(emptyHistory(), 2_338_900)).toBe(true);
  });

  it("더 싸면 갱신이다", () => {
    const h = recordRun(emptyHistory(), run("2026-12-23T21:30:00+09:00", quote(2_338_900)));
    expect(isNewLowest(h, 2_300_000)).toBe(true);
  });

  it("같은 값은 갱신이 아니다", () => {
    const h = recordRun(emptyHistory(), run("2026-12-23T21:30:00+09:00", quote(2_338_900)));
    expect(isNewLowest(h, 2_338_900)).toBe(false);
  });

  it("더 비싸면 갱신이 아니다", () => {
    const h = recordRun(emptyHistory(), run("2026-12-23T21:30:00+09:00", quote(2_338_900)));
    expect(isNewLowest(h, 2_400_000)).toBe(false);
  });
});

describe("recordRun", () => {
  it("실행을 덧붙이고 더 싼 값이면 lowest 를 갱신한다", () => {
    let h: History = emptyHistory();
    h = recordRun(h, run("2026-12-23T09:30:00+09:00", quote(2_400_000)));
    h = recordRun(h, run("2026-12-23T21:30:00+09:00", quote(2_300_000)));
    expect(h.runs).toHaveLength(2);
    expect(h.lowest?.quote.totalPrice).toBe(2_300_000);
    expect(h.lowest?.at).toBe("2026-12-23T21:30:00+09:00");
  });

  it("비싼 값이 와도 lowest 는 그대로다", () => {
    let h: History = emptyHistory();
    h = recordRun(h, run("2026-12-23T09:30:00+09:00", quote(2_300_000)));
    h = recordRun(h, run("2026-12-23T21:30:00+09:00", quote(2_400_000)));
    expect(h.lowest?.quote.totalPrice).toBe(2_300_000);
  });

  it("원본을 건드리지 않는다", () => {
    const h = emptyHistory();
    recordRun(h, run("2026-12-23T09:30:00+09:00", quote(2_300_000)));
    expect(h.runs).toHaveLength(0);
  });

  it("전부 실패하면 연속 실패 횟수가 올라간다", () => {
    let h: History = emptyHistory();
    const allFailed = run("2026-12-23T09:30:00+09:00", null, [
      "naver",
      "skyscanner",
      "trip",
      "google",
    ]);
    h = recordRun(h, allFailed);
    h = recordRun(h, { ...allFailed, at: "2026-12-23T21:30:00+09:00" });
    expect(h.consecutiveTotalFailures).toBe(2);
  });

  it("한 번이라도 성공하면 연속 실패 횟수가 0 으로 돌아간다", () => {
    let h: History = emptyHistory();
    h = recordRun(h, run("2026-12-23T09:30:00+09:00", null, ["naver", "skyscanner", "trip", "google"]));
    h = recordRun(h, run("2026-12-23T21:30:00+09:00", quote(2_300_000)));
    expect(h.consecutiveTotalFailures).toBe(0);
  });

  it("조회는 됐는데 조건에 맞는 편이 0건이면 실패로 치지 않는다", () => {
    const h = recordRun(emptyHistory(), run("2026-12-23T09:30:00+09:00", null, []));
    expect(h.consecutiveTotalFailures).toBe(0);
    expect(h.lowest).toBeNull();
  });

  it("소스를 빼서 세 개만 돌려도 전부 실패를 제대로 센다", () => {
    // 깨진 소스를 빼는 건 운영 안내가 권하는 정상 복구 절차다. 실패 판정을
    // 4 로 고정하면 그 뒤로 연속 실패 카운트가 영영 안 올라간다
    const h = recordRun(
      emptyHistory(),
      run("2026-12-23T09:30:00+09:00", null, ["naver", "skyscanner", "trip"], 3),
    );
    expect(h.consecutiveTotalFailures).toBe(1);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npx vitest run tests/guam-watch/history.test.ts`
Expected: FAIL — `Failed to resolve import ".../lib/history"`

- [ ] **Step 3: 구현**

`app/guam-watch/lib/history.ts`:

```ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Quote, SourceName } from "./types";

/** 실행 한 회차의 기록 */
export interface RunRecord {
  /** 실행 시각 KST ISO */
  at: string;
  /** 조건을 만족한 것 중 최저가. 0건이면 null */
  best: Quote | null;
  /** 소스별 최저가. 결과가 없으면 null */
  perSource: Partial<Record<SourceName, number | null>>;
  /** 조회 자체가 실패한 소스들 */
  failures: SourceName[];
  /** 이번에 시도한 소스 수. "전부 실패" 판정이 이걸 기준으로 한다 */
  attempted: number;
}

export interface History {
  /** 모든 실행 기록. 가격 추이 페이지가 읽는다 */
  runs: RunRecord[];
  /** 역대 최저가. 비교는 이것만 보면 되므로 runs 가 길어져도 느려지지 않는다 */
  lowest: { at: string; quote: Quote } | null;
  /** 네 소스가 전부 실패한 횟수. 성공이 한 번이라도 섞이면 0 으로 되돌린다 */
  consecutiveTotalFailures: number;
  /** "조회가 깨졌다" 경고를 보낸 시각. 중복 발송을 막는다 */
  brokenNotifiedAt?: string;
}

export function emptyHistory(): History {
  return { runs: [], lowest: null, consecutiveTotalFailures: 0 };
}

/** 파일이 없거나 JSON 이 깨져 있으면 빈 기록으로 시작한다. 기록 때문에 조회가 멈추면 안 된다 */
export function readHistory(path: string): History {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<History>;
    return {
      runs: parsed.runs ?? [],
      lowest: parsed.lowest ?? null,
      consecutiveTotalFailures: parsed.consecutiveTotalFailures ?? 0,
      ...(parsed.brokenNotifiedAt ? { brokenNotifiedAt: parsed.brokenNotifiedAt } : {}),
    };
  } catch {
    return emptyHistory();
  }
}

export function writeHistory(path: string, h: History): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(h, null, 2)}\n`, "utf8");
}

/**
 * 이번 값이 역대 최저가보다 싼가.
 * 기록이 없으면 true — 첫 실행은 기준점을 알려야 하므로 무조건 보낸다.
 * 같은 값은 갱신이 아니다.
 */
export function isNewLowest(h: History, price: number): boolean {
  if (h.lowest === null) return true;
  return price < h.lowest.quote.totalPrice;
}

/** 실행 기록을 덧붙인 새 History 를 돌려준다. 원본은 건드리지 않는다 */
export function recordRun(h: History, run: RunRecord): History {
  // 시도한 소스 수를 기준으로 판정한다. 4 로 고정하면 깨진 소스를 빼고 돌릴 때
  // 전부 실패를 영영 못 센다
  const allFailed = run.attempted > 0 && run.failures.length === run.attempted;
  const lowest =
    run.best !== null && isNewLowest(h, run.best.totalPrice)
      ? { at: run.at, quote: run.best }
      : h.lowest;

  return {
    ...h,
    runs: [...h.runs, run],
    lowest,
    consecutiveTotalFailures: allFailed ? h.consecutiveTotalFailures + 1 : 0,
  };
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npx vitest run tests/guam-watch/history.test.ts`
Expected: PASS — 15건 전부

- [ ] **Step 5: 커밋**

```bash
git add app/guam-watch/lib/history.ts tests/guam-watch/history.test.ts
git commit -m "guam-watch: 역대 최저가 기록과 비교"
```

---

### Task 5: 메일 제목·본문

**Files:**
- Create: `app/guam-watch/lib/mail.ts`
- Test: `tests/guam-watch/mail.test.ts`

**Interfaces:**
- Consumes: Task 1의 `Quote`·`SourceName`, `MAIL_TO`
- Produces: `buildSubject(price: number, prev: number | null): string`, `buildBody(args: MailArgs): string`, `buildBrokenSubject(): string`, `buildBrokenBody(failures: SourceName[], since: string): string`, `sendMail(subject: string, body: string): Promise<void>`, `MailArgs` 타입

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/guam-watch/mail.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  buildBody,
  buildBrokenBody,
  buildBrokenSubject,
  buildSubject,
} from "../../app/guam-watch/lib/mail";
import type { Quote } from "../../app/guam-watch/lib/types";

const best: Quote = {
  source: "skyscanner",
  totalPrice: 2_338_900,
  outbound: {
    carrier: "대한항공",
    departAt: "2027-02-23T09:50:00+09:00",
    arriveAt: "2027-02-23T14:05:00+09:00",
    stops: 0,
  },
  inbound: {
    carrier: "대한항공",
    departAt: "2027-02-28T15:50:00+09:00",
    arriveAt: "2027-02-28T20:40:00+09:00",
    stops: 0,
  },
  deepLink: "https://www.skyscanner.co.kr/transport/flights/icn/gum/270223/270228/",
};

describe("buildSubject", () => {
  it("이전 최저가가 있으면 같이 적는다", () => {
    expect(buildSubject(2_338_900, 2_410_000)).toBe(
      "[괌 항공권] 최저가 갱신 ₩2,338,900 (이전 ₩2,410,000)",
    );
  });

  it("첫 실행은 기준점임을 밝힌다", () => {
    expect(buildSubject(2_338_900, null)).toBe("[괌 항공권] 감시 시작 ₩2,338,900");
  });
});

describe("buildBody", () => {
  it("총액과 차액을 적는다", () => {
    const body = buildBody({
      best,
      prev: 2_410_000,
      perSource: { naver: 2_350_000, skyscanner: 2_338_900, trip: null, google: 2_400_000 },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("₩2,338,900");
    expect(body).toContain("71,100원 내렸습니다");
  });

  it("양쪽 편 항공사와 시각을 적는다", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: null, skyscanner: 2_338_900, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("02-23(화) 09:50 ICN → 14:05 GUM");
    expect(body).toContain("02-28(일) 15:50 GUM → 20:40 ICN");
    expect(body).toContain("대한항공");
  });

  it("시각이 KST 기준임을 밝힌다 — 괌 표기와 1시간 달라서 혼동하기 쉽다", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: null, skyscanner: 2_338_900, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("한국 시간");
  });

  it("찾은 사이트와 링크를 적는다", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: null, skyscanner: 2_338_900, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("스카이스캐너");
    expect(body).toContain(best.deepLink);
  });

  it("결과가 없는 소스는 표에 '없음' 으로 적는다", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: 2_350_000, skyscanner: 2_338_900, trip: null, google: null },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("트립닷컴");
    expect(body).toContain("없음");
  });

  it("실패한 소스가 있으면 알린다", () => {
    const body = buildBody({
      best,
      prev: null,
      perSource: { naver: null, skyscanner: 2_338_900, trip: null, google: null },
      failures: ["trip", "google"],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).toContain("조회 실패");
    expect(body).toContain("트립닷컴");
    expect(body).toContain("구글 항공권");
  });

  it("실패가 없으면 실패 문구를 넣지 않는다", () => {
    const body = buildBody({
      best,
      prev: 2_410_000,
      perSource: { naver: 2_350_000, skyscanner: 2_338_900, trip: 2_500_000, google: 2_400_000 },
      failures: [],
      at: "2026-12-23T21:30:00+09:00",
    });
    expect(body).not.toContain("조회 실패");
  });
});

describe("buildBrokenSubject / buildBrokenBody", () => {
  it("깨졌다는 사실과 언제부터인지 알린다", () => {
    expect(buildBrokenSubject()).toBe("[괌 항공권] 조회가 깨졌습니다");
    const body = buildBrokenBody(["naver", "skyscanner", "trip", "google"], "2026-12-23T21:30:00+09:00");
    expect(body).toContain("네 사이트 모두");
    expect(body).toContain("2026-12-23");
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npx vitest run tests/guam-watch/mail.test.ts`
Expected: FAIL — `Failed to resolve import ".../lib/mail"`

- [ ] **Step 3: 구현**

`app/guam-watch/lib/mail.ts`:

```ts
import nodemailer from "nodemailer";
import { MAIL_TO, QUERY } from "./config";
import type { Quote, SourceName } from "./types";

/** 메일에 쓰는 소스 표시 이름 */
const SOURCE_LABEL: Record<SourceName, string> = {
  naver: "네이버 항공권",
  skyscanner: "스카이스캐너",
  trip: "트립닷컴",
  google: "구글 항공권",
};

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

function legLine(iso1: string, from: string, iso2: string, to: string, carrier: string): string {
  const [, time2] = iso2.split("T");
  return `  ${stamp(iso1)} ${from} → ${time2.slice(0, 5)} ${to}  ${carrier} 직항`;
}

export interface MailArgs {
  best: Quote;
  /** 직전 역대 최저가. 첫 실행이면 null */
  prev: number | null;
  perSource: Partial<Record<SourceName, number | null>>;
  failures: SourceName[];
  /** 실행 시각 KST ISO */
  at: string;
}

export function buildSubject(price: number, prev: number | null): string {
  if (prev === null) return `[괌 항공권] 감시 시작 ${won(price)}`;
  return `[괌 항공권] 최저가 갱신 ${won(price)} (이전 ${won(prev)})`;
}

export function buildBody(a: MailArgs): string {
  const lines: string[] = [];

  lines.push(`성인 2 · 소아 1, 왕복 직항 총액 ${won(a.best.totalPrice)}`);
  if (a.prev !== null) {
    lines.push(`이전 최저가보다 ${(a.prev - a.best.totalPrice).toLocaleString("ko-KR")}원 내렸습니다.`);
  } else {
    lines.push("감시를 시작합니다. 앞으로는 이 값보다 쌀 때만 메일이 옵니다.");
  }
  lines.push("");

  lines.push("일정 (모두 한국 시간 기준)");
  lines.push(
    legLine(a.best.outbound.departAt, QUERY.from, a.best.outbound.arriveAt, QUERY.to, a.best.outbound.carrier),
  );
  lines.push(
    legLine(a.best.inbound.departAt, QUERY.to, a.best.inbound.arriveAt, QUERY.from, a.best.inbound.carrier),
  );
  lines.push("");

  lines.push(`찾은 곳: ${SOURCE_LABEL[a.best.source]}`);
  if (a.best.deepLink) lines.push(a.best.deepLink);
  lines.push("");

  lines.push("사이트별 최저가");
  for (const name of Object.keys(SOURCE_LABEL) as SourceName[]) {
    const price = a.perSource[name];
    lines.push(`  ${SOURCE_LABEL[name]}: ${price == null ? "없음" : won(price)}`);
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
    `${since.slice(0, 10)} 부터 네 사이트 모두 연속으로 조회에 실패하고 있습니다.`,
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
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npx vitest run tests/guam-watch/mail.test.ts`
Expected: PASS — 10건 전부

- [ ] **Step 5: 커밋**

```bash
git add app/guam-watch/lib/mail.ts tests/guam-watch/mail.test.ts
git commit -m "guam-watch: 알림 메일 제목·본문과 Gmail 발송"
```

---

### Task 6: 전체 흐름 — 가짜 소스로 먼저 완성

실제 사이트를 건드리기 전에 흐름을 끝낸다. 이후 Task 7~10은 소스를 하나씩 꽂는 일만 남고, 깨지면 그 소스 문제임이 분명해진다.

**Files:**
- Create: `app/guam-watch/lib/run.ts`
- Create: `scripts/guam-check.ts`
- Create: `app/guam-watch/lib/sources/index.ts`
- Modify: `package.json` (스크립트 추가)
- Test: `tests/guam-watch/run.test.ts`

**Interfaces:**
- Consumes: Task 1~5 전부 — `Source`·`Quote`·`SourceName`, `QUERY`·`WATCH_UNTIL`·`HISTORY_PATH`·`BROKEN_AFTER_FAILURES`, `filterQuotes`·`cheapest`·`cheapestBySource`, `History`·`readHistory`·`writeHistory`·`recordRun`·`isNewLowest`, `buildSubject`·`buildBody`·`buildBrokenSubject`·`buildBrokenBody`·`sendMail`
- Produces: `RunDeps` 타입, `runCheck(deps: RunDeps): Promise<void>`, `collect(sources: Source[], q: SearchQuery): Promise<SourceResult[]>`

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/guam-watch/run.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { emptyHistory, recordRun, type History } from "../../app/guam-watch/lib/history";
import { runCheck, type RunDeps } from "../../app/guam-watch/lib/run";
import type { Quote, Source, SourceName } from "../../app/guam-watch/lib/types";

function quote(source: SourceName, totalPrice: number, ok = true): Quote {
  return {
    source,
    totalPrice,
    outbound: {
      carrier: "대한항공",
      // ok=false 면 06:30 출발 — 시각 조건에서 걸러진다
      departAt: ok ? "2027-02-23T09:50:00+09:00" : "2027-02-23T06:30:00+09:00",
      arriveAt: "2027-02-23T14:05:00+09:00",
      stops: 0,
    },
    inbound: {
      carrier: "대한항공",
      departAt: "2027-02-28T15:50:00+09:00",
      arriveAt: "2027-02-28T20:40:00+09:00",
      stops: 0,
    },
  };
}

function fakeSource(name: SourceName, quotes: Quote[]): Source {
  return { name, fetchQuotes: async () => quotes };
}

function brokenSource(name: SourceName): Source {
  return {
    name,
    fetchQuotes: async () => {
      throw new Error("캡차");
    },
  };
}

interface Sent {
  subject: string;
  body: string;
}

function deps(over: Partial<RunDeps> = {}): { d: RunDeps; sent: Sent[]; saved: History[]; logs: string[] } {
  const sent: Sent[] = [];
  const saved: History[] = [];
  const logs: string[] = [];
  const d: RunDeps = {
    sources: [fakeSource("naver", [quote("naver", 2_338_900)])],
    now: () => new Date("2026-12-23T21:30:00+09:00"),
    readHistory: () => emptyHistory(),
    writeHistory: (h) => void saved.push(h),
    sendMail: async (subject, body) => void sent.push({ subject, body }),
    log: (m) => void logs.push(m),
    ...over,
  };
  return { d, sent, saved, logs };
}

describe("runCheck — 감시 종료일", () => {
  it("종료일을 지나면 아무것도 하지 않는다", async () => {
    const { d, sent, saved } = deps({ now: () => new Date("2027-02-09T09:30:00+09:00") });
    await runCheck(d);
    expect(sent).toHaveLength(0);
    expect(saved).toHaveLength(0);
  });

  it("종료일 당일은 아직 돈다", async () => {
    const { d, sent } = deps({ now: () => new Date("2027-02-08T09:30:00+09:00") });
    await runCheck(d);
    expect(sent).toHaveLength(1);
  });
});

describe("runCheck — 메일 발송 조건", () => {
  it("첫 실행은 기준점이므로 보낸다", async () => {
    const { d, sent } = deps();
    await runCheck(d);
    expect(sent[0].subject).toContain("감시 시작");
  });

  it("역대 최저가보다 싸면 보낸다", async () => {
    const prior = recordRun(emptyHistory(), {
      at: "2026-12-22T21:30:00+09:00",
      best: quote("naver", 2_410_000),
      perSource: {},
      failures: [],
      attempted: 1,
    });
    const { d, sent } = deps({ readHistory: () => prior });
    await runCheck(d);
    expect(sent[0].subject).toContain("최저가 갱신");
  });

  it("더 싸지 않으면 보내지 않지만 기록은 남긴다", async () => {
    const prior = recordRun(emptyHistory(), {
      at: "2026-12-22T21:30:00+09:00",
      best: quote("naver", 2_100_000),
      perSource: {},
      failures: [],
      attempted: 1,
    });
    const { d, sent, saved } = deps({ readHistory: () => prior });
    await runCheck(d);
    expect(sent).toHaveLength(0);
    expect(saved[0].runs).toHaveLength(2);
  });

  it("조건에 맞는 편이 0건이면 보내지 않는다", async () => {
    const { d, sent, saved } = deps({
      sources: [fakeSource("naver", [quote("naver", 2_000_000, false)])],
    });
    await runCheck(d);
    expect(sent).toHaveLength(0);
    expect(saved[0].runs[0].best).toBeNull();
  });
});

describe("runCheck — 소스 실패", () => {
  it("한 소스가 터져도 나머지로 진행한다", async () => {
    const { d, sent, saved } = deps({
      sources: [brokenSource("trip"), fakeSource("naver", [quote("naver", 2_338_900)])],
    });
    await runCheck(d);
    expect(sent).toHaveLength(1);
    expect(saved[0].runs[0].failures).toEqual(["trip"]);
  });

  it("실패한 소스를 메일 본문에 적는다", async () => {
    const { d, sent } = deps({
      sources: [brokenSource("trip"), fakeSource("naver", [quote("naver", 2_338_900)])],
    });
    await runCheck(d);
    expect(sent[0].body).toContain("조회 실패");
  });

  it("전부 실패하면 메일을 보내지 않는다", async () => {
    const { d, sent, saved } = deps({
      sources: [brokenSource("naver"), brokenSource("skyscanner"), brokenSource("trip"), brokenSource("google")],
    });
    await runCheck(d);
    expect(sent).toHaveLength(0);
    expect(saved[0].consecutiveTotalFailures).toBe(1);
  });
});

describe("runCheck — 조회가 깨졌을 때", () => {
  const allBroken: Source[] = [
    brokenSource("naver"),
    brokenSource("skyscanner"),
    brokenSource("trip"),
    brokenSource("google"),
  ];

  function historyWithFailures(n: number): History {
    return { ...emptyHistory(), consecutiveTotalFailures: n };
  }

  it("전부 실패 3회째에 경고를 한 번 보낸다", async () => {
    const { d, sent, saved } = deps({ sources: allBroken, readHistory: () => historyWithFailures(2) });
    await runCheck(d);
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe("[괌 항공권] 조회가 깨졌습니다");
    expect(saved[0].brokenNotifiedAt).toBe("2026-12-23T21:30:00+09:00");
  });

  it("이미 경고를 보냈으면 또 보내지 않는다", async () => {
    const { d, sent } = deps({
      sources: allBroken,
      readHistory: () => ({ ...historyWithFailures(5), brokenNotifiedAt: "2026-12-22T21:30:00+09:00" }),
    });
    await runCheck(d);
    expect(sent).toHaveLength(0);
  });

  it("복구되면 경고 기록이 지워져 다음에 또 알릴 수 있다", async () => {
    const { d, saved } = deps({
      readHistory: () => ({ ...historyWithFailures(5), brokenNotifiedAt: "2026-12-22T21:30:00+09:00" }),
    });
    await runCheck(d);
    expect(saved[0].brokenNotifiedAt).toBeUndefined();
    expect(saved[0].consecutiveTotalFailures).toBe(0);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npx vitest run tests/guam-watch/run.test.ts`
Expected: FAIL — `Failed to resolve import ".../lib/run"`

- [ ] **Step 3: 흐름 구현**

`app/guam-watch/lib/run.ts`:

```ts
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
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npx vitest run tests/guam-watch/run.test.ts`
Expected: PASS — 12건 전부

- [ ] **Step 5: 소스 목록 자리 만들기**

`app/guam-watch/lib/sources/index.ts`. Task 7~10에서 여기에 하나씩 채운다.

```ts
import type { Source } from "../types";

/**
 * 조회할 소스 목록. 순서를 매번 섞어서 같은 패턴으로 움직이지 않게 한다.
 * Task 7~10 에서 실제 소스를 채운다.
 */
export function allSources(): Source[] {
  const sources: Source[] = [];
  return shuffle(sources);
}

function shuffle<T>(xs: T[]): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
```

- [ ] **Step 6: 실행 진입점 작성**

`scripts/guam-check.ts`:

```ts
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
```

- [ ] **Step 7: npm 스크립트 추가**

`package.json`의 `scripts`에 두 줄을 넣는다.

```json
"guam:check": "tsx --env-file=.env.local scripts/guam-check.ts",
"guam:now": "tsx --env-file=.env.local scripts/guam-check.ts --now"
```

`--env-file`은 Node 20.6+ 기능이고 이 환경은 v22.18이라 그대로 된다. `guam:now`는 랜덤 대기를 건너뛰어 손으로 확인할 때 쓴다.

- [ ] **Step 8: `.env.local` 만들기 (사람이 하는 단계)**

레포 루트에 만든다. `.gitignore`의 `.env*`에 걸려 커밋되지 않는다.

```
GMAIL_USER=보내는계정@gmail.com
GMAIL_APP_PASSWORD=앱비밀번호16자리
MAIL_TO=sh.kim@suprema.co.kr
```

앱 비밀번호는 2단계 인증을 켠 Gmail 계정의 [Google 계정 → 보안 → 앱 비밀번호]에서 발급한다. 평소 로그인 비밀번호로는 안 된다.

- [ ] **Step 9: 소스 없이 한 번 돌려 배선 확인**

Run: `npm run guam:now`
Expected: `조건 충족 0건` 로그가 찍히고 메일 없이 끝난다. `data/guam-history.json`이 생기고 `runs`에 한 건이 들어 있다. 아직 소스가 없으므로 `failures`는 빈 배열이다 (전부 실패가 아니라 소스가 0개인 상태).

- [ ] **Step 10: 전체 테스트와 타입 검사**

Run: `npm test && npx tsc --noEmit`
Expected: 기존 테스트 포함 전부 PASS, 타입 오류 없음

- [ ] **Step 11: 커밋**

```bash
git add app/guam-watch/lib/run.ts app/guam-watch/lib/sources/index.ts scripts/guam-check.ts package.json tests/guam-watch/run.test.ts data/guam-history.json
git commit -m "guam-watch: 조회·판정·발송 전체 흐름과 실행 진입점"
```

---

### Task 7: 네이버 항공권 소스

**Files:**
- Create: `app/guam-watch/lib/sources/naver.ts`
- Create: `tests/guam-watch/fixtures/naver.json` (캡처본)
- Modify: `app/guam-watch/lib/sources/index.ts`
- Test: `tests/guam-watch/sources-naver.test.ts`

**Interfaces:**
- Consumes: Task 1의 `Source`·`Quote`·`SearchQuery`. Task 2의 `kst`·`gumToKst`
- Produces: `naverSource: Source`, `parseNaver(raw: unknown, q: SearchQuery): Quote[]`

- [ ] **Step 1: 실제 요청·응답 캡처 (사람과 함께 하는 단계)**

파싱 코드는 실제 응답을 봐야 쓸 수 있다. 추측해서 쓰면 안 된다.

브라우저 도구로 네이버 항공권을 열고 조회를 걸어, 요금 목록을 싣는 요청을 잡는다.

```
1. tabs_create_mcp 로 새 탭에서 https://flight.naver.com/ 을 연다
2. 왕복 / 인천–괌 / 2027-02-23 · 2027-02-28 / 성인2 소아1 / 직항 으로 조회한다
3. read_network_requests 로 요금 목록이 담긴 요청을 찾는다
   (pattern 으로 "graphql" 또는 "flight" 를 걸어 좁힌다)
4. 그 요청의 주소 · 메서드 · 헤더 · 본문 · 응답을 기록한다
```

얻어야 할 것:
- 요청 주소와 메서드
- 꼭 필요한 헤더 (`referer`, `user-agent` 등)
- 요청 본문에서 날짜·인원·직항이 들어가는 자리
- 응답에서 **총액**, **항공사 이름**, **출발·도착 시각**, **경유 횟수**가 있는 경로
- 결과를 바로 주는지, 키를 받아 다시 물어보는 방식(폴링)인지

응답 전문을 `tests/guam-watch/fixtures/naver.json`에 저장한다. 이게 테스트의 기준이 된다.

- [ ] **Step 2: 실패하는 테스트 작성**

캡처본을 읽어 `Quote[]`로 바꾸는 것만 검증한다. 네트워크는 타지 않는다.
아래의 `expect` 값은 Step 1에서 저장한 캡처본의 첫 항목에 맞춰 채운다 — 캡처본과 다른 값을 쓰면 테스트가 거짓말을 한다.

`tests/guam-watch/sources-naver.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { QUERY } from "../../app/guam-watch/lib/config";
import { parseNaver } from "../../app/guam-watch/lib/sources/naver";

const raw: unknown = JSON.parse(
  readFileSync(join(__dirname, "fixtures/naver.json"), "utf8"),
);

describe("parseNaver", () => {
  const quotes = parseNaver(raw, QUERY);

  it("캡처본에서 요금을 하나 이상 읽어낸다", () => {
    expect(quotes.length).toBeGreaterThan(0);
  });

  it("source 를 naver 로 찍는다", () => {
    expect(quotes.every((q) => q.source === "naver")).toBe(true);
  });

  it("총액이 양수 정수다", () => {
    for (const q of quotes) {
      expect(Number.isInteger(q.totalPrice)).toBe(true);
      expect(q.totalPrice).toBeGreaterThan(0);
    }
  });

  it("가는 편은 조회한 날짜에 인천에서 떠난다", () => {
    for (const q of quotes) {
      expect(q.outbound.departAt.slice(0, 10)).toBe(QUERY.departDate);
    }
  });

  it("시각이 KST ISO 모양이다", () => {
    for (const q of quotes) {
      for (const iso of [
        q.outbound.departAt,
        q.outbound.arriveAt,
        q.inbound.departAt,
        q.inbound.arriveAt,
      ]) {
        expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+09:00$/);
      }
    }
  });

  it("괌 쪽 시각이 KST 로 환산돼 있다 — 비행시간이 말이 되는지로 검증한다", () => {
    // ICN→GUM 직항은 4시간 안팎. 환산을 빼먹으면 5시간 넘게 나온다
    for (const q of quotes.filter((x) => x.outbound.stops === 0)) {
      const hours =
        (Date.parse(q.outbound.arriveAt) - Date.parse(q.outbound.departAt)) / 3_600_000;
      expect(hours).toBeGreaterThan(3.5);
      expect(hours).toBeLessThan(5);
    }
  });

  it("항공사 이름이 비어 있지 않다", () => {
    expect(quotes.every((q) => q.outbound.carrier.length > 0)).toBe(true);
  });
});
```

- [ ] **Step 3: 테스트 실패 확인**

Run: `npx vitest run tests/guam-watch/sources-naver.test.ts`
Expected: FAIL — `Failed to resolve import ".../sources/naver"`

- [ ] **Step 4: 파싱과 조회 구현**

`app/guam-watch/lib/sources/naver.ts`. 아래 뼈대의 `// 캡처본 기준` 부분을 Step 1에서 확인한 실제 경로로 채운다.

```ts
import { gumToKst, kst } from "../time";
import type { Quote, SearchQuery, Source } from "../types";

/**
 * 네이버 항공권 내부 API 를 그대로 부른다 (레포의 snowpeak-reservation 과 같은 방식).
 * 응답 모양은 tests/guam-watch/fixtures/naver.json 에 박제해 뒀다 — 네이버가 바꾸면
 * 그 캡처본을 다시 뜨고 여기를 고친다.
 */
const ENDPOINT = ""; // 캡처본 기준: Step 1 에서 확인한 주소

/** 네이버가 돌려주는 항공사 코드 → 표시 이름. 캡처본에 이름이 함께 오면 그걸 쓴다 */
const CARRIER_NAME: Record<string, string> = {
  KE: "대한항공",
  OZ: "아시아나항공",
  LJ: "진에어",
  "7C": "제주항공",
  TW: "티웨이항공",
  BX: "에어부산",
  UA: "유나이티드항공",
};

function carrierName(code: string): string {
  return CARRIER_NAME[code] ?? code;
}

/**
 * 응답을 Quote[] 로 바꾼다. 거르지 않는다 — 직항·시각 판정은 filter.ts 가 한다.
 * 괌 쪽 시각만 여기서 KST 로 환산한다. 어느 공항 시각인지 아는 건 여기뿐이다.
 */
export function parseNaver(raw: unknown, q: SearchQuery): Quote[] {
  // 캡처본 기준: 요금 배열이 있는 경로까지 내려간다
  const items: unknown[] = [];

  return items.map((item) => {
    // 캡처본 기준: 아래 일곱 값을 item 에서 꺼낸다
    const totalPrice = 0;
    const outCarrier = "";
    const outDepart = ""; // "HH:MM", 인천 현지 = KST
    const outArrive = ""; // "HH:MM", 괌 현지 → 환산 필요
    const outArriveDate = q.departDate; // 괌 도착이 날짜를 넘기면 그 날짜
    const outStops = 0;
    const inCarrier = "";
    const inDepart = ""; // "HH:MM", 괌 현지 → 환산 필요
    const inArrive = ""; // "HH:MM", 인천 현지 = KST
    const inArriveDate = q.returnDate;
    const inStops = 0;

    return {
      source: "naver",
      totalPrice,
      outbound: {
        carrier: carrierName(outCarrier),
        departAt: kst(q.departDate, outDepart),
        arriveAt: gumToKst(outArriveDate, outArrive),
        stops: outStops,
      },
      inbound: {
        carrier: carrierName(inCarrier),
        departAt: gumToKst(q.returnDate, inDepart),
        arriveAt: kst(inArriveDate, inArrive),
        stops: inStops,
      },
      deepLink: "https://flight.naver.com/flights/international/ICN-GUM-20270223/GUM-ICN-20270228?adult=2&child=1",
    } satisfies Quote;
  });
}

export const naverSource: Source = {
  name: "naver",
  async fetchQuotes(q) {
    // 캡처본 기준: 메서드·헤더·본문을 Step 1 에서 확인한 대로 채운다
    const res = await fetch(ENDPOINT, {
      headers: { referer: "https://flight.naver.com/" },
    });
    if (!res.ok) throw new Error(`네이버 조회 실패: HTTP ${res.status}`);
    return parseNaver(await res.json(), q);
  },
};
```

- [ ] **Step 5: 테스트 통과 확인**

Run: `npx vitest run tests/guam-watch/sources-naver.test.ts`
Expected: PASS — 7건 전부

- [ ] **Step 6: 소스 목록에 등록**

`app/guam-watch/lib/sources/index.ts`를 고친다.

```ts
import type { Source } from "../types";
import { naverSource } from "./naver";

export function allSources(): Source[] {
  const sources: Source[] = [naverSource];
  return shuffle(sources);
}
```

`shuffle`은 그대로 둔다.

- [ ] **Step 7: 실제로 한 번 돌려 확인**

Run: `npm run guam:now`
Expected: `naver: N건` 로그가 찍히고, 조건 충족 건수가 나온다. 첫 실행이므로 "감시 시작" 메일이 한 통 온다. 메일의 일정이 스카이스캐너에서 본 값(ICN 09:50 → GUM 14:05 KST)과 맞는지 눈으로 확인한다.

`naver: 실패` 가 나오면 Step 1의 캡처를 다시 떠서 헤더·본문을 맞춘다.

- [ ] **Step 8: 커밋**

```bash
git add app/guam-watch/lib/sources/naver.ts app/guam-watch/lib/sources/index.ts tests/guam-watch/fixtures/naver.json tests/guam-watch/sources-naver.test.ts data/guam-history.json
git commit -m "guam-watch: 네이버 항공권 소스"
```

---

### Task 8: 브라우저 기동, 파싱 헬퍼, 스카이스캐너 소스

**Files:**
- Create: `app/guam-watch/lib/browser.ts`
- Create: `app/guam-watch/lib/parse.ts`
- Create: `app/guam-watch/lib/sources/skyscanner.ts`
- Create: `tests/guam-watch/fixtures/skyscanner.json`
- Modify: `app/guam-watch/lib/sources/index.ts`
- Test: `tests/guam-watch/parse.test.ts`, `tests/guam-watch/sources-skyscanner.test.ts`

**Interfaces:**
- Consumes: Task 1의 `Source`·`Quote`·`SearchQuery`, `PROFILE_DIR`. Task 2의 `kst`·`gumToKst`
- Produces: `withBrowser<T>(fn: (ctx: BrowserContext) => Promise<T>): Promise<T>`, `humanPause(): Promise<void>` (`lib/browser.ts`); `parsePrice(text: string): number`, `parseStops(text: string): number`, `nextDay(date: string): string` (`lib/parse.ts`); `skyscannerSource: Source`, `parseSkyscanner(rows: RawRow[], q: SearchQuery): Quote[]`, `RawRow` 타입

`lib/parse.ts`를 여기서 만든다. 세 브라우저 소스가 같은 문자열 파싱을 쓰고, 세 번째 소비자(Task 10)가 오는 게 확정이라 처음부터 한곳에 둔다.

- [ ] **Step 1: 전용 프로필 준비 (사람이 하는 단계)**

평소 쓰는 Chrome 프로필을 그대로 쓰면 Chrome이 켜져 있을 때 프로필이 잠겨 충돌한다. 전용 폴더를 따로 쓰고, 처음 한 번만 손으로 쿠키를 쌓아둔다.

```bash
mkdir -p data/chrome-profile
"/c/Program Files/Google/Chrome/Application/chrome.exe" \
  --user-data-dir="C:\Users\sh.kim\playground\data\chrome-profile" \
  https://www.skyscanner.co.kr/
```

열린 창에서 네 사이트를 한 바퀴 돈다 — 스카이스캐너, 트립닷컴, 구글 항공권, 네이버 항공권. 각 사이트에서 쿠키·지역·통화 안내를 닫고 조회를 한 번씩 해본다. 끝나면 창을 닫는다. 이 작업의 품질이 이후 무인 조회의 통과율을 가른다.

- [ ] **Step 2: 브라우저 기동 모듈 작성**

`app/guam-watch/lib/browser.ts`:

```ts
import { chromium, type BrowserContext } from "playwright";
import { PROFILE_DIR } from "./config";

/**
 * 설치된 실제 Chrome 을 전용 프로필로 띄운다.
 * 프로필을 따로 두는 이유는 평소 쓰는 Chrome 이 켜져 있을 때 잠김 충돌이 나기 때문이다.
 * 브라우저 소스들은 이 창 하나를 돌려쓴다 — 셋을 동시에 띄우면 사람 같지 않다.
 */
export async function withBrowser<T>(fn: (ctx: BrowserContext) => Promise<T>): Promise<T> {
  const ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: "chrome",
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
```

`headless: false`인 이유는 헤드리스가 봇 탐지에 훨씬 잘 걸리기 때문이다. 작업 스케줄러로 돌릴 때는 창이 잠깐 떴다 사라진다.
- [ ] **Step 3: 공통 파싱 헬퍼와 테스트 작성**

세 소스(스카이스캐너·트립닷컴·구글)가 모두 쓸 문자열 파싱을 먼저 한곳에 둔다.
Task 9·10 은 여기서 가져다 쓴다.

`app/guam-watch/lib/parse.ts`:

```ts
// 사이트 화면에서 읽은 문자열을 숫자·날짜로 바꾸는 헬퍼.
// 세 브라우저 소스가 같은 형식을 쓰므로 여기 한곳에 둔다.

/** "₩779,634" → 779634 */
export function parsePrice(text: string): number {
  return Number(text.replace(/[^0-9]/g, ""));
}

/** "직항" → 0, "경유 1회" → 1. 알 수 없으면 경유로 친다 */
export function parseStops(text: string): number {
  if (text.includes("직항")) return 0;
  const n = text.match(/(\d+)/);
  return n ? Number(n[1]) : 1;
}

/** "2027-02-23" 에 하루를 더한다. 다음날 도착 표기를 날짜로 바꿀 때 쓴다 */
export function nextDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + 1));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`;
}
```

`tests/guam-watch/parse.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { nextDay, parsePrice, parseStops } from "../../app/guam-watch/lib/parse";

describe("parsePrice", () => {
  it("원화 기호와 쉼표를 걷어낸다", () => {
    expect(parsePrice("₩779,634")).toBe(779_634);
  });

  it("뒤에 붙은 말도 무시한다", () => {
    expect(parsePrice("₩2,338,900 총 금액")).toBe(2_338_900);
  });
});

describe("parseStops", () => {
  it("직항은 0", () => {
    expect(parseStops("직항")).toBe(0);
  });

  it("경유 1회는 1", () => {
    expect(parseStops("경유 1회")).toBe(1);
  });

  it("경유 2회는 2", () => {
    expect(parseStops("경유 2회")).toBe(2);
  });

  it("알 수 없으면 경유로 친다 — 직항이 아닌 걸 직항으로 보는 쪽이 더 위험하다", () => {
    expect(parseStops("")).toBe(1);
  });
});

describe("nextDay", () => {
  it("하루를 더한다", () => {
    expect(nextDay("2027-02-23")).toBe("2027-02-24");
  });

  it("달을 넘긴다", () => {
    expect(nextDay("2027-02-28")).toBe("2027-03-01");
  });

  it("해를 넘긴다", () => {
    expect(nextDay("2027-12-31")).toBe("2028-01-01");
  });
});
```

Run: `npx vitest run tests/guam-watch/parse.test.ts`
Expected: PASS — 9건 전부


- [ ] **Step 4: 화면 구조 캡처 (사람과 함께 하는 단계)**

브라우저 도구로 스카이스캐너 결과 화면을 열어, 요금 한 건에서 아래 값을 어떤 선택자로 읽는지 확인한다.

```
1. tabs_create_mcp 로 아래 주소를 연다
   https://www.skyscanner.co.kr/transport/flights/icn/gum/270223/270228/?adults=2&children=1&preferdirects=true
2. 결과가 뜰 때까지 기다린다 (스카이스캐너는 결과를 점진적으로 채운다)
3. read_page 로 결과 카드 하나의 구조를 본다
4. javascript_tool 로 선택자를 시험한다 — 카드 목록, 총액, 항공사, 출발·도착 시각, 직항 표시
```

얻어야 할 것: 결과 카드의 선택자와, 그 안에서 총액·항공사·시각·직항 여부를 읽는 선택자.

확인한 값으로 카드 5건 정도를 JSON 배열로 떠서 `tests/guam-watch/fixtures/skyscanner.json`에 저장한다. 모양은 `RawRow[]`다 — 화면에서 **읽은 문자열 그대로**이고, 환산도 정규화도 안 한 상태다.

```json
[
  {
    "priceText": "₩779,634",
    "outCarrier": "대한항공",
    "outDepart": "09:50",
    "outArrive": "15:05",
    "outArriveNextDay": false,
    "outStopsText": "직항",
    "inCarrier": "대한항공",
    "inDepart": "16:50",
    "inArrive": "20:40",
    "inArriveNextDay": false,
    "inStopsText": "직항"
  }
]
```

- [ ] **Step 5: 실패하는 테스트 작성**

`tests/guam-watch/sources-skyscanner.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { QUERY } from "../../app/guam-watch/lib/config";
import {
  parseSkyscanner,
  type RawRow,
} from "../../app/guam-watch/lib/sources/skyscanner";

const rows = JSON.parse(
  readFileSync(join(__dirname, "fixtures/skyscanner.json"), "utf8"),
) as RawRow[];

describe("parseSkyscanner — 캡처본", () => {
  const quotes = parseSkyscanner(rows, QUERY);

  it("캡처한 건수만큼 내놓는다", () => {
    expect(quotes).toHaveLength(rows.length);
  });

  it("source 를 skyscanner 로 찍는다", () => {
    expect(quotes.every((q) => q.source === "skyscanner")).toBe(true);
  });

  it("승객 단가가 아니라 3인 총액을 담는다", () => {
    // 스카이스캐너는 1인당 금액을 크게 보여준다. 총액은 ×3 이다
    expect(quotes[0].totalPrice).toBe(2_338_902);
  });

  it("괌 쪽 시각을 KST 로 환산한다", () => {
    // 캡처본 첫 건: GUM 도착 표기 15:05 → KST 14:05
    expect(quotes[0].outbound.arriveAt).toBe("2027-02-23T14:05:00+09:00");
    // GUM 출발 표기 16:50 → KST 15:50
    expect(quotes[0].inbound.departAt).toBe("2027-02-28T15:50:00+09:00");
  });

  it("인천 쪽 시각은 그대로 둔다", () => {
    expect(quotes[0].outbound.departAt).toBe("2027-02-23T09:50:00+09:00");
    expect(quotes[0].inbound.arriveAt).toBe("2027-02-28T20:40:00+09:00");
  });

  it("직항을 stops 0 으로 읽는다", () => {
    expect(quotes[0].outbound.stops).toBe(0);
    expect(quotes[0].inbound.stops).toBe(0);
  });
});

describe("parseSkyscanner — 단위 변환", () => {
  function row(over: Partial<RawRow> = {}): RawRow {
    return {
      priceText: "₩779,634",
      outCarrier: "대한항공",
      outDepart: "09:50",
      outArrive: "15:05",
      outArriveNextDay: false,
      outStopsText: "직항",
      inCarrier: "대한항공",
      inDepart: "16:50",
      inArrive: "20:40",
      inArriveNextDay: false,
      inStopsText: "직항",
      ...over,
    };
  }

  it("가격 문자열에서 숫자만 뽑는다", () => {
    expect(parseSkyscanner([row({ priceText: "₩1,000,000" })], QUERY)[0].totalPrice).toBe(3_000_000);
  });

  it("경유 1회를 stops 1 로 읽는다", () => {
    expect(parseSkyscanner([row({ outStopsText: "경유 1회" })], QUERY)[0].outbound.stops).toBe(1);
  });

  it("다음날 도착이면 날짜를 하루 넘긴다", () => {
    const q = parseSkyscanner([row({ outArrive: "00:30", outArriveNextDay: true })], QUERY)[0];
    // 괌 2/24 00:30 → KST 2/23 23:30
    expect(q.outbound.arriveAt).toBe("2027-02-23T23:30:00+09:00");
  });
});
```

- [ ] **Step 6: 테스트 실패 확인**

Run: `npx vitest run tests/guam-watch/sources-skyscanner.test.ts`
Expected: FAIL — `Failed to resolve import ".../sources/skyscanner"`

- [ ] **Step 7: 구현**

`app/guam-watch/lib/sources/skyscanner.ts`. `SELECTORS`의 빈 값은 Step 3에서 확인한 실제 선택자로 채운다.

```ts
import { humanPause, withBrowser } from "../browser";
import { nextDay, parsePrice, parseStops } from "../parse";
import { gumToKst, kst } from "../time";
import type { Quote, SearchQuery, Source } from "../types";

/** 화면에서 읽은 날것 그대로. 환산도 정규화도 안 한 상태다 */
export interface RawRow {
  /** "₩779,634" — 스카이스캐너는 1인당 금액을 보여준다 */
  priceText: string;
  outCarrier: string;
  /** "09:50" 인천 현지 = KST */
  outDepart: string;
  /** "15:05" 괌 현지 — 환산 필요 */
  outArrive: string;
  /** 도착이 다음날이면 true */
  outArriveNextDay: boolean;
  /** "직항" 또는 "경유 1회" */
  outStopsText: string;
  inCarrier: string;
  /** "16:50" 괌 현지 — 환산 필요 */
  inDepart: string;
  /** "20:40" 인천 현지 = KST */
  inArrive: string;
  inArriveNextDay: boolean;
  inStopsText: string;
}

/** Step 3 에서 확인한 선택자. 스카이스캐너가 개편되면 여기만 고친다 */
const SELECTORS = {
  card: "", // 결과 카드 하나
  price: "",
  outCarrier: "",
  outDepart: "",
  outArrive: "",
  outStops: "",
  inCarrier: "",
  inDepart: "",
  inArrive: "",
  inStops: "",
};

function searchUrl(q: SearchQuery): string {
  const d = (s: string) => s.slice(2).replace(/-/g, ""); // "2027-02-23" → "270223"
  return (
    `https://www.skyscanner.co.kr/transport/flights/` +
    `${q.from.toLowerCase()}/${q.to.toLowerCase()}/${d(q.departDate)}/${d(q.returnDate)}/` +
    `?adults=${q.adults}&children=${q.children}&preferdirects=${q.nonstopOnly}`
  );
}

/**
 * 날것을 Quote[] 로. 거르지 않는다 — 판정은 filter.ts 몫이다.
 * 여기서 하는 변환은 두 가지뿐이다: 1인당 금액 → 3인 총액, 괌 시각 → KST.
 */
export function parseSkyscanner(rows: RawRow[], q: SearchQuery): Quote[] {
  const pax = q.adults + q.children;
  return rows.map((r) => ({
    source: "skyscanner" as const,
    totalPrice: parsePrice(r.priceText) * pax,
    outbound: {
      carrier: r.outCarrier,
      departAt: kst(q.departDate, r.outDepart),
      arriveAt: gumToKst(
        r.outArriveNextDay ? nextDay(q.departDate) : q.departDate,
        r.outArrive,
      ),
      stops: parseStops(r.outStopsText),
    },
    inbound: {
      carrier: r.inCarrier,
      departAt: gumToKst(q.returnDate, r.inDepart),
      arriveAt: kst(
        r.inArriveNextDay ? nextDay(q.returnDate) : q.returnDate,
        r.inArrive,
      ),
      stops: parseStops(r.inStopsText),
    },
    deepLink: searchUrl(q),
  }));
}

/** 화면에서 RawRow[] 를 긁어온다. 선택자가 하나라도 안 맞으면 빈 배열이 나온다 */
async function scrape(q: SearchQuery): Promise<RawRow[]> {
  return withBrowser(async (ctx) => {
    const page = await ctx.newPage();
    await page.goto(searchUrl(q), { waitUntil: "domcontentloaded", timeout: 60_000 });

    // 스카이스캐너는 결과를 점진적으로 채운다. 카드가 나타날 때까지 기다린다
    await page.waitForSelector(SELECTORS.card, { timeout: 90_000 });
    await humanPause(3_000, 6_000);

    const text = (el: Element, sel: string) => el.querySelector(sel)?.textContent?.trim() ?? "";

    return page.$$eval(
      SELECTORS.card,
      (cards, s) =>
        cards.slice(0, 20).map((c) => ({
          priceText: text(c, s.price),
          outCarrier: text(c, s.outCarrier),
          outDepart: text(c, s.outDepart),
          outArrive: text(c, s.outArrive).replace(/\+1$/, ""),
          outArriveNextDay: text(c, s.outArrive).endsWith("+1"),
          outStopsText: text(c, s.outStops),
          inCarrier: text(c, s.inCarrier),
          inDepart: text(c, s.inDepart),
          inArrive: text(c, s.inArrive).replace(/\+1$/, ""),
          inArriveNextDay: text(c, s.inArrive).endsWith("+1"),
          inStopsText: text(c, s.inStops),
        })),
      SELECTORS,
    );
  });
}

export const skyscannerSource: Source = {
  name: "skyscanner",
  async fetchQuotes(q) {
    const rows = await scrape(q);
    if (rows.length === 0) throw new Error("스카이스캐너: 결과 카드를 못 읽었습니다 (선택자 또는 봇 차단)");
    return parseSkyscanner(rows, q);
  },
};
```

`$$eval` 안에서는 바깥 함수를 쓸 수 없다. `text` 헬퍼를 콜백 안에 인라인으로 넣어야 한다 — Step 7에서 실제로 돌려보면 바로 드러난다.

- [ ] **Step 8: 테스트 통과 확인**

Run: `npx vitest run tests/guam-watch/sources-skyscanner.test.ts`
Expected: PASS — 9건 전부

- [ ] **Step 9: 소스 목록에 등록하고 실제로 돌려 확인**

`app/guam-watch/lib/sources/index.ts`의 `sources` 배열에 `skyscannerSource`를 더한다.

Run: `npm run guam:now`
Expected: Chrome 창이 뜨고 스카이스캐너 결과를 읽은 뒤 `skyscanner: N건` 로그가 찍힌다.

실패하면 둘 중 하나다 — 선택자가 안 맞거나(결과 0건), 봇 차단이다(캡차 화면). 캡차면 Step 1의 프로필 준비를 다시 하고, 그래도 계속되면 이 소스는 빼고 간다.

- [ ] **Step 10: 커밋**

```bash
git add app/guam-watch/lib/browser.ts app/guam-watch/lib/parse.ts app/guam-watch/lib/sources/skyscanner.ts app/guam-watch/lib/sources/index.ts tests/guam-watch/fixtures/skyscanner.json tests/guam-watch/parse.test.ts tests/guam-watch/sources-skyscanner.test.ts
git commit -m "guam-watch: Chrome 기동, 파싱 헬퍼, 스카이스캐너 소스"
```

---

### Task 9: 트립닷컴 소스

**Files:**
- Create: `app/guam-watch/lib/sources/trip.ts`
- Create: `tests/guam-watch/fixtures/trip.json`
- Modify: `app/guam-watch/lib/sources/index.ts`
- Test: `tests/guam-watch/sources-trip.test.ts`

**Interfaces:**
- Consumes: Task 8의 `withBrowser`·`humanPause` 와 `parsePrice`·`parseStops`·`nextDay`. Task 2의 `kst`·`gumToKst`
- Produces: `tripSource: Source`, `parseTrip(rows: TripRow[], q: SearchQuery): Quote[]`, `TripRow` 타입

트립닷컴은 **총액으로 표시하는지 1인당으로 표시하는지가 스카이스캐너와 다를 수 있다.** Step 1에서 반드시 확인한다. 여기를 틀리면 3배 차이 나는 값이 조용히 기록된다.

- [ ] **Step 1: 화면 구조 캡처 (사람과 함께 하는 단계)**

```
1. tabs_create_mcp 로 https://kr.trip.com/flights/ 를 연다
2. 왕복 / 인천–괌 / 2027-02-23 · 2027-02-28 / 성인2 소아1 / 직항 으로 조회한다
3. read_page 로 결과 카드 구조를 본다
4. javascript_tool 로 선택자를 시험한다
5. **표시 금액이 1인당인지 총액인지 확인한다** — 화면 어딘가에 "1인당" 또는
   "총액" 표기가 있다. 성인2 소아1 로 조회했으므로 스카이스캐너 단가(₩779,634)의
   1배인지 3배인지로도 가늠된다
```

카드 5건을 `tests/guam-watch/fixtures/trip.json`에 `TripRow[]` 모양으로 저장한다.

- [ ] **Step 2: 실패하는 테스트 작성**

`tests/guam-watch/sources-trip.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { QUERY } from "../../app/guam-watch/lib/config";
import { parseTrip, type TripRow } from "../../app/guam-watch/lib/sources/trip";

const rows = JSON.parse(
  readFileSync(join(__dirname, "fixtures/trip.json"), "utf8"),
) as TripRow[];

describe("parseTrip — 캡처본", () => {
  const quotes = parseTrip(rows, QUERY);

  it("캡처한 건수만큼 내놓는다", () => {
    expect(quotes).toHaveLength(rows.length);
  });

  it("source 를 trip 으로 찍는다", () => {
    expect(quotes.every((q) => q.source === "trip")).toBe(true);
  });

  it("총액이 3인 기준으로 그럴듯한 범위다", () => {
    // 1인당 금액을 그대로 담는 실수를 잡는다. 2027-02 성수기 3인 왕복은 200만원대
    for (const q of quotes) {
      expect(q.totalPrice).toBeGreaterThan(1_500_000);
      expect(q.totalPrice).toBeLessThan(8_000_000);
    }
  });

  it("시각이 KST ISO 모양이다", () => {
    for (const q of quotes) {
      expect(q.outbound.departAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+09:00$/);
      expect(q.inbound.arriveAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+09:00$/);
    }
  });

  it("직항 비행시간이 말이 된다 — 괌 환산을 빼먹으면 5시간을 넘는다", () => {
    for (const q of quotes.filter((x) => x.outbound.stops === 0)) {
      const hours =
        (Date.parse(q.outbound.arriveAt) - Date.parse(q.outbound.departAt)) / 3_600_000;
      expect(hours).toBeGreaterThan(3.5);
      expect(hours).toBeLessThan(5);
    }
  });
});
```

- [ ] **Step 3: 테스트 실패 확인**

Run: `npx vitest run tests/guam-watch/sources-trip.test.ts`
Expected: FAIL — `Failed to resolve import ".../sources/trip"`

- [ ] **Step 4: 구현**

`app/guam-watch/lib/sources/trip.ts`. 구조는 `skyscanner.ts`와 같다 — `TripRow` 타입, `SELECTORS`, `searchUrl`, `parseTrip`, `scrape`, `tripSource`.

`skyscanner.ts`를 참고하되 아래 세 가지가 다르다.

```ts
/** Step 1 에서 확인한 결과. 트립닷컴이 총액을 보여주면 1, 1인당이면 adults+children */
const PRICE_MULTIPLIER_PAX = false; // 총액 표시면 false, 1인당 표시면 true

// totalPrice 계산:
//   const pax = PRICE_MULTIPLIER_PAX ? q.adults + q.children : 1;
//   totalPrice: parsePrice(r.priceText) * pax,
```

조회 주소는 Step 1에서 확인한 쿼리 파라미터로 만든다. 트립닷컴은 `dcity`/`acity`/`ddate`/`rdate`/`class`/`quantity` 계열을 쓴다.

`parsePrice`·`parseStops`·`nextDay`는 **다시 만들지 말고** `lib/parse.ts`에서 가져다 쓴다 (`import { nextDay, parsePrice, parseStops } from "../parse";`). Task 8이 거기 만들어 뒀다.

- [ ] **Step 5: 테스트 통과 확인**

Run: `npx vitest run tests/guam-watch/sources-trip.test.ts`
Expected: PASS — 5건 전부

- [ ] **Step 6: 소스 목록에 등록하고 돌려 확인**

`index.ts`의 배열에 `tripSource`를 더한 뒤,

Run: `npm run guam:now`
Expected: `trip: N건`. 그리고 **트립닷컴 최저가가 스카이스캐너와 비슷한 자릿수인지** 로그로 확인한다. 3배 차이가 나면 `PRICE_MULTIPLIER_PAX`가 틀린 것이다.

- [ ] **Step 7: 커밋**

```bash
git add app/guam-watch/lib/sources/trip.ts app/guam-watch/lib/sources/index.ts tests/guam-watch/fixtures/trip.json tests/guam-watch/sources-trip.test.ts
git commit -m "guam-watch: 트립닷컴 소스"
```

---

### Task 10: 구글 항공권 소스

**Files:**
- Create: `app/guam-watch/lib/sources/google.ts`
- Create: `tests/guam-watch/fixtures/google.json`
- Modify: `app/guam-watch/lib/sources/index.ts`
- Test: `tests/guam-watch/sources-google.test.ts`

**Interfaces:**
- Consumes: Task 8의 `withBrowser`·`humanPause` 와 `parsePrice`·`parseStops`·`nextDay`. Task 2의 `kst`·`gumToKst`
- Produces: `googleSource: Source`, `parseGoogle(rows: GoogleRow[], q: SearchQuery): Quote[]`, `GoogleRow` 타입

- [ ] **Step 1: 구글 항공권 화면 캡처 (사람과 함께 하는 단계)**

```
1. tabs_create_mcp 로 아래 주소를 연다
   https://www.google.com/travel/flights?hl=ko&gl=kr&curr=KRW
2. 왕복 / 인천–괌 / 2027-02-23 · 2027-02-28 / 성인2 어린이1 / 직항 으로 조회한다
3. read_page 로 결과 목록 구조를 본다
4. javascript_tool 로 선택자를 시험한다
5. 표시 금액이 1인당인지 총액인지 확인한다 (구글은 보통 총액이다)
```

구글은 조회 조건이 주소의 `tfs` 파라미터에 인코딩돼 들어간다. 사용자가 준 링크의 `tfs`가 2027-02-23/27 조건이므로 그대로 쓸 수 없다. **주소로 바로 들어가지 말고 화면에서 조건을 채워 조회한 뒤, 그때 주소창에 생긴 `tfs` 값을 `google.ts`에 박아 넣는다.**

카드 5건을 `tests/guam-watch/fixtures/google.json`에 `GoogleRow[]` 모양으로 저장한다.

- [ ] **Step 2: 실패하는 테스트 작성**

`tests/guam-watch/sources-google.test.ts`. `sources-trip.test.ts`와 같은 검증 다섯 가지를 `parseGoogle`·`GoogleRow`·`"google"`로 바꿔 쓴다 — 건수, source 이름, 총액 범위(150만~800만), ISO 모양, 직항 비행시간 3.5~5시간.

- [ ] **Step 3: 테스트 실패 확인**

Run: `npx vitest run tests/guam-watch/sources-google.test.ts`
Expected: FAIL — `Failed to resolve import ".../sources/google"`

- [ ] **Step 4: 구현**

`app/guam-watch/lib/sources/google.ts`. 구조는 `trip.ts`와 같다. 주소만 Step 4에서 얻은 `tfs` 값을 쓴다.

```ts
/** Step 4 에서 화면 조회 후 주소창에서 딴 값. 조건이 바뀌면 다시 딴다 */
const TFS = ""; // 2027-02-23 ICN→GUM / 2027-02-28 GUM→ICN / 성인2 소아1 / 직항

function searchUrl(): string {
  return `https://www.google.com/travel/flights?hl=ko&gl=kr&curr=KRW&tfs=${TFS}`;
}
```

- [ ] **Step 5: 테스트 통과 확인**

Run: `npx vitest run tests/guam-watch/sources-google.test.ts`
Expected: PASS — 5건 전부

- [ ] **Step 6: 소스 목록 완성하고 넷 다 돌려 확인**

`app/guam-watch/lib/sources/index.ts`:

```ts
import type { Source } from "../types";
import { googleSource } from "./google";
import { naverSource } from "./naver";
import { skyscannerSource } from "./skyscanner";
import { tripSource } from "./trip";

export function allSources(): Source[] {
  return shuffle([naverSource, skyscannerSource, tripSource, googleSource]);
}
```

Run: `npm run guam:now`
Expected: 네 소스 로그가 모두 찍히고, 사이트별 최저가가 비슷한 자릿수다. 한두 곳이 실패해도 나머지로 진행된다.

- [ ] **Step 7: 전체 테스트와 타입 검사**

Run: `npm test && npx tsc --noEmit`
Expected: 전부 PASS, 타입 오류 없음

- [ ] **Step 8: 커밋**

```bash
git add app/guam-watch/lib/sources/google.ts app/guam-watch/lib/sources/index.ts tests/guam-watch/fixtures/google.json tests/guam-watch/sources-google.test.ts
git commit -m "guam-watch: 구글 항공권 소스"
```

---

### Task 11: 가격 추이 보기 페이지

**Files:**
- Create: `app/guam-watch/page.tsx`
- Create: `app/guam-watch/guam-watch.module.css`
- Create: `app/guam-watch/lib/summary.ts`
- Test: `tests/guam-watch/summary.test.ts`

**Interfaces:**
- Consumes: Task 4의 `History`·`RunRecord`·`readHistory`, `HISTORY_PATH`
- Produces: `summarize(h: History): DaySummary[]`, `DaySummary` 타입

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/guam-watch/summary.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { emptyHistory, recordRun, type History } from "../../app/guam-watch/lib/history";
import { summarize } from "../../app/guam-watch/lib/summary";
import type { Quote } from "../../app/guam-watch/lib/types";

function quote(totalPrice: number): Quote {
  return {
    source: "naver",
    totalPrice,
    outbound: {
      carrier: "대한항공",
      departAt: "2027-02-23T09:50:00+09:00",
      arriveAt: "2027-02-23T14:05:00+09:00",
      stops: 0,
    },
    inbound: {
      carrier: "대한항공",
      departAt: "2027-02-28T15:50:00+09:00",
      arriveAt: "2027-02-28T20:40:00+09:00",
      stops: 0,
    },
  };
}

function withRuns(...runs: [string, number | null][]): History {
  return runs.reduce<History>(
    (h, [at, price]) =>
      recordRun(h, {
        at,
        best: price === null ? null : quote(price),
        perSource: { naver: price },
        failures: [],
      }),
    emptyHistory(),
  );
}

describe("summarize", () => {
  it("빈 기록은 빈 목록", () => {
    expect(summarize(emptyHistory())).toEqual([]);
  });

  it("같은 날 여러 번 돈 것을 하루로 묶고 그날 최저가를 남긴다", () => {
    const out = summarize(
      withRuns(
        ["2026-12-23T09:30:00+09:00", 2_400_000],
        ["2026-12-23T21:30:00+09:00", 2_338_900],
      ),
    );
    expect(out).toHaveLength(1);
    expect(out[0].date).toBe("2026-12-23");
    expect(out[0].lowest).toBe(2_338_900);
    expect(out[0].runCount).toBe(2);
  });

  it("날짜 오름차순으로 내놓는다", () => {
    const out = summarize(
      withRuns(
        ["2026-12-24T09:30:00+09:00", 2_300_000],
        ["2026-12-23T09:30:00+09:00", 2_400_000],
      ),
    );
    expect(out.map((d) => d.date)).toEqual(["2026-12-23", "2026-12-24"]);
  });

  it("조건에 맞는 편이 0건이던 날은 lowest 가 null 이고 표시용으로 남는다", () => {
    const out = summarize(withRuns(["2026-12-23T09:30:00+09:00", null]));
    expect(out[0].lowest).toBeNull();
    expect(out[0].emptyRuns).toBe(1);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npx vitest run tests/guam-watch/summary.test.ts`
Expected: FAIL — `Failed to resolve import ".../lib/summary"`

- [ ] **Step 3: 구현**

`app/guam-watch/lib/summary.ts`:

```ts
import type { History } from "./history";

/** 화면이 쓰는 하루치 요약 */
export interface DaySummary {
  /** "YYYY-MM-DD" */
  date: string;
  /** 그날 본 것 중 최저가. 조건 충족이 한 건도 없었으면 null */
  lowest: number | null;
  /** 그날 돈 횟수 */
  runCount: number;
  /** 그중 조건 충족 0건이던 횟수. 계속 쌓이면 필터가 잘못됐을 수 있다 */
  emptyRuns: number;
}

/** 실행 기록을 날짜별로 묶는다. 손으로 돌린 회차가 섞이면 하루에 여러 건이 된다 */
export function summarize(h: History): DaySummary[] {
  const byDate = new Map<string, DaySummary>();

  for (const run of h.runs) {
    const date = run.at.slice(0, 10);
    const day = byDate.get(date) ?? { date, lowest: null, runCount: 0, emptyRuns: 0 };
    day.runCount += 1;
    if (run.best === null) {
      day.emptyRuns += 1;
    } else if (day.lowest === null || run.best.totalPrice < day.lowest) {
      day.lowest = run.best.totalPrice;
    }
    byDate.set(date, day);
  }

  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npx vitest run tests/guam-watch/summary.test.ts`
Expected: PASS — 4건 전부

- [ ] **Step 5: 페이지 작성**

`app/guam-watch/page.tsx`. 서버 컴포넌트에서 기록 파일을 직접 읽는다.

```tsx
import { HISTORY_PATH } from "./lib/config";
import { readHistory } from "./lib/history";
import { summarize } from "./lib/summary";
import styles from "./guam-watch.module.css";

export const dynamic = "force-dynamic";

const SOURCE_LABEL: Record<string, string> = {
  naver: "네이버",
  skyscanner: "스카이스캐너",
  trip: "트립닷컴",
  google: "구글",
};

function won(n: number): string {
  return `₩${n.toLocaleString("ko-KR")}`;
}

export default function GuamWatchPage() {
  const history = readHistory(HISTORY_PATH);
  const days = summarize(history);
  const latest = history.runs.at(-1);

  return (
    <main className={styles.page}>
      <h1>괌 항공권 감시</h1>
      <p className={styles.query}>
        인천–괌 왕복 직항 · 2027-02-23 ~ 02-28 · 성인 2 소아 1
        <br />
        양쪽 편 07:00 이후 출발 / 22:00 이전 도착 (모두 한국 시간)
      </p>

      <section>
        <h2>역대 최저가</h2>
        {history.lowest ? (
          <p className={styles.lowest}>
            {won(history.lowest.quote.totalPrice)}
            <span className={styles.when}> — {history.lowest.at.slice(0, 16).replace("T", " ")}</span>
          </p>
        ) : (
          <p>아직 조건에 맞는 편을 찾지 못했습니다.</p>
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
                  <td>{d.lowest === null ? "조건 충족 없음" : won(d.lowest)}</td>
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
          <h2>마지막 조회 — {latest.at.slice(0, 16).replace("T", " ")}</h2>
          <ul className={styles.sources}>
            {Object.entries(latest.perSource).map(([name, price]) => (
              <li key={name}>
                {SOURCE_LABEL[name] ?? name}: {price == null ? "없음" : won(price)}
                {latest.failures.includes(name as never) ? " (조회 실패)" : ""}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
```

- [ ] **Step 6: 스타일 작성**

`app/guam-watch/guam-watch.module.css`. 레포의 다른 기능과 같은 결로 간결하게 쓴다.

```css
.page {
  max-width: 720px;
  margin: 0 auto;
  padding: 2rem 1rem;
  font-family: system-ui, sans-serif;
  line-height: 1.6;
}

.query {
  color: #666;
  font-size: 0.9rem;
}

.lowest {
  font-size: 1.8rem;
  font-weight: 700;
  margin: 0.2rem 0;
}

.when {
  font-size: 0.9rem;
  font-weight: 400;
  color: #666;
}

.table {
  width: 100%;
  border-collapse: collapse;
}

.table th,
.table td {
  padding: 0.5rem;
  border-bottom: 1px solid #eee;
  text-align: left;
}

.sources {
  padding-left: 1.2rem;
}
```

- [ ] **Step 7: 화면 확인**

Run: `npm run dev`
`http://localhost:3000/guam-watch` 를 연다.
Expected: 역대 최저가와 날짜별 표가 보인다. 기록이 비어 있으면 "기록이 없습니다"가 뜬다.

- [ ] **Step 8: 전체 테스트와 빌드**

Run: `npm test && npm run build`
Expected: 테스트 전부 PASS, 빌드 성공

- [ ] **Step 9: 커밋**

```bash
git add app/guam-watch/page.tsx app/guam-watch/guam-watch.module.css app/guam-watch/lib/summary.ts tests/guam-watch/summary.test.ts
git commit -m "guam-watch: 가격 추이 보기 페이지"
```

---
### Task 12: 대한항공 소스 (다섯 번째 소스)

대한항공 직판을 다섯 번째 소스로 넣는다. 이 작업은 스크래퍼 하나를 더하는 데서
끝나지 않는다 — `SourceName` 유니온이 커지면서 그 타입을 쓰는 곳이 전부 영향을
받는다. 그게 이 작업을 소스 넷이 자리를 잡은 뒤에 두는 이유다.

**Files:**
- Modify: `app/guam-watch/lib/types.ts` (`SourceName` 에 `"koreanair"` 추가)
- Modify: `app/guam-watch/lib/filter.ts` (`ALL_SOURCES` 배열에 추가)
- Modify: `app/guam-watch/lib/mail.ts` (`SOURCE_LABEL` 에 추가)
- Modify: `app/guam-watch/page.tsx` (`SOURCE_LABEL` 에 추가)
- Modify: `app/guam-watch/lib/sources/index.ts`
- Create: `app/guam-watch/lib/sources/koreanair.ts`
- Create: `tests/guam-watch/fixtures/koreanair.json`
- Modify: `tests/guam-watch/filter.test.ts` (`Record<SourceName, …>` 리터럴에 추가)
- Test: `tests/guam-watch/sources-koreanair.test.ts`

**Interfaces:**
- Consumes: Task 8의 `withBrowser`·`humanPause` 와 `parsePrice`·`parseStops`·`nextDay`. Task 2의 `kst`·`gumToKst`
- Produces: `koreanairSource: Source`, `parseKoreanair(rows: KoreanairRow[], q: SearchQuery): Quote[]`, `KoreanairRow` 타입

**이 사이트가 다섯 중 가장 어렵다.** 예약 화면이 단계별 SPA라 조회 조건을 주소
하나로 넘기기 어려울 수 있고, 봇 차단도 센 편이다. Step 1에서 그게 가능한지부터
판정한다 — 안 되면 이 소스는 빼고 간다(나머지 넷은 그대로 돈다). 대한항공 직판은
KE 편만 보여주므로 네이버·스카이스캐너와 결과가 겹친다. 값어치는 "직판 특가가
따로 있을 때"뿐이니, 어렵다고 판단되면 무리하게 붙들지 말고 보고하라.

- [ ] **Step 1: 타입과 목록 먼저 확장하고, 컴파일러가 빠뜨린 곳을 찾게 한다**

`app/guam-watch/lib/types.ts` 의 유니온에 한 항목을 더한다.

```ts
export type SourceName = "naver" | "skyscanner" | "trip" | "google" | "koreanair";
```

그리고 바로 `npx tsc --noEmit` 을 돌린다. `Record<SourceName, …>` 를 쓰는 자리가
전부 에러로 드러난다 — 그 목록이 이 단계에서 고쳐야 할 파일 목록이다.

세 곳을 고친다.

`app/guam-watch/lib/filter.ts` — **컴파일 에러가 나지 않는 유일한 곳이라 제일
위험하다.** 배열에서 빠지면 `cheapestBySource` 결과에 대한항공 칸이 조용히 사라진다.

```ts
const ALL_SOURCES: SourceName[] = ["naver", "skyscanner", "trip", "google", "koreanair"];
```

`app/guam-watch/lib/mail.ts` — 메일 본문의 사이트별 비교 표에 쓰인다.

```ts
const SOURCE_LABEL: Record<SourceName, string> = {
  naver: "네이버 항공권",
  skyscanner: "스카이스캐너",
  trip: "트립닷컴",
  google: "구글 항공권",
  koreanair: "대한항공",
};
```

`app/guam-watch/page.tsx` — 가격 추이 화면의 마지막 조회 목록에 쓰인다.
(여기는 `Record<string, string>` 이라 컴파일 에러가 안 난다. 직접 챙긴다.)

```ts
const SOURCE_LABEL: Record<string, string> = {
  naver: "네이버",
  skyscanner: "스카이스캐너",
  trip: "트립닷컴",
  google: "구글",
  koreanair: "대한항공",
};
```

`tests/guam-watch/filter.test.ts` 의 `cheapestBySource` 테스트에 있는
`const expected: Record<SourceName, number | null>` 리터럴에도 `koreanair: null` 을
더한다. 이건 컴파일 에러로 드러난다.

- [ ] **Step 2: 확장이 깨뜨린 게 없는지 확인**

Run: `npx tsc --noEmit && npm test`
Expected: 타입 오류 없음, 기존 테스트 전부 PASS. 이 시점에서 기능은 아직 넷이지만
다섯 번째 자리가 모든 표와 타입에 열려 있다.

- [ ] **Step 3: 커밋 (스크래퍼와 분리한다)**

```bash
git add app/guam-watch/lib/types.ts app/guam-watch/lib/filter.ts app/guam-watch/lib/mail.ts app/guam-watch/page.tsx app/guam-watch/lib/sources/index.ts tests/guam-watch/filter.test.ts
git commit -m "guam-watch: 다섯 번째 소스 자리를 타입과 표에 열어둠"
```

소스 목록(`sources/index.ts`)은 아직 건드리지 않아도 되지만, 위 커밋에 포함해도
된다 — 다음 단계에서 바로 등록한다.

- [ ] **Step 4: 화면 구조 캡처 (사람과 함께 하는 단계)**

```
1. tabs_create_mcp 로 https://www.koreanair.com/?hl=ko 를 연다
2. 왕복 / 인천–괌 / 2027-02-23 · 2027-02-28 / 성인2 소아1 / 직항 으로 조회한다
3. 조회 결과가 주소를 바꾸는지 확인한다 — 바뀌면 그 주소를 쓰고,
   안 바뀌면 화면을 단계별로 조작해야 한다 (어느 쪽인지 보고에 남긴다)
4. read_page 로 결과 목록 구조를 본다
5. javascript_tool 로 선택자를 시험한다
6. **표시 금액이 1인당인지 총액인지 확인한다** — 성인2 소아1 조회이므로,
   스카이스캐너 단가(₩779,634)의 1배인지 3배인지로도 가늠된다
7. 로그인을 요구하거나 캡차가 뜨면 거기서 멈추고 보고한다
```

카드 5건을 `tests/guam-watch/fixtures/koreanair.json` 에 `KoreanairRow[]` 모양으로
저장한다. 대한항공은 KE 편만 나오므로 항공사 이름은 늘 "대한항공" 이다.

- [ ] **Step 5: 실패하는 테스트 작성**

`tests/guam-watch/sources-koreanair.test.ts`. `tests/guam-watch/sources-trip.test.ts`
와 같은 검증 다섯 가지를 `parseKoreanair`·`KoreanairRow`·`"koreanair"` 로 바꿔
쓴다 — 건수, source 이름, 총액 범위(150만~800만), ISO 모양, 직항 비행시간
3.5~5시간. 여기에 한 가지를 더한다.

```ts
it("항공사는 늘 대한항공이다 — 직판이라 KE 편만 나온다", () => {
  const quotes = parseKoreanair(rows, QUERY);
  expect(quotes.every((q) => q.outbound.carrier === "대한항공")).toBe(true);
  expect(quotes.every((q) => q.inbound.carrier === "대한항공")).toBe(true);
});
```

- [ ] **Step 6: 테스트 실패 확인**

Run: `npx vitest run tests/guam-watch/sources-koreanair.test.ts`
Expected: FAIL — `Failed to resolve import ".../sources/koreanair"`

- [ ] **Step 7: 구현**

`app/guam-watch/lib/sources/koreanair.ts`. 구조는 `app/guam-watch/lib/sources/trip.ts`
와 같다 — `KoreanairRow` 타입, `SELECTORS`, 조회 주소, `parseKoreanair`, `scrape`,
`koreanairSource`. 두 가지가 다르다.

```ts
/** Step 4 에서 확인한 결과. 총액 표시면 false, 1인당 표시면 true */
const PRICE_MULTIPLIER_PAX = false;

/** 대한항공 직판은 KE 편만 나온다 */
const CARRIER = "대한항공";
```

`parsePrice`·`parseStops`·`nextDay` 는 **다시 만들지 말고** `lib/parse.ts` 에서
가져다 쓴다 (`import { nextDay, parsePrice, parseStops } from "../parse";`).

Step 4에서 주소로 조회 조건을 넘길 수 없다고 판정됐으면, `scrape` 안에서 화면을
단계별로 조작한다. 조작 사이에는 반드시 `humanPause()` 를 끼운다.

- [ ] **Step 8: 테스트 통과 확인**

Run: `npx vitest run tests/guam-watch/sources-koreanair.test.ts`
Expected: PASS — 6건 전부

- [ ] **Step 9: 소스 목록에 등록하고 다섯 다 돌려 확인**

`app/guam-watch/lib/sources/index.ts`:

```ts
import type { Source } from "../types";
import { googleSource } from "./google";
import { koreanairSource } from "./koreanair";
import { naverSource } from "./naver";
import { skyscannerSource } from "./skyscanner";
import { tripSource } from "./trip";

export function allSources(): Source[] {
  return shuffle([naverSource, skyscannerSource, tripSource, googleSource, koreanairSource]);
}
```

`shuffle` 은 그대로 둔다.

Run: `npm run guam:now`
Expected: 다섯 소스 로그가 모두 찍히고, 메일 본문의 사이트별 표에 대한항공 줄이
있다. 대한항공 값이 다른 넷과 비슷한 자릿수인지 확인한다 — 3배 차이면
`PRICE_MULTIPLIER_PAX` 가 틀린 것이다.

- [ ] **Step 10: 전체 테스트와 빌드**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: 전부 PASS, 타입 오류 없음, 빌드 성공

- [ ] **Step 11: 커밋**

```bash
git add app/guam-watch/lib/sources/koreanair.ts app/guam-watch/lib/sources/index.ts tests/guam-watch/fixtures/koreanair.json tests/guam-watch/sources-koreanair.test.ts
git commit -m "guam-watch: 대한항공 직판 소스"
```

---


### Task 13: 작업 스케줄러 등록

**Files:**
- Create: `scripts/guam-register-task.ps1`
- Create: `app/guam-watch/README.md`

**Interfaces:**
- Consumes: Task 6의 `npm run guam:check`, Task 12 까지의 다섯 소스
- Produces: 등록 스크립트. 코드가 아니므로 소비자 없음

- [ ] **Step 1: 등록 스크립트 작성**

`scripts/guam-register-task.ps1`:

```powershell
# 괌 항공권 감시를 Windows 작업 스케줄러에 등록한다.
# 하루 한 번(09:30) 돌고, 스크립트 안에서 0~20분 무작위로 더 늦춘다.
# 관리자 권한 없이 현재 사용자 작업으로 등록된다.

$repo = "C:\Users\sh.kim\playground"
$taskName = "guam-watch"

# npm.cmd 를 직접 부른다. PowerShell 에서 npm 은 별칭이라 스케줄러가 못 찾는다
$npm = (Get-Command npm.cmd).Source

$action = New-ScheduledTaskAction -Execute $npm -Argument "run guam:check" -WorkingDirectory $repo

# 하루 한 번. 스크립트 안의 0~20분 무작위 지연 때문에 실제 조회 시각은 매번 다르다
$trigger = New-ScheduledTaskTrigger -Daily -At 09:30

# PC 가 꺼져 있어 놓친 회차는 켜진 뒤에 한 번 돈다.
# 실행이 1시간 넘게 걸리면 끊는다 — 브라우저가 멈춰 매달리는 걸 막는다.
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1) `
  -MultipleInstances IgnoreNew `
  -DontStopIfGoingOnBatteries `
  -AllowStartIfOnBatteries

Register-ScheduledTask `
  -TaskName $taskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Description "인천-괌 왕복 직항 최저가를 하루 한 번 조회해 역대 최저가 갱신 시 메일 발송" `
  -Force

Write-Output "등록했습니다. 확인: Get-ScheduledTask -TaskName $taskName"
Write-Output "지금 한 번 돌려보기: Start-ScheduledTask -TaskName $taskName"
```

- [ ] **Step 2: 등록하고 확인 (사람이 하는 단계)**

Run (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\guam-register-task.ps1
Get-ScheduledTask -TaskName guam-watch | Select-Object TaskName, State
```

Expected: `guam-watch  Ready`

- [ ] **Step 3: 스케줄러로 한 번 실행해 확인**

Run (PowerShell):

```powershell
Start-ScheduledTask -TaskName guam-watch
Get-ScheduledTaskInfo -TaskName guam-watch | Select-Object LastRunTime, LastTaskResult
```

Expected: `LastTaskResult` 가 `0`. 이 경로로 돌 때도 `.env.local`을 읽는지, Chrome이 뜨는지, 작업 디렉터리가 맞는지가 여기서 드러난다. `--now`가 없으므로 최대 20분 대기 후 조회한다.

`LastTaskResult`가 0이 아니면 npm 경로나 작업 디렉터리 문제다. `$npm` 값과 `-WorkingDirectory`를 확인한다.

- [ ] **Step 4: 운영 안내 문서 작성**

`app/guam-watch/README.md`:

````markdown
# 괌 항공권 최저가 감시

인천–괌 왕복 직항 최저가를 하루 한 번 조회해, 지금까지 본 것 중 제일 쌀 때만
메일로 알린다.

- 설계: `docs/superpowers/specs/2026-12-23-guam-flight-watch-design.md`
- 계획: `docs/superpowers/plans/2026-12-23-guam-flight-watch.md`
- 가격 추이: `npm run dev` 후 http://localhost:3000/guam-watch

## 조건

인천(ICN) ↔ 괌(GUM) · 2027-02-23 ~ 02-28 · 성인 2 소아 1 · 직항만 ·
양쪽 편 07:00 이후 출발 / 22:00 이전 도착. **시각은 전부 한국 시간**이다 —
항공권 사이트가 보여주는 괌 시각보다 1시간 이르다.

조건을 바꾸려면 `lib/config.ts` 한 곳만 고친다.

## 손으로 돌려보기

```bash
npm run guam:now     # 랜덤 대기 없이 바로
npm run guam:check    # 스케줄러와 같은 경로 (0~20분 대기)
```

## 자주 겪는 일

**어떤 소스가 계속 실패한다**
사이트가 개편됐거나 봇 차단에 걸린 것이다. `lib/sources/<이름>.ts`의
`SELECTORS`를 다시 딴다. 브라우저로 결과 화면을 열어 선택자를 확인하고,
`tests/guam-watch/fixtures/<이름>.json`도 새로 뜬다. 고치기 어려우면
`lib/sources/index.ts`에서 그 소스를 빼도 나머지는 돈다.

**가격이 세 배쯤 이상하다**
1인당 금액을 총액으로 잘못 읽은 것이다. 해당 소스의 승객 수 곱하기를 확인한다.

**시각이 한 시간씩 어긋난다**
괌 시각에 `gumToKst`를 안 썼거나, 인천 시각에 잘못 쓴 것이다. 직항 비행시간이
4시간 안팎으로 나오는지로 바로 확인된다.

**메일이 안 온다**
값이 안 내려갔으면 정상이다. 역대 최저가 갱신 시에만 보낸다. 현재 최저가는
가격 추이 화면에서 확인한다.

## 멈추기

```powershell
Unregister-ScheduledTask -TaskName guam-watch -Confirm:$false
```

`lib/config.ts`의 `WATCH_UNTIL`(2027-02-08)이 지나면 스크립트가 알아서
아무것도 안 하고 끝나므로, 급하지 않으면 그냥 둬도 된다.
````

- [ ] **Step 5: 커밋**

```bash
git add scripts/guam-register-task.ps1 app/guam-watch/README.md
git commit -m "guam-watch: 작업 스케줄러 등록과 운영 안내"
```

---
### Task 14: 스카이스캐너 소스 (캡차 뒤에서 응답만 줍기)

Task 8 에서 한 번 뺐던 소스를 되살린다. 사유가 바뀌었다 — 페이지는 여전히 캡차로
막히지만, 그 전에 검색 API 가 **완전한 왕복 데이터를 200 으로 돌려준다**는 것을
실측으로 확인했다. 화면을 읽는 대신 응답을 줍는다.

상세: `.superpowers/sdd/2026-12-23-guam-flight-watch/skyscanner-api-findings.md`

**Files:**
- Create: `app/guam-watch/lib/sources/skyscanner.ts`
- Create: `tests/guam-watch/fixtures/skyscanner.json`
- Modify: `app/guam-watch/lib/sources/index.ts`
- Test: `tests/guam-watch/sources-skyscanner.test.ts`

**Interfaces:**
- Consumes: Task 8의 `withBrowser`·`humanPause`, `lib/parse.ts`. Task 2의 `kst`·`gumToKst`
- Produces: `skyscannerSource: Source`, `parseSkyscanner(raw: unknown, q: SearchQuery): Quote[]`, `SkyscannerResult` 타입

**이 소스가 다섯 중 파싱은 가장 쉽고 안정성은 가장 낮다.** 한 결과 객체에 양쪽 편이
다 들어 있어 트립닷컴·구글 같은 2단계 조작이 필요 없다. 반면 캡차가 떴다는 건 이미
자동 접근으로 분류됐다는 뜻이라, 다음엔 API 응답까지 막힐 수 있다.

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/guam-watch/sources-skyscanner.test.ts`. 픽스처만 쓰고 네트워크를 타지 않는다.
검증할 것:

- 캡처본에서 결과를 10건 읽어낸다
- `source` 가 `skyscanner` 다
- **총액 = `price.raw` × 3** — 1인당 값을 그대로 담는 실수를 잡는 단언을 넣는다.
  조건 통과 조합(KE 09:50/16:50)의 1인당이 789,400 이면 총액은 2,368,200 이다
- 양쪽 편 시각이 KST ISO 모양이다
- 괌 쪽 시각이 1시간 당겨져 있다 — KE 16:50 괌 출발이 `15:50` 으로 들어와야 한다
- `stopCount` 가 `stops` 로 그대로 옮겨진다. 경유 1회짜리 결과도 그대로 내놓는다
  (거르지 않는다)
- 다음날 도착이 `arrival` 날짜에 반영된다 (`timeDeltaInDays` 로 따로 계산하지 않는다)

- [ ] **Step 2: 테스트 실패 확인**

Run: `npx vitest run tests/guam-watch/sources-skyscanner.test.ts`
Expected: FAIL — `Failed to resolve import ".../sources/skyscanner"`

- [ ] **Step 3: 구현**

`app/guam-watch/lib/sources/skyscanner.ts`. 구조는 `trip.ts` 와 같은 갈래다 —
순수 파싱 함수와 브라우저 조작을 나눈다. 다만 조작이 훨씬 단순하다: 열고, 기다리고,
응답을 줍는다. 클릭이 없다.

```ts
/** 조회 주소. 날짜는 YYMMDD, 공항은 소문자 */
function searchUrl(q: SearchQuery): string {
  const d = (s: string) => s.slice(2).replace(/-/g, "");
  return (
    `https://www.skyscanner.co.kr/transport/flights/` +
    `${q.from.toLowerCase()}/${q.to.toLowerCase()}/${d(q.departDate)}/${d(q.returnDate)}/` +
    `?adults=${q.adults}&children=${q.children}&preferdirects=${q.nonstopOnly}&cabinclass=economy`
  );
}

/** 요금 응답 주소 조각 */
const SEARCH_API = "/g/radar/api/v2/web-unified-search/";
```

`scrape` 는 `withBrowser` 안에서:

1. `page.on("response")` 를 먼저 붙인다 — 주소에 `SEARCH_API` 가 들어가고 본문이
   JSON 으로 파싱되는 응답을 모은다
2. `searchUrl(q)` 로 이동한다
3. 넉넉히 기다린다 (실측 40초). 스카이스캐너는 폴링하므로 응답이 여러 번 온다
4. **최종 주소가 캡차여도 실패로 보지 않는다.** 모은 응답 중 `itineraries.results`
   가 가장 많은 것을 쓴다
5. 응답을 하나도 못 모았으면 한국어 에러를 던진다

`parseSkyscanner` 는 `itineraries.results[]` 를 돌며 `legs[0]`(가는 편)과
`legs[1]`(오는 편)을 `Leg` 로 바꾼다. 공항 코드(`origin.displayCode`)로 괌인지
판별해 `gumToKst` / `kst` 를 고른다. `departure` 가 `"2027-02-23T19:45:00"` 꼴이므로
`T` 로 쪼개 날짜와 `HH:MM` 을 넘긴다.

항공사 이름은 `legs[].carriers.marketing[0].name` 을 쓰고, 없으면 `alternateId`.

`deepLink` 는 `searchUrl(q)` 로 둔다.

- [ ] **Step 4: 테스트 통과 확인**

Run: `npx vitest run tests/guam-watch/sources-skyscanner.test.ts`
Expected: PASS

- [ ] **Step 5: 소스 목록에 등록**

`app/guam-watch/lib/sources/index.ts` 의 배열에 `skyscannerSource` 를 더한다.
`shuffle` 과 기존 소스들은 그대로 둔다.

- [ ] **Step 6: 라이브 확인**

Run: `npm run guam:now`
Expected: `skyscanner: N건` 로그. 캡차가 떠도 건수가 나오면 성공이다.
0건이거나 실패하면 그대로 보고한다 — 이 소스는 막힐 수 있고, 막혀도 나머지는 돈다.

- [ ] **Step 7: 전체 테스트와 타입 검사**

Run: `npm test && npx tsc --noEmit`

- [ ] **Step 8: 커밋**

```bash
git add app/guam-watch/lib/sources/skyscanner.ts app/guam-watch/lib/sources/index.ts tests/guam-watch/fixtures/skyscanner.json tests/guam-watch/sources-skyscanner.test.ts
git commit -m "guam-watch: 스카이스캐너 소스"
```

---


### Task 15: 편도 2장 비교 — 타입·필터·판정 (가짜 소스로 먼저)

사용자가 "편도로 각각 사서 더 싸면 그렇게도 산다"고 요청했고, 실측으로 **같은 항공편인데
편도 2장이 ₩48,600 싼 것**을 확인했다 (왕복 2,293,700 vs 편도 1,121,600 + 1,123,500 = 2,245,100).

Task 6 에서 통한 방식을 그대로 쓴다 — **판정 로직을 가짜 편도 소스로 먼저 완성**하고, Task 16 이
네이버 실제 조회를 꽂는다. 그래야 깨졌을 때 조회 문제인지 판정 문제인지 분명해진다.

**Files:**
- Modify: `app/guam-watch/lib/types.ts` (`Quote.structure`, `LegQuote` 추가)
- Modify: `app/guam-watch/lib/filter.ts` (`filterLegQuotes`, `cheapestLegQuote`)
- Modify: `app/guam-watch/lib/run.ts` (편도 합성 + 구조 비교)
- Modify: `app/guam-watch/lib/mail.ts` (어느 구조로 사야 하는지 표기)
- Modify: `app/guam-watch/lib/history.ts` (기존 기록 호환)
- Test: `tests/guam-watch/filter.test.ts`, `run.test.ts`, `mail.test.ts` 보강

**Interfaces:**
- Produces: `LegQuote` 타입, `Quote.structure: "roundtrip" | "oneways"`,
  `filterLegQuotes(legs: LegQuote[]): LegQuote[]`, `cheapestLegQuote(legs: LegQuote[]): LegQuote | null`,
  `Source.fetchLegQuotes?(q, direction): Promise<LegQuote[]>` (선택 구현)

- [ ] **Step 1: 타입 설계**

```ts
/** 편도 한 장. 왕복 Quote 와 달리 구간이 하나다 */
export interface LegQuote {
  source: SourceName;
  /** "out" = 가는 편(ICN→GUM), "in" = 오는 편(GUM→ICN) */
  direction: "out" | "in";
  /** 3인 총액 KRW */
  totalPrice: number;
  leg: Leg;
  deepLink?: string;
}
```

`Quote` 에 구매 구조를 더한다. **기본값을 주지 말고 필수로 둔다** — 어느 쪽으로 사야 싼지를
메일에 적지 않으면 사용자가 비싼 쪽을 사게 되고, 그러면 이 기능의 목적 자체가 무너진다.

```ts
export interface Quote {
  source: SourceName;
  /** 구매 구조. "oneways" 는 편도 두 장을 합친 것이다 */
  structure: "roundtrip" | "oneways";
  totalPrice: number;
  outbound: Leg;
  inbound: Leg;
  deepLink?: string;
  /** structure === "oneways" 일 때만. 각 편도의 가격과 링크 */
  legPrices?: { out: number; in: number };
  outboundDeepLink?: string;
  inboundDeepLink?: string;
}
```

`structure` 를 필수로 만들면 기존 소스 넷이 전부 컴파일 에러가 난다 — 그게 의도다. 각 소스에
`structure: "roundtrip"` 을 한 줄씩 박아 넣으면 된다. 타입 검사기가 빠뜨린 곳을 잡아준다.

**기존 기록 호환:** `data/guam-history.json` 에 이미 `structure` 없는 `Quote` 가 쌓여 있다.
`history.ts` 의 읽기에서 `structure` 가 없으면 `"roundtrip"` 으로 채운다. 이건 읽기 경로의
하위 호환이지 타입 기본값이 아니다 — 새로 만드는 쪽은 반드시 명시해야 한다.

- [ ] **Step 2: 필터 보강 — 실패하는 테스트 먼저**

`filterLegQuotes` 는 편도 한 장에 `legOk` 를 적용한다. **`legOk` 를 새로 쓰지 말고 재사용한다** —
직항·시각·당일 도착 규칙이 두 군데로 갈라지면 언젠가 어긋난다.

`tests/guam-watch/filter.test.ts` 에 추가할 것:

- 가는 편 편도: 07:00 이후 출발·당일 22:00 이전 도착·직항이면 통과
- 06:59 출발 편도는 탈락 (왕복과 같은 경계)
- 다음날 도착 편도는 탈락
- 경유 편도는 탈락
- `cheapestLegQuote` 가 정렬 안 된 목록에서 최저가를 고른다
- 빈 목록이면 `null`

- [ ] **Step 3: 필터 구현**

```ts
/** 편도 목록에서 조건을 만족하는 것만 남긴다. 규칙은 legOk 하나만 쓴다 */
export function filterLegQuotes(legs: LegQuote[]): LegQuote[] {
  return legs.filter((l) => legOk(l.leg)).sort((a, b) => a.totalPrice - b.totalPrice);
}

export function cheapestLegQuote(legs: LegQuote[]): LegQuote | null {
  return legs.reduce<LegQuote | null>(
    (best, l) => (best === null || l.totalPrice < best.totalPrice ? l : best),
    null,
  );
}
```

- [ ] **Step 4: 편도 합성과 구조 비교 — 실패하는 테스트 먼저**

`run.ts` 가 할 일이 늘어난다. `RunDeps` 에 편도 수집을 더한다.

`tests/guam-watch/run.test.ts` 에 추가할 것:

- 편도 합이 왕복보다 싸면 최저가가 편도 조합이 되고 `structure === "oneways"` 다
- 왕복이 더 싸면 `structure === "roundtrip"` 이다
- 한쪽 방향만 조건 통과하면 편도 조합을 만들지 않는다 (가는 편만 있고 오는 편이 없으면 성립 불가)
- 편도 조회가 실패해도 왕복 결과로 진행한다
- 합성된 편도 Quote 의 `totalPrice` 가 두 편도 합과 정확히 같다

합성 규칙: 조건 통과한 가는 편 최저 + 조건 통과한 오는 편 최저. **소스를 섞지 않는다** —
서로 다른 사이트에서 한 장씩 사는 건 실제로 가능하지만, 그러면 "어디서 사라"가 두 곳이 되어
메일이 복잡해진다. 1차는 같은 소스 안에서만 합성하고, 소스 교차 합성은 하지 않는다.

- [ ] **Step 5: 합성 구현**

`runCheck` 흐름에 편도 갈래를 더한다. 기존 왕복 흐름은 건드리지 않는다.

1. 소스별로 `fetchLegQuotes` 가 있으면 양방향을 조회한다 (없는 소스는 건너뛴다)
2. 방향별로 `filterLegQuotes` 를 적용한다
3. 같은 소스 안에서 `cheapestLegQuote(out)` + `cheapestLegQuote(in)` 둘 다 있으면 합성 `Quote` 를 만든다
4. 왕복 `Quote[]` 와 합성 `Quote[]` 를 합쳐 `cheapest` 로 최저가를 고른다

- [ ] **Step 6: 메일 보강 — 실패하는 테스트 먼저**

`tests/guam-watch/mail.test.ts` 에 추가할 것:

- `structure === "oneways"` 면 본문에 **"편도 2장으로 따로 사세요"** 취지가 분명히 적힌다
- 각 편도의 금액과 합이 적힌다
- 왕복 대비 얼마나 싼지 적힌다 (왕복 값이 있을 때)
- `structure === "roundtrip"` 이면 기존 문구 그대로다 (기존 테스트가 깨지지 않아야 한다)

- [ ] **Step 7: 메일 구현**

구매 구조를 제목이 아니라 본문 맨 위에 둔다. 제목은 금액이 핵심이다.

```
성인 2 · 소아 1, 왕복 직항 총액 ₩2,245,100
★ 편도 2장을 따로 사야 이 가격입니다 (왕복 1장이면 ₩2,293,700, ₩48,600 비쌈)
  가는 편 ₩1,121,600
  오는 편 ₩1,123,500
```

- [ ] **Step 8: 가짜 편도 소스로 전체 확인**

`npm test && npx tsc --noEmit`. 이 시점에 실제 편도 조회는 아직 없다 — 판정 로직만 완성됐다.

- [ ] **Step 9: 커밋**

```bash
git add app/guam-watch/lib tests/guam-watch
git commit -m "guam-watch: 편도 2장 비교 로직 (타입·필터·판정·메일)"
```

---

### Task 16: 네이버 편도 조회

Task 15 가 만든 자리에 실제 조회를 꽂는다.

**Files:**
- Modify: `app/guam-watch/lib/sources/naver.ts`
- Create: `tests/guam-watch/fixtures/naver-oneway-out.json`, `naver-oneway-in.json`
- Test: `tests/guam-watch/sources-naver.test.ts` 보강

**Interfaces:**
- Consumes: Task 15의 `LegQuote`·`filterLegQuotes`
- Produces: `naverSource.fetchLegQuotes`, `parseNaverLegs(raw, q, direction): LegQuote[]`

실측으로 확인된 사실 (`.superpowers/.../capture/probe-oneway.ts` 로 재현 가능):

- 요청은 왕복과 같은 엔드포인트·헤더에 **`tripType: "OW"`, `itineraries` 1개**만 다르다
- 응답 구조는 왕복과 동일하되 `fareMappings[].itineraryIds` 가 `"-"` 조인 없는 **단일 id** 다
- `referer` 는 `https://flight.naver.com/flights/international/{FROM}-{TO}-{YYYYMMDD}?adult=2&child=1&infant=0&fareType=Y`
- 총액은 왕복과 같은 규칙: `adult.totalFare × 성인 + child.totalFare × 소아`

실측값 (2026-12-23, 직항, 성인2 소아1, 3인 총액):

| 구간 | 조건 | 3인 총액 | 항공편 |
|---|---|---|---|
| ICN→GUM 02-23 | 탈락 | 1,047,300 | 대한항공 19:45 → 익일 00:00 |
| ICN→GUM 02-23 | **통과** | **1,121,600** | 대한항공 09:50 → 14:05 |
| ICN→GUM 02-23 | 탈락 | 1,464,000 | 에어서울 19:25 → 익일 00:00 |
| GUM→ICN 02-28 | 탈락 | 1,034,600 | 대한항공 01:40 → 06:30 |
| GUM→ICN 02-28 | **통과** | **1,123,500** | 대한항공 15:50 → 20:40 |
| GUM→ICN 02-28 | 탈락 | 1,130,300 | 에어서울 01:00 → 05:50 |

- [ ] **Step 1: 픽스처 뜨기**

`probe-oneway.ts` 를 참고해 양방향 응답을 받아, 네이버 왕복 픽스처와 같은 방식으로 깎는다
(`status` 는 필요한 필드만, `itineraries` 전부, `fareMappings` 는 요금 3개씩).

- [ ] **Step 2: 실패하는 테스트 작성**

픽스처만 쓴다. 위 표의 값을 그대로 단언한다. **RED 는 단언 실패 형태여야 한다** — 파일을 치워
import 를 깨뜨리는 방식은 쓰지 않는다.

- [ ] **Step 3: 구현**

`parseNaver` 와 중복을 만들지 말 것. 왕복/편도 공통 부분(세그먼트 → `Leg` 변환, 요금 중 최저
고르기, 항공사 이름 조회)은 뽑아 쓰고, 다른 것은 `itineraryIds` 분리 여부뿐이다.

- [ ] **Step 4~6: GREEN, 라이브 확인, 커밋**

`npm run guam:now` 로 왕복·편도가 모두 조회되고, 더 싼 쪽이 최저가로 뽑히는지 확인한다.
실측대로라면 편도 2장(₩2,245,100)이 왕복(₩2,293,700)을 이겨야 한다.

---

## Self-Review

**1. 스펙 커버리지**

| 스펙 항목 | 구현 작업 |
|---|---|
| 조회 조건 (날짜·인원·공항) | Task 1 `config.ts` |
| 직항·시간대 조건 | Task 3 `filter.ts` |
| 전부 KST 환산 | Task 2 `time.ts`, Task 7~10 각 어댑터 |
| 소스 공통 인터페이스 | Task 1 `types.ts`, Task 7~10 |
| 다섯 소스 수집 | Task 7(네이버) · 8(스카이스캐너) · 9(트립) · 10(구글) · 12(대한항공) |
| 다섯 번째 소스 자리 확장(타입·표) | Task 12 Step 1~3 |
| 소스별 실패 격리 | Task 6 `collect` |
| 역대 최저가 비교·갱신 | Task 4 `history.ts` |
| 첫 실행 무조건 발송 | Task 4 `isNewLowest`, Task 6 테스트 |
| 메일 제목·본문·비교 표 | Task 5 `mail.ts` |
| 전부 실패 3회 → 경고 1회 | Task 4·6 |
| 필터 후 0건은 조용히 넘김 | Task 6 테스트 |
| 전용 Chrome 프로필 | Task 8 `browser.ts` |
| 실행 시각 0~20분 지터 | Task 6 `scripts/guam-check.ts` |
| 소스 순서 섞기 | Task 6 `sources/index.ts` |
| 사람 수준 조작 간격 | Task 8 `humanPause` |
| 하루 1회 스케줄 | Task 13 |
| 감시 종료일 | Task 1·6 |
| 가격 추이 페이지 | Task 11 |
| 단위 테스트 범위 | Task 2~6, 8, 10~12 |

빠진 항목 없음.

**2. 플레이스홀더**

Task 7~10의 선택자·엔드포인트·`tfs`는 빈 값으로 두고 **캡처 단계에서 채운다**고 명시했다. 추측으로 쓸 수 없는 값이라 의도적으로 비워 둔 것이고, 각 작업의 Step 1이 그걸 얻는 구체적 절차다. 나머지 코드는 전부 실제 본문이다.

Task 9·10의 일부는 "`skyscanner.ts`와 같은 구조"로 적었다. 참조할 본문이 같은 문서 Task 8 Step 7에 전부 있고, 다른 점 세 가지를 따로 적었다. 공통 헬퍼는 복제가 아니라 `lib/parse.ts` import 로 지시했다.

**3. 타입 일관성 점검**

- `Quote`·`Leg`·`Source`·`SourceName`·`SearchQuery`·`SourceResult` — Task 1에서 정의, 이후 전부 같은 이름
- `kst`·`gumToKst`·`minuteOfDay` — Task 2 정의, Task 3·7·8·9·10에서 사용
- `filterQuotes`·`cheapest`·`cheapestBySource` — Task 3 정의, Task 6 사용
- `History`·`RunRecord`·`readHistory`·`writeHistory`·`isNewLowest`·`recordRun`·`emptyHistory` — Task 4 정의, Task 6·11 사용
- `buildSubject`·`buildBody`·`buildBrokenSubject`·`buildBrokenBody`·`sendMail`·`MailArgs` — Task 5 정의, Task 6 사용
- `RunDeps`·`runCheck`·`collect` — Task 6 정의, `scripts/guam-check.ts` 사용
- `withBrowser`·`humanPause` — Task 8 정의, Task 9·10 사용
- `parsePrice`·`parseStops`·`nextDay` — Task 8 Step 3에서 `lib/parse.ts`로 정의, Task 8·9·10의 세 소스가 모두 거기서 가져다 씀 (중복 사본 없음)
- `allSources` — Task 6에서 빈 배열로 만들고 Task 7·8·9·10·12가 한 개씩 추가
- `summarize`·`DaySummary` — Task 11 정의, 같은 작업의 페이지가 사용

이름 불일치 없음.
