import type { Metadata } from "next";

// /flextime 경로에만 달력 파비콘 적용 (public/favicon.svg)
export const metadata: Metadata = {
  title: "유연근무 계획표",
  icons: { icon: "/favicon.svg" },
};

export default function FlexTimeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
