import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import styles from "../component-rule.module.css";
import { RULES } from "../lib/rules";
import Sidebar from "../Sidebar";
import RuleDetail from "../RuleDetail";

export function generateStaticParams() {
  return RULES.map((r) => ({ id: r.id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const rule = RULES.find((r) => r.id === id);
  if (!rule) return { title: "component-rule" };
  return { title: `${rule.title} — component-rule`, description: rule.summary };
}

export default async function RuleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const rule = RULES.find((r) => r.id === id);
  if (!rule) notFound();

  return (
    <div className={styles.shell}>
      <Sidebar activeId={rule.id} />
      <main className={styles.main}>
        <article className={styles.detail}>
          <Link href="/component-rule" className={styles.backLink}>
            ← 전체 룰
          </Link>
          <h1 className={styles.detailTitle}>{rule.title}</h1>
          <p className={styles.detailSummary}>{rule.summary}</p>
          <RuleDetail rule={rule} />
        </article>
      </main>
    </div>
  );
}
