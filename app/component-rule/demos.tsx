"use client";

import { useState } from "react";
import styles from "./component-rule.module.css";

/** 각 룰의 '✅ 올바른 버전'을 실제로 눌러볼 수 있는 라이브 데모. id 는 rules.ts 와 맞춘다. */
export const DEMOS: Record<string, () => React.JSX.Element> = {
  "button-vs-checkbox": CheckboxDemo,
  "div-vs-button": ButtonDemo,
  "link-vs-button": LinkVsButtonDemo,
  "chip-vs-button": ChipDemo,
};

function CheckboxDemo() {
  const [agree, setAgree] = useState(false);
  const [alarm, setAlarm] = useState(true);
  return (
    <div className={styles.demoRow}>
      <label className={styles.demoCheck}>
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        약관 동의 <small>(체크박스)</small>
      </label>

      <button
        type="button"
        role="switch"
        aria-checked={alarm}
        className={styles.demoSwitch}
        data-on={alarm}
        onClick={() => setAlarm((v) => !v)}
      >
        <span className={styles.demoSwitchTrack} aria-hidden="true">
          <span className={styles.demoSwitchThumb} />
        </span>
        알림 {alarm ? "켜짐" : "꺼짐"} <small>(스위치)</small>
      </button>
    </div>
  );
}

function ButtonDemo() {
  const [n, setN] = useState(0);
  return (
    <div className={styles.demoRow}>
      <button type="button" className={styles.demoBtn} onClick={() => setN((v) => v + 1)}>
        저장
      </button>
      <span className={styles.demoNote}>
        {n === 0 ? "탭으로 포커스 → Enter/Space 로도 눌러보세요" : `저장됨 ${n}회`}
      </span>
    </div>
  );
}

function LinkVsButtonDemo() {
  const [msg, setMsg] = useState("");
  return (
    <div className={styles.demoRow}>
      <button type="button" className={styles.demoBtn} onClick={() => setMsg("삭제 동작 실행!")}>
        삭제 <small>(button · 동작)</small>
      </button>
      <a className={styles.demoLink} href="https://developer.mozilla.org/ko/docs/Web/HTML/Element/a" target="_blank" rel="noreferrer">
        문서 열기 <small>(a · 이동 — 우클릭/새 탭 됨)</small>
      </a>
      {msg && <span className={styles.demoNote}>{msg}</span>}
    </div>
  );
}

const CHIPS = ["디자인", "개발", "기획", "QA"];

function ChipDemo() {
  const [selected, setSelected] = useState<string[]>(["디자인"]);
  const [tokens, setTokens] = useState(["user@mail.com", "team@mail.com"]);
  const toggle = (c: string) =>
    setSelected((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]));

  return (
    <div className={styles.demoCol}>
      <div className={styles.demoChips}>
        {CHIPS.map((c) => (
          <label key={c} className={styles.filterChip} data-on={selected.includes(c)}>
            <input
              type="checkbox"
              checked={selected.includes(c)}
              onChange={() => toggle(c)}
            />
            {c}
          </label>
        ))}
      </div>
      <div className={styles.demoChips}>
        {tokens.map((t) => (
          <span key={t} className={styles.inputChip}>
            {t}
            <button
              type="button"
              aria-label={`${t} 제거`}
              className={styles.chipRemove}
              onClick={() => setTokens((xs) => xs.filter((x) => x !== t))}
            >
              ×
            </button>
          </span>
        ))}
        {tokens.length === 0 && <span className={styles.demoNote}>다 지웠어요</span>}
      </div>
    </div>
  );
}
