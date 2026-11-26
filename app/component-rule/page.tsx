import type { Metadata } from "next";
import Link from "next/link";
import styles from "./component-rule.module.css";
import { RULES } from "./lib/rules";
import { PREVIEWS } from "./previews";
import Sidebar from "./Sidebar";

export const metadata: Metadata = {
  title: "component-rule — AI가 틀리는 UI 시맨틱 잡기",
  description:
    "비슷해 보여도 역할이 다른 UI 컴포넌트. AI·사람이 자주 고르는 잘못된 primitive를 바로잡는 룰셋.",
};

export default function ComponentRulePage() {
  return (
    <div className={styles.shell}>
      <Sidebar />
      <main className={styles.main}>
        <section className={styles.hero}>
          <div className={styles.heroText}>
            <p className={styles.kicker}>component-rule</p>
            <h1 className={styles.heroTitle}>버튼인데 왜 체크박스처럼 동작해?</h1>
            <p className={styles.heroSub}>
              비슷해 보여도 <b>역할(primitive)</b>이 다른 UI 요소들. AI·사람이 자주 고르는 잘못된 선택을{" "}
              <b>올바른 코드 · 이유 · 바로 눌러보는 예시</b>로 바로잡습니다.
            </p>
          </div>
          <div className={styles.heroArt} aria-hidden="true" />
        </section>

        <h2 className={styles.sectionTitle}>룰</h2>
        <div className={styles.gallery}>
          {RULES.map((r) => {
            const Preview = PREVIEWS[r.id];
            return (
              <Link key={r.id} href={`/component-rule/${r.id}`} className={styles.galleryCard}>
                <div className={styles.preview}>{Preview && <Preview />}</div>
                <div className={styles.cardBody}>
                  <h3 className={styles.cardName}>{r.title}</h3>
                  <p className={styles.cardDesc}>{r.summary}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </main>
    </div>
  );
}
