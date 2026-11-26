import Link from "next/link";
import styles from "./component-rule.module.css";
import { RULES } from "./lib/rules";

/** 좌측 네비: 브랜드 + 룰 목록. activeId 가 현재 보는 룰. */
export default function Sidebar({ activeId }: { activeId?: string }) {
  return (
    <nav className={styles.nav} aria-label="룰 목록">
      <Link href="/component-rule" className={styles.brand}>
        component-rule
      </Link>
      <div className={styles.navList}>
        <Link
          href="/component-rule"
          className={activeId ? styles.navItem : styles.navItemOn}
        >
          전체 보기
        </Link>
        {RULES.map((r) => (
          <Link
            key={r.id}
            href={`/component-rule/${r.id}`}
            className={activeId === r.id ? styles.navItemOn : styles.navItem}
            aria-current={activeId === r.id ? "page" : undefined}
          >
            {r.title}
          </Link>
        ))}
      </div>
    </nav>
  );
}
