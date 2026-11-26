import type { Metadata } from "next";
import styles from "./component-rule.module.css";
import { RULES } from "./lib/rules";
import RuleCard from "./RuleCard";

export const metadata: Metadata = {
  title: "component-rule — AI가 틀리는 UI 시맨틱 잡기",
  description:
    "비슷해 보여도 역할이 다른 UI 컴포넌트. AI·사람이 자주 고르는 잘못된 primitive를 바로잡는 룰셋.",
};

export default function ComponentRulePage() {
  return (
    <main className={styles.page}>
      <header className={styles.hero}>
        <p className={styles.kicker}>component-rule</p>
        <h1 className={styles.heroTitle}>
          “버튼인데 왜 체크박스처럼 동작해?”
        </h1>
        <p className={styles.heroSub}>
          비슷해 보여도 <b>역할(primitive)</b>이 다른 UI 요소들. AI와 사람이 자주 고르는 잘못된 선택을,
          <b> 올바른 코드 + 이유 + 바로 눌러보는 예시</b>로 바로잡습니다.
        </p>
        <nav className={styles.toc} aria-label="룰 목록">
          {RULES.map((r) => (
            <a key={r.id} href={`#${r.id}`} className={styles.tocItem}>
              {r.title}
            </a>
          ))}
        </nav>
      </header>

      <div className={styles.cards}>
        {RULES.map((r) => (
          <RuleCard key={r.id} rule={r} />
        ))}
      </div>

      <footer className={styles.foot}>
        <p>
          규칙은 계속 추가됩니다. 핵심은 하나 —{" "}
          <b>“보이는 모양”이 아니라 “하는 역할”에 맞는 요소를 쓰자.”</b>
        </p>
      </footer>
    </main>
  );
}
