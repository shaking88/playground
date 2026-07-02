import { NextRequest } from "next/server";

interface NagerHoliday {
  date: string;
  localName: string;
  types?: string[];
}

export interface Holiday {
  date: string; // "YYYY-MM-DD"
  name: string;
}

/** 한국 공휴일 조회 (date.nager.at, 무료/키 불필요). 하루 단위 캐시. */
export async function GET(req: NextRequest) {
  const year = req.nextUrl.searchParams.get("year") ?? `${new Date().getFullYear()}`;

  try {
    const res = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/KR`, {
      next: { revalidate: 86400 },
    });
    if (!res.ok) {
      return Response.json({ error: "공휴일 조회 실패" }, { status: 502 });
    }
    const data: NagerHoliday[] = await res.json();
    const holidays: Holiday[] = data
      .filter((h) => h.types?.includes("Public"))
      .map((h) => ({ date: h.date, name: h.localName }));
    return Response.json(holidays);
  } catch {
    return Response.json({ error: "공휴일 조회 실패" }, { status: 502 });
  }
}
