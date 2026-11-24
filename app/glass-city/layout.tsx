import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "퍼니즈 시티 자료집",
};

export default function GlassCityLayout({ children }: { children: React.ReactNode }) {
  return children;
}
