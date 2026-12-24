// "지금 조회" 버튼이 쓰는 API.
//
// 조회는 브라우저 소스 셋을 도느라 2~5분 걸린다. 요청을 붙잡아 두면 화면이
// 멈춘 것처럼 보이므로, 자식 프로세스를 떼어 띄우고 바로 응답한다. 진행 상황은
// 스크립트가 남기는 data/guam-check.log 를 읽어서 돌려준다.
import { spawn } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const LOG_PATH = "data/guam-check.log";

interface RunState {
  startedAt: string;
  finishedAt: string | null;
  exitCode: number | null;
}

/**
 * 진행 중인 조회 상태를 파일에 둔다.
 *
 * 모듈 변수로만 두면 dev 서버가 코드 변경으로 다시 로드될 때 잊어버린다. 그런데
 * 자식 프로세스는 떼어 띄웠으므로 계속 돌고 있다 — 그러면 화면은 "지금 조회" 로
 * 보이고 사용자가 한 번 더 눌러 같은 Chrome 프로필을 두 번 열게 된다.
 */
const STATE_PATH = "data/guam-check.state.json";

function readState(): RunState | null {
  try {
    return JSON.parse(readFileSync(STATE_PATH, "utf8")) as RunState;
  } catch {
    return null;
  }
}

function writeState(s: RunState | null): void {
  try {
    if (s === null) rmSync(STATE_PATH, { force: true });
    else writeFileSync(STATE_PATH, JSON.stringify(s), "utf8");
  } catch {
    /* 상태 파일을 못 써도 조회 자체는 돌아야 한다 */
  }
}

/**
 * 시작한 지 너무 오래된 "진행 중"은 죽은 기록으로 본다. 자식이 비정상 종료해
 * 완료 표시를 못 남기면 버튼이 영원히 잠기기 때문이다.
 */
const STALE_MS = 15 * 60 * 1000;

function current(): RunState | null {
  const s = readState();
  if (s === null) return null;
  if (s.finishedAt === null && Date.now() - Date.parse(s.startedAt) > STALE_MS) {
    return { ...s, finishedAt: new Date().toISOString(), exitCode: -1 };
  }
  return s;
}

/** 로그 꼬리 몇 줄 — 어느 사이트까지 돌았는지 사람이 볼 수 있게 */
function tailLog(lines: number): string[] {
  try {
    return readFileSync(LOG_PATH, "utf8").trimEnd().split("\n").slice(-lines);
  } catch {
    return [];
  }
}

function status() {
  const s = current();
  return NextResponse.json({
    running: s !== null && s.finishedAt === null,
    startedAt: s?.startedAt ?? null,
    finishedAt: s?.finishedAt ?? null,
    exitCode: s?.exitCode ?? null,
    log: tailLog(6),
  });
}

export async function GET() {
  return status();
}

export async function POST() {
  const running = current();
  if (running !== null && running.finishedAt === null) {
    // 같은 Chrome 프로필을 쓰므로 두 번 돌리면 프로필 잠김으로 깨진다
    return NextResponse.json({ error: "이미 조회 중입니다" }, { status: 409 });
  }

  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const child = spawn(npm, ["run", "guam:now"], {
    cwd: process.cwd(),
    detached: true,
    // 스크립트가 자기 로그를 파일로 남기므로 표준 출력은 버린다
    stdio: "ignore",
    shell: process.platform === "win32",
  });

  const started: RunState = {
    startedAt: new Date().toISOString(),
    finishedAt: null,
    exitCode: null,
  };
  writeState(started);

  child.on("exit", (code) => {
    writeState({ ...started, finishedAt: new Date().toISOString(), exitCode: code });
  });

  child.on("error", () => {
    writeState({ ...started, finishedAt: new Date().toISOString(), exitCode: -1 });
  });

  child.unref();

  return status();
}
