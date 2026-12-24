import { describe, expect, it } from "vitest";
import { formatLogLine } from "../../scripts/guam-check";

// Task 18 Fix 5: appendLog 가 new Date().toISOString() 을 써서 data/guam-check.log 가
// UTC("...Z")로 찍혔다. history.json 과 메일은 전부 KST(+09:00) 라서, 장애 시
// 로그와 history.json 을 맞춰 보려면 사람이 9시간을 암산해야 했다 — run.ts 의
// nowKst 를 재사용해 같은 KST 포맷으로 맞춘다.
describe("formatLogLine", () => {
  it("UTC(Z)가 아니라 KST(+09:00)로 시각을 찍는다", () => {
    const line = formatLogLine("테스트", new Date("2026-12-24T01:19:59.197Z"));
    expect(line).toBe("2026-12-24T10:19:59+09:00 테스트");
    expect(line).not.toContain("Z");
  });
});
