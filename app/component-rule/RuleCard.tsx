"use client";

import { useState } from "react";
import styles from "./component-rule.module.css";
import type { Rule } from "./lib/rules";
import { DEMOS } from "./demos";

/** 룰 하나를 카드로: 개념 → 증상 → ❌/✅ 코드 → 왜 → 언제 뭘 → 라이브 데모. */
export default function RuleCard({ rule }: { rule: Rule }) {
  const Demo = rule.hasDemo ? DEMOS[rule.id] : undefined;

  return (
    <article className={styles.card} id={rule.id}>
      <header className={styles.cardHead}>
        <h2 className={styles.cardTitle}>{rule.title}</h2>
        <p className={styles.cardSummary}>{rule.summary}</p>
      </header>

      <p className={styles.symptom}>
        <span className={styles.symptomTag}>흔한 실수</span>
        {rule.symptom}
      </p>

      <div className={styles.codeGrid}>
        <CodePanel tone="bad" label={rule.bad.label} code={rule.bad.code} />
        <CodePanel tone="good" label={rule.good.label} code={rule.good.code} copyable />
      </div>

      {Demo && (
        <section className={styles.demo}>
          <h3 className={styles.subhead}>직접 해보기 (✅ 올바른 버전)</h3>
          <div className={styles.demoStage}>
            <Demo />
          </div>
        </section>
      )}

      <div className={styles.twoCol}>
        <section>
          <h3 className={styles.subhead}>왜 틀렸나</h3>
          <ul className={styles.whyList}>
            {rule.why.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className={styles.subhead}>언제 무엇을</h3>
          <ul className={styles.pickList}>
            {rule.pick.map((p, i) => (
              <li key={i}>
                <span className={styles.pickWhen}>{p.when}</span>
                <code className={styles.pickUse}>{p.use}</code>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </article>
  );
}

function CodePanel({
  tone,
  label,
  code,
  copyable,
}: {
  tone: "bad" | "good";
  label: string;
  code: string;
  copyable?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* 클립보드 거부 시 무시 */
    }
  };

  return (
    <div className={tone === "bad" ? styles.codeBad : styles.codeGood}>
      <div className={styles.codeLabel}>
        <span>{label}</span>
        {copyable && (
          <button type="button" className={styles.copyBtn} onClick={copy}>
            {copied ? "복사됨" : "복사"}
          </button>
        )}
      </div>
      <pre className={styles.code}>
        <code>{code}</code>
      </pre>
    </div>
  );
}
