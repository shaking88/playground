import { NextRequest } from "next/server";

const BASE_URL = "https://www.snowpeak.co.kr/restapi/res/campfield";

/**
 * snowpeak dayList API 프록시.
 * 브라우저에서 직접 부르면 CORS로 막히므로 서버에서 대신 조회한다.
 * 쿼리: field, prodNo, arrDate, depDate
 */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const field = p.get("field");
  const prodNo = p.get("prodNo");
  const arrDate = p.get("arrDate");
  const depDate = p.get("depDate");

  if (!field || !prodNo || !arrDate || !depDate) {
    return Response.json({ error: "필수 파라미터 누락" }, { status: 400 });
  }

  const url =
    `${BASE_URL}/${field}/dayList` +
    `?arrDate=${arrDate}&depDate=${depDate}&adultCnt=2&childCnt=0&petYn=N&prodNo=${prodNo}`;

  try {
    const res = await fetch(url, { next: { revalidate: 300 } });
    if (!res.ok) {
      return Response.json({ error: "조회 실패" }, { status: 502 });
    }
    const data = await res.json();
    return Response.json(data);
  } catch {
    return Response.json({ error: "조회 실패" }, { status: 502 });
  }
}
