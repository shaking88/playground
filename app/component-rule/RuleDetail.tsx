"use client";

import { useState } from "react";
import styles from "./component-rule.module.css";
import type { Rule } from "./lib/rules";
import { DEMOS } from "./demos";

/** 상세 페이지 본문: 증상 → 라이브 데모 → ❌/✅ 코드 → 왜 → 언제무엇. */
export default function RuleDetail({ rule }: { rule: Rule }) {
  const Demo = rule.hasDemo ? DEMOS[rule.id] : undefined;

  return (
    <>
      <p className={styles.symptom}>
        <span className={styles.symptomTag}>흔한 실수</span>
        {rule.symptom}
      </p>

      {Demo && (
        <div className={styles.previewBig}>
          <Demo />
        </div>
      )}

      <div className={styles.codeGrid}>
        <CodePanel tone="bad" label={rule.bad.label} code={rule.bad.code} />
        <CodePanel tone="good" label={rule.good.label} code={rule.good.code} copyable />
      </div>

      {rule.valueMap && (
        <section className={styles.valueBox}>
          <h2 className={styles.subhead}>값의 종류에 맞는 입력(input)</h2>
          <table className={styles.valueTable}>
            <thead>
              <tr>
                <th>담아야 하는 값</th>
                <th>쓸 요소</th>
              </tr>
            </thead>
            <tbody>
              {rule.valueMap.map((v, i) => (
                <tr key={i}>
                  <td>{v.type}</td>
                  <td>
                    <code>{v.use}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <div className={styles.twoCol}>
        <section>
          <h2 className={styles.subhead}>왜 틀렸나</h2>
          <ul className={styles.whyList}>
            {rule.why.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </section>
        <section>
          <h2 className={styles.subhead}>언제 무엇을</h2>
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
    </>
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
