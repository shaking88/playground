"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./guam-watch.module.css";

interface CheckStatus {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  exitCode: number | null;
  log: string[];
}

/** 로그 줄에서 앞머리 타임스탬프를 떼어 사람이 읽을 부분만 남긴다 */
function cleanLogLine(line: string): string {
  return line.replace(/^\S+Z\s*/, "");
}

/** 경과 시간 "1분 23초" */
function elapsed(fromIso: string, now: number): string {
  const s = Math.max(0, Math.floor((now - Date.parse(fromIso)) / 1000));
  return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`;
}

export default function CheckButton() {
  const router = useRouter();
  const [status, setStatus] = useState<CheckStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // 조회가 끝난 뒤 화면 데이터를 한 번만 새로 읽게 한다
  const refreshed = useRef(false);
  // 이 화면에서 누른 조회인지. 새로고침으로 들어와 남의 완료 상태를 보고
  // "완료됐습니다" 라고 하면 사용자가 자기가 누른 줄 안다
  const startedHere = useRef(false);

  const poll = useCallback(async () => {
    try {
      const res = await fetch("/guam-watch/api/check", { cache: "no-store" });
      setStatus((await res.json()) as CheckStatus);
    } catch {
      /* 네트워크가 잠깐 끊겨도 다음 폴링에서 복구된다 */
    }
  }, []);

  // 화면을 새로 열었을 때 이미 돌고 있는 조회가 있으면 그 상태를 이어받는다.
  // 이게 없으면 새로고침한 순간 "지금 조회" 로 보여 두 번 돌리게 된다.
  useEffect(() => {
    void poll();
  }, [poll]);

  // 돌고 있는 동안만 2초마다 상태를 묻는다
  useEffect(() => {
    if (!status?.running) return;
    const id = setInterval(() => {
      setNow(Date.now());
      void poll();
    }, 2000);
    return () => clearInterval(id);
  }, [status?.running, poll]);

  // 끝나면 서버 컴포넌트를 다시 그려 새 조회 결과를 반영한다
  useEffect(() => {
    if (startedHere.current && status && !status.running && status.finishedAt && !refreshed.current) {
      refreshed.current = true;
      router.refresh();
    }
  }, [status, router]);

  const start = useCallback(async () => {
    setBusy(true);
    setError(null);
    refreshed.current = false;
    startedHere.current = true;
    try {
      const res = await fetch("/guam-watch/api/check", { method: "POST" });
      const body = (await res.json()) as CheckStatus & { error?: string };
      if (!res.ok) {
        setError(body.error ?? "조회를 시작하지 못했습니다");
      } else {
        setStatus(body);
        setNow(Date.now());
      }
    } catch {
      setError("조회를 시작하지 못했습니다 — 개발 서버가 떠 있는지 확인해 주세요");
    } finally {
      setBusy(false);
    }
  }, []);

  const running = status?.running ?? false;
  const done = Boolean(startedHere.current && status && !status.running && status.finishedAt);

  return (
    <div className={styles.checkBox}>
      <div className={styles.checkRow}>
        <button
          type="button"
          className={styles.checkButton}
          onClick={() => void start()}
          disabled={running || busy}
        >
          {running ? (
            <>
              <span className={styles.spinner} aria-hidden />
              조회 중…
            </>
          ) : (
            "지금 조회"
          )}
        </button>

        {running && status?.startedAt && (
          <span className={styles.checkMeta}>{elapsed(status.startedAt, now)} 경과 · 보통 2~5분</span>
        )}

        {done && status && (
          <span className={status.exitCode === 0 ? styles.checkOk : styles.checkWarn}>
            {status.exitCode === 0
              ? "완료됨 · 아래 결과가 갱신됐습니다"
              : `완료됐지만 일부 실패 (종료 코드 ${status.exitCode}) · 로그를 확인하세요`}
          </span>
        )}

        {error && <span className={styles.checkWarn}>{error}</span>}
      </div>

      {(running || done) && status && status.log.length > 0 && (
        <ul className={styles.checkLog}>
          {status.log.map((line, i) => (
            <li key={`${i}-${line}`}>{cleanLogLine(line)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
